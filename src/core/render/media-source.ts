/**
 * Frames for the compositor: decoded photos and video frames at any source time.
 * Videos are decoded with WebCodecs (Mediabunny). Forward playback reads frames in order from an
 * iterator per clip; a jump backwards or far ahead restarts it at that point.
 */
import { ALL_FORMATS, BlobSource, CanvasSink, Input, type WrappedCanvas } from "mediabunny";

export interface Drawable { image: TexImageSource; width: number; height: number }

/** A photo's subject cut-out: w×h bytes, 255 = subject. */
export interface SubjectMaskData { w: number; h: number; data: Uint8Array }

export interface MediaSource {
  /** frame of `assetId` at `sourceMs`; `key` separates readers when one asset plays in two clips */
  frame(assetId: string, sourceMs: number, key: string): Promise<Drawable | null>;
  /** subject cut-out of a photo, if analysis found one (used by the depth effects) */
  mask?(assetId: string): Promise<SubjectMaskData | null>;
  dispose(): void;
}

class VideoReader {
  private input: Input;
  private sink: Promise<CanvasSink | null>;
  private iter: AsyncGenerator<WrappedCanvas, void, unknown> | null = null;
  private cur: WrappedCanvas | null = null;
  private next: WrappedCanvas | null = null;
  private busy: Promise<unknown> = Promise.resolve();

  constructor(blob: Blob, private readonly maxEdge: number, private readonly out?: OutSize) {
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    this.input = input;
    this.sink = (async () => {
      const track = await input.getPrimaryVideoTrack();
      if (!track) return null;
      const w = await track.getDisplayWidth(), h = await track.getDisplayHeight();
      const k = decodeScale(w, h, this.maxEdge, this.out, VIDEO_HEADROOM);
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

export interface AssetBlob { kind: "image" | "video"; blob: Blob; mask?: SubjectMaskData | null }

/** The frame being made: decode sizes are chosen to fill it, not just to match its long edge. */
export interface OutSize { width: number; height: number }

/** room for camera moves: templates zoom in up to ~1.4x, so pictures keep detail when they do */
const PHOTO_HEADROOM = 1.5, VIDEO_HEADROOM = 1.25;

/**
 * Scale to decode a w×h picture at. With the output size known: enough to cover the frame (a
 * landscape photo in a vertical video must fill the height, not the width) times the zoom headroom,
 * never above the original. Without it: the old long-edge cap.
 */
export function decodeScale(w: number, h: number, maxEdge: number, out?: OutSize, headroom = PHOTO_HEADROOM): number {
  if (!out) return Math.min(1, maxEdge / Math.max(w, h));
  const cover = Math.max(out.width / w, out.height / h);
  // hard cap for memory: no decoded picture longer than 4096 px
  return Math.min(1, cover * headroom, 4096 / Math.max(w, h));
}

/** A MediaSource over stored files. `maxEdge` caps decode size (small for preview, output size for export). */
export class BlobMediaSource implements MediaSource {
  private images = new Map<string, Promise<ImageBitmap | null>>();
  private videos = new Map<string, { reader: VideoReader; lastCall: number }>();
  private calls = 0;
  private disposed = false;
  /** photos kept decoded at once; phones run out of memory with a hundred full-size bitmaps */
  private static readonly MAX_IMAGES = 24;
  /** and at most this many bytes of decoded photos (bigger decodes for clarity need a memory budget) */
  private static readonly MAX_BYTES = 320e6;
  private bytes = new Map<string, number>();
  /** a video reader not used for this many frame requests is closed (it reopens if needed again) */
  private static readonly IDLE_CALLS = 90;

  constructor(private readonly assets: (id: string) => Promise<AssetBlob | null>, private readonly maxEdge: number, private readonly out?: OutSize) {}

  private usedBytes() { let t = 0; for (const b of this.bytes.values()) t += b; return t; }

  async frame(assetId: string, sourceMs: number, key: string): Promise<Drawable | null> {
    if (this.disposed) return null;
    const call = ++this.calls;
    if (call % 30 === 0) this.evictIdle(call);
    const a = await this.assets(assetId);
    if (!a || this.disposed) return null;
    if (a.kind === "image") {
      const cached = this.images.get(assetId);
      if (cached) { this.images.delete(assetId); this.images.set(assetId, cached); } // most recently used last
      if (!this.images.has(assetId)) {
        while (this.images.size >= BlobMediaSource.MAX_IMAGES || (this.images.size > 2 && this.usedBytes() > BlobMediaSource.MAX_BYTES)) {
          const [oldId, old] = this.images.entries().next().value!;
          this.images.delete(oldId); this.bytes.delete(oldId);
          old.then((b) => b?.close()).catch(() => undefined);
        }
        this.images.set(assetId, (async () => {
          const bmp = await createImageBitmap(a.blob, { imageOrientation: "from-image" });
          const k = decodeScale(bmp.width, bmp.height, this.maxEdge, this.out, PHOTO_HEADROOM);
          let out = bmp;
          if (k < 1) {
            out = await createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * k), resizeHeight: Math.round(bmp.height * k), resizeQuality: "high" });
            bmp.close();
          }
          this.bytes.set(assetId, out.width * out.height * 4);
          return out;
        })().catch(() => null));
      }
      const bmp = await this.images.get(assetId)!;
      return bmp ? { image: bmp, width: bmp.width, height: bmp.height } : null;
    }
    const id = `${assetId}|${key}`;
    let entry = this.videos.get(id);
    if (!entry) { entry = { reader: new VideoReader(a.blob, this.maxEdge, this.out), lastCall: call }; this.videos.set(id, entry); }
    entry.lastCall = call;
    const wc = await entry.reader.frameAt(sourceMs / 1000);
    return wc ? { image: wc.canvas as unknown as TexImageSource, width: wc.canvas.width, height: wc.canvas.height } : null;
  }

  private evictIdle(now: number) {
    for (const [id, v] of this.videos) if (now - v.lastCall > BlobMediaSource.IDLE_CALLS) { v.reader.dispose(); this.videos.delete(id); }
  }

  async mask(assetId: string): Promise<SubjectMaskData | null> { return (await this.assets(assetId))?.mask ?? null; }

  dispose() {
    this.disposed = true;
    for (const v of this.videos.values()) v.reader.dispose();
    this.videos.clear();
    for (const p of this.images.values()) p.then((b) => b?.close()).catch(() => undefined);
    this.images.clear();
  }
}

/**
 * Preview frames from <video> elements: the phone's video hardware decodes and plays them, which
 * is far cheaper than decoding every frame in JavaScript. While playing, each clip's element runs
 * at the clip's speed and is only re-seeked when it drifts; when paused or scrubbing, frames are
 * sought exactly. (The exporter keeps BlobMediaSource for frame-exact output.)
 */
export class VideoElementSource implements MediaSource {
  private images: BlobMediaSource;
  private videos = new Map<string, { el: HTMLVideoElement; url: string; ready: Promise<void>; lastUse: number }>();
  private playing = false;
  private disposed = false;
  private uses = 0;

