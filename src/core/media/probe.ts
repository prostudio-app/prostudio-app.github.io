/**
 * Media ingestion: read the facts about a photo, video or audio file without uploading it anywhere,
 * and make a small thumbnail. Uses the browser's image decoder for photos and Mediabunny
 * (WebCodecs) for video/audio, so iPhone MOV/HEVC files work where the device can decode them.
 */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from "mediabunny";
import type { MediaKind } from "../schema/timeline";

export interface ProbedMedia {
  kind: MediaKind;
  name: string;
  mime: string;
  bytes: number;
  /** display size after rotation (0 for audio) */
  width: number;
  height: number;
  durationMs: number;
  /** frames per second for video (average), else 0 */
  fps: number;
  /** rotation stored in the file's metadata, in degrees */
  rotation: number;
  hasAudio: boolean;
  videoCodec: string | null;
  audioCodec: string | null;
  /** false when this device can't decode the video track (it can't be used in an edit) */
  decodable: boolean;
  thumbnail: Blob | null;
}

const THUMB = 320; // long edge of the thumbnail, in pixels

const kindOf = (file: File): MediaKind | null => {
  const t = file.type;
  if (t.startsWith("image/")) return "image";
  if (t.startsWith("video/")) return "video";
  if (t.startsWith("audio/")) return "audio";
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (["jpg", "jpeg", "png", "webp", "heic", "heif", "avif", "gif"].includes(ext)) return "image";
  if (["mp4", "mov", "m4v", "webm", "mkv"].includes(ext)) return "video";
  if (["mp3", "m4a", "aac", "wav", "ogg", "flac"].includes(ext)) return "audio";
  return null;
};

async function canvasToBlob(c: HTMLCanvasElement | OffscreenCanvas): Promise<Blob | null> {
  if ("convertToBlob" in c) return c.convertToBlob({ type: "image/jpeg", quality: 0.8 });
  return new Promise((ok) => c.toBlob((b) => ok(b), "image/jpeg", 0.8));
}

function fitSize(w: number, h: number, long: number): [number, number] {
  const k = Math.min(1, long / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

async function probeImage(file: File): Promise<ProbedMedia> {
  // imageOrientation "from-image" applies the EXIF rotation, so width/height are as the photo is seen
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const [tw, th] = fitSize(bmp.width, bmp.height, THUMB);
  const c = new OffscreenCanvas(tw, th);
  c.getContext("2d")!.drawImage(bmp, 0, 0, tw, th);
  const out: ProbedMedia = {
    kind: "image", name: file.name, mime: file.type, bytes: file.size, width: bmp.width, height: bmp.height,
    durationMs: 0, fps: 0, rotation: 0, hasAudio: false, videoCodec: null, audioCodec: null, decodable: true,
    thumbnail: await canvasToBlob(c),
  };
  bmp.close();
  return out;
}

async function probeAv(file: File, kind: "video" | "audio"): Promise<ProbedMedia> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const video = kind === "video" ? await input.getPrimaryVideoTrack() : null;
    const audio = await input.getPrimaryAudioTrack();
    if (kind === "video" && !video) throw new Error("no video track");
    if (kind === "audio" && !audio) throw new Error("no audio track");
    const durationMs = Math.round((await input.computeDuration()) * 1000);
    const out: ProbedMedia = {
      kind, name: file.name, mime: file.type, bytes: file.size, width: 0, height: 0, durationMs, fps: 0, rotation: 0,
      hasAudio: !!audio, videoCodec: video ? await video.getCodec() : null, audioCodec: audio ? await audio.getCodec() : null,
      decodable: true, thumbnail: null,
    };
    if (video) {
      out.width = await video.getDisplayWidth();
      out.height = await video.getDisplayHeight();
      out.rotation = await video.getRotation();
      const stats = await video.computePacketStats(120);
      out.fps = Math.round(stats.averagePacketRate * 100) / 100;
      out.decodable = await video.canDecode();
      if (out.decodable) {
        const [tw, th] = fitSize(out.width, out.height, THUMB);
        const sink = new CanvasSink(video, { width: tw, height: th, fit: "cover" });
        const at = Math.min(1, durationMs / 1000 / 4); // a frame a little way in: first frames are often black
        const frame = await sink.getCanvas(at);
        if (frame) out.thumbnail = await canvasToBlob(frame.canvas);
      }
    }
    return out;
  } finally {
    input.dispose();
  }
}

/** Probe one file. Throws a readable Error for files that aren't photos, videos or audio. */
export async function probeFile(file: File): Promise<ProbedMedia> {
  const kind = kindOf(file);
  if (!kind) throw new Error(`${file.name}: not a photo, video or audio file`);
  try {
    return kind === "image" ? await probeImage(file) : await probeAv(file, kind);
  } catch (e) {
    throw new Error(`${file.name}: can't be read on this device (${(e as Error).message})`);
  }
}
