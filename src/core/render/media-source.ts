/**
 * Frames for the compositor: decoded photos and video frames at any source time.
 * Videos are decoded with WebCodecs (Mediabunny). Forward playback reads frames in order from an
 * iterator per clip; a jump backwards or far ahead restarts it at that point.
 */
import { ALL_FORMATS, BlobSource, CanvasSink, Input, type WrappedCanvas } from "mediabunny";

export interface Drawable { image: TexImageSource; width: number; height: number }

export interface MediaSource {
  /** frame of `assetId` at `sourceMs`; `key` separates readers when one asset plays in two clips */
  frame(assetId: string, sourceMs: number, key: string): Promise<Drawable | null>;
  dispose(): void;
}

class VideoReader {
  private input: Input;
  private sink: Promise<CanvasSink | null>;
  private iter: AsyncGenerator<WrappedCanvas, void, unknown> | null = null;
  private cur: WrappedCanvas | null = null;
  private next: WrappedCanvas | null = null;
  private busy: Promise<unknown> = Promise.resolve();

  constructor(blob: Blob, private readonly maxEdge: number) {
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    this.input = input;
    this.sink = (async () => {
      const track = await input.getPrimaryVideoTrack();
      if (!track) return null;
      const w = await track.getDisplayWidth(), h = await track.getDisplayHeight();
      const k = Math.min(1, this.maxEdge / Math.max(w, h));
      // poolSize 3: the frame on screen, the one read ahead, and one spare
      return new CanvasSink(track, { width: Math.max(2, Math.round(w * k)), height: Math.max(2, Math.round(h * k)), fit: "fill", poolSize: 3 });
    })();
  }

  /** Serialised so two renders never pull the same iterator at once. */
  frameAt(sec: number): Promise<WrappedCanvas | null> {
    const run = this.busy.then(() => this.read(sec));
    this.busy = run.catch(() => undefined);
    return run;
  }

  private async read(sec: number): Promise<WrappedCanvas | null> {
    const sink = await this.sink;
    if (!sink) return null;
    const behind = this.cur && sec < this.cur.timestamp - 1e-3;
    const farAhead = this.cur && sec > this.cur.timestamp + 1.5;
    if (!this.iter || behind || farAhead) {
      await this.iter?.return();
      // start a little early and step forward: the iterator may begin at the first frame *after* its
      // start time, which after a jump would show a frame later than the exporter (which reads in order)
      this.iter = sink.canvases(Math.max(0, sec - 0.25));
      this.cur = (await this.iter.next()).value ?? null;
      this.next = (await this.iter.next()).value ?? null;
    }
    while (this.next && this.next.timestamp <= sec + 1e-3) {
      this.cur = this.next;
      this.next = (await this.iter.next()).value ?? null;
    }
    return this.cur;
  }

  dispose() {
    this.iter?.return().catch(() => undefined);
    this.input.dispose();
  }
}

export interface AssetBlob { kind: "image" | "video"; blob: Blob }

/** A MediaSource over stored files. `maxEdge` caps decode size (small for preview, output size for export). */
export class BlobMediaSource implements MediaSource {
  private images = new Map<string, Promise<ImageBitmap | null>>();
  private videos = new Map<string, VideoReader>();

  constructor(private readonly assets: (id: string) => Promise<AssetBlob | null>, private readonly maxEdge: number) {}

  async frame(assetId: string, sourceMs: number, key: string): Promise<Drawable | null> {
    const a = await this.assets(assetId);
    if (!a) return null;
    if (a.kind === "image") {
      if (!this.images.has(assetId)) {
        this.images.set(assetId, (async () => {
          const bmp = await createImageBitmap(a.blob, { imageOrientation: "from-image" });
          const k = Math.min(1, this.maxEdge / Math.max(bmp.width, bmp.height));
          if (k >= 1) return bmp;
          const small = await createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * k), resizeHeight: Math.round(bmp.height * k), resizeQuality: "high" });
          bmp.close();
          return small;
        })().catch(() => null));
      }
      const bmp = await this.images.get(assetId)!;
      return bmp ? { image: bmp, width: bmp.width, height: bmp.height } : null;
    }
    const id = `${assetId}|${key}`;
    let r = this.videos.get(id);
    if (!r) { r = new VideoReader(a.blob, this.maxEdge); this.videos.set(id, r); }
    const wc = await r.frameAt(sourceMs / 1000);
    return wc ? { image: wc.canvas as unknown as TexImageSource, width: wc.canvas.width, height: wc.canvas.height } : null;
  }

  dispose() {
    for (const r of this.videos.values()) r.dispose();
    this.videos.clear();
    for (const p of this.images.values()) p.then((b) => b?.close()).catch(() => undefined);
    this.images.clear();
  }
}