  constructor(private readonly assets: (id: string) => Promise<AssetBlob | null>, maxEdge: number, out?: OutSize) {
    this.images = new BlobMediaSource(assets, maxEdge, out);
  }

  /** The player tells the source whether it is playing (elements play) or paused (exact seeks). */
  setPlaying(on: boolean) {
    this.playing = on;
    if (!on) for (const v of this.videos.values()) v.el.pause();
  }

  private async element(assetId: string, key: string, blob: Blob) {
    const id = `${assetId}|${key}`;
    let v = this.videos.get(id);
    if (!v) {
      const el = document.createElement("video");
      el.muted = true; el.playsInline = true; el.preload = "auto"; el.crossOrigin = "anonymous";
      const url = URL.createObjectURL(blob);
      el.src = url;
      const ready = new Promise<void>((ok) => { el.onloadeddata = () => ok(); el.onerror = () => ok(); });
      v = { el, url, ready, lastUse: 0 };
      this.videos.set(id, v);
    }
    v.lastUse = ++this.uses;
    await v.ready;
    return v.el;
  }

  async frame(assetId: string, sourceMs: number, key: string): Promise<Drawable | null> {
    if (this.disposed) return null;
    const a = await this.assets(assetId);
    if (!a) return null;
    if (a.kind === "image") return this.images.frame(assetId, sourceMs, key);
    const el = await this.element(assetId, key, a.blob);
    if (!el.videoWidth) return null;
    const t = sourceMs / 1000;
    if (this.playing) {
      // let the hardware play; only jump when the element has drifted noticeably
      if (Math.abs(el.currentTime - t) > 0.3 || el.ended) el.currentTime = t;
      if (el.paused) el.play().catch(() => undefined);
    } else if (Math.abs(el.currentTime - t) > 0.02) {
      el.pause();
      await new Promise<void>((ok) => { const done = () => { el.removeEventListener("seeked", done); ok(); }; el.addEventListener("seeked", done); el.currentTime = t; setTimeout(done, 1500); });
    }
    this.evict();
    return { image: el, width: el.videoWidth, height: el.videoHeight };
  }

  mask(assetId: string): Promise<SubjectMaskData | null> { return this.images.mask(assetId); }

  /** Clips not used for a while release their video element (phones limit how many can play). */
  private evict() {
    if (this.videos.size <= 4) return;
    for (const [id, v] of [...this.videos].sort((x, y) => x[1].lastUse - y[1].lastUse).slice(0, this.videos.size - 4)) {
      v.el.pause(); v.el.removeAttribute("src"); v.el.load(); URL.revokeObjectURL(v.url);
      this.videos.delete(id);
    }
  }

  dispose() {
    this.disposed = true;
    for (const v of this.videos.values()) { v.el.pause(); v.el.removeAttribute("src"); v.el.load(); URL.revokeObjectURL(v.url); }
    this.videos.clear();
    this.images.dispose();
  }
}
