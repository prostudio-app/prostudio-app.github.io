/**
 * Export a timeline to MP4 on the device. Every frame is drawn by the same compositor as the live
 * preview (so the file matches what the user watched), encoded with WebCodecs through Mediabunny,
 * and the soundtrack is mixed offline and encoded alongside.
 */
import { AudioBufferSource, BufferTarget, Mp4OutputFormat, Output, QUALITY_HIGH, QUALITY_VERY_HIGH, VideoSample, VideoSampleSource, canEncodeAudio, canEncodeVideo } from "mediabunny";
import type { Timeline } from "../schema/timeline";
import { timelineDurationMs } from "../schema/timeline";
import { Compositor } from "../render/compositor";
import { BlobMediaSource, type AssetBlob } from "../render/media-source";

export type ExportQuality = "720p" | "1080p" | "2K" | "4K";
export interface ExportOptions {
  quality: ExportQuality;
  fps: 24 | 30 | 60;
  codec: "avc" | "hevc";
  /** the mixed soundtrack (see audio/mix.ts), or none */
  audio?: AudioBuffer | null;
  onProgress?: (p: number) => void;
  signal?: AbortSignal;
}
export interface ExportResult { file: File; width: number; height: number; fps: number; codec: string; frames: number; seconds: number; elapsed: number; audio: boolean; notes: string[];
  /** where the time went: reading frames, drawing them, encoding them (seconds) */
  timing?: { readSec: number; drawSec: number; captureSec: number; encodeSec: number };
}

const SHORT_EDGE: Record<ExportQuality, number> = { "720p": 720, "1080p": 1080, "2K": 1440, "4K": 2160 };

/** Output size for a quality step: the short edge set by the step, the shape from the timeline. */
export function exportSize(tl: Timeline, q: ExportQuality): { width: number; height: number } {
  const { width, height } = tl.output;
  const k = SHORT_EDGE[q] / Math.min(width, height);
  const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
  return { width: even(width * k), height: even(height * k) };
}

export async function exportTimeline(tl: Timeline, assets: (id: string) => Promise<AssetBlob | null>, opts: ExportOptions, name = "pro-studio"): Promise<ExportResult> {
  const notes: string[] = [];
  let quality = opts.quality, codec: "avc" | "hevc" = opts.codec;
  let size = exportSize(tl, quality);
  // fall back gracefully when the phone can't encode what was asked
  if (codec === "hevc" && !(await canEncodeVideo("hevc", size))) { notes.push("HEVC isn't supported here: used H.264."); codec = "avc"; }
  while (!(await canEncodeVideo(codec, size)) && quality !== "720p") {
    const lower: ExportQuality = quality === "4K" ? "2K" : quality === "2K" ? "1080p" : "720p";
    notes.push(`${quality} isn't supported here: used ${lower}.`);
    quality = lower;
    size = exportSize(tl, quality);
  }
  if (!(await canEncodeVideo(codec, size))) throw new Error("This device can't encode video.");

  // every file the edit uses must still be in the project (a removed photo would export as black)
  const usedIds = [...new Set(tl.tracks.flatMap((tr) => tr.clips).map((c) => c.assetId).filter((x): x is string => !!x))];
  const missing: string[] = [];
  for (const id of usedIds) if (!(await assets(id))) missing.push(tl.assets[id]?.name ?? id);
  if (missing.length) throw new Error(`These files are no longer in the project: ${missing.join(", ")}. Add them back or replace their clips.`);

  const canvas = new OffscreenCanvas(size.width, size.height);
  const comp = new Compositor(canvas, size.width, size.height);
  // decoded to fill this frame with zoom headroom (not just matched to its long edge): sharp pictures
  const blobMedia = new BlobMediaSource(assets, Math.max(size.width, size.height), size);
  // time spent reading frames (decode + resize), kept apart from drawing and encoding
  const timing = { read: 0, draw: 0, capture: 0, encode: 0 };
  const media: typeof blobMedia = Object.assign(Object.create(Object.getPrototypeOf(blobMedia)), blobMedia, {
    frame: async (...a: Parameters<typeof blobMedia.frame>) => { const t = performance.now(); try { return await blobMedia.frame(...a); } finally { timing.read += performance.now() - t; } },
    mask: blobMedia.mask ? (...a: Parameters<NonNullable<typeof blobMedia.mask>>) => blobMedia.mask!(...a) : undefined,
    dispose: () => blobMedia.dispose(),
  });
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  // frames are captured from the canvas here (not inside the library) so capture and encoding are timed apart
  const video = new VideoSampleSource({ codec, bitrate: quality === "720p" ? QUALITY_HIGH : QUALITY_VERY_HIGH, keyFrameInterval: 2 }); // 1080p+ at very high bitrate: crisp detail survives compression
  output.addVideoTrack(video, { frameRate: opts.fps });
  let audioSrc: AudioBufferSource | null = null;
  if (opts.audio) {
    const a = opts.audio;
    if (await canEncodeAudio("aac", { numberOfChannels: a.numberOfChannels, sampleRate: a.sampleRate })) {
      audioSrc = new AudioBufferSource({ codec: "aac", bitrate: 192_000 });
      output.addAudioTrack(audioSrc);
    } else notes.push("This device can't encode AAC sound: the video is silent.");
  }

  const durationMs = timelineDurationMs(tl);
  const frames = Math.max(1, Math.round((durationMs / 1000) * opts.fps));
  const t0 = performance.now();
  try {
    await output.start();
    if (audioSrc && opts.audio) await audioSrc.add(opts.audio);
    for (let n = 0; n < frames; n++) {
      if (opts.signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
      const ms = (n * 1000) / opts.fps;
      const r0 = performance.now(), read0 = timing.read;
      await comp.render(tl, ms, media, true);
      comp.finish(); // the GPU work is due before capture anyway; finishing here bills it to drawing
      const r1 = performance.now();
      timing.draw += r1 - r0 - (timing.read - read0);
      const sample = new VideoSample(new VideoFrame(canvas, { timestamp: Math.round((n * 1e6) / opts.fps), duration: Math.round(1e6 / opts.fps) }));
      const r2 = performance.now();
      timing.capture += r2 - r1;
      try { await video.add(sample); } finally { sample.close(); }
      timing.encode += performance.now() - r2;
      if (n % 5 === 0) opts.onProgress?.(n / frames);
    }
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => undefined);
    throw e;
  } finally {
    media.dispose();
    comp.destroy();
  }
  opts.onProgress?.(1);
  const file = new File([output.target.buffer!], `${name.replace(/[^\w\- ]+/g, "").trim() || "pro-studio"}.mp4`, { type: "video/mp4" });
  return { file, ...size, fps: opts.fps, codec, frames, seconds: durationMs / 1000, elapsed: (performance.now() - t0) / 1000, audio: !!audioSrc, notes,
    timing: { readSec: timing.read / 1000, drawSec: timing.draw / 1000, captureSec: timing.capture / 1000, encodeSec: timing.encode / 1000 } };
}
