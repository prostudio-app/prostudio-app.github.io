// Export: decode a video file, grade every frame on the GPU, re-encode to MP4 (H.264 + AAC).
// Mediabunny (MPL-2.0, vendor/) does the demuxing, decoding, encoding and MP4 writing;
// our grader draws each frame. Rotation from iPhone metadata is baked into the frames.
import { Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, ALL_FORMATS, QUALITY_HIGH } from "mediabunny";
import { createGrader, type GradeSettings } from "../render/grader";

export interface GradeExportOptions { seconds?: number; maxEdge?: number; prefer?: "auto" | "webgpu" | "webgl2"; onProgress?: (p: number) => void }
export interface GradeExportResult { file: File; frames: number; seconds: number; elapsed: number; width: number; height: number; backend: string; audio: boolean }

/**
 * @param {File} file          the source video
 * @param {object} settings    grade settings (see grader.js DEFAULTS)
 * @param {object} opts        { seconds = 10, maxEdge = 1920 (0 = original), prefer = "auto", onProgress(p) }
 * @returns {Promise<{ file: File, frames: number, seconds: number, elapsed: number, width: number, height: number, backend: string, audio: boolean }>}
 */
export async function exportGraded(file: File | Blob, settings: Partial<GradeSettings>, opts: GradeExportOptions = {}): Promise<GradeExportResult> {
  const { seconds = 10, maxEdge = 1920, prefer = "auto", onProgress } = opts;
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error("This file has no video track.");
  // display size is already after rotation (portrait iPhone clips come out portrait)
  let w = await track.getDisplayWidth(), h = await track.getDisplayHeight();
  if (maxEdge && Math.max(w, h) > maxEdge) {
    const k = maxEdge / Math.max(w, h);
    w = Math.round(w * k);
    h = Math.round(h * k);
  }
  w -= w % 2; h -= h % 2; // H.264 needs even sizes

  const gpuCanvas = new OffscreenCanvas(w, h);
  const grader = await createGrader(gpuCanvas, prefer);
  // A GPU canvas that is not on screen only gives up its picture when asked
  // (transferToImageBitmap); each graded frame is handed over that way and drawn into a
  // plain 2D canvas that the encoder can read at any time.
  const outCanvas = new OffscreenCanvas(w, h);
  const out2d = outCanvas.getContext("2d")!;

  const duration = await input.computeDuration();
  const end = Math.min(seconds, duration);
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  let frames = 0;
  const conversion = await Conversion.init({
    input,
    output,
    trim: { start: 0, end },
    showWarnings: false,
    video: {
      width: w,
      height: h,
      fit: "cover",
      allowTransformationMetadata: false,
      forceTranscode: true,
      codec: "avc",
      quality: QUALITY_HIGH,
      process: (sample) => {
        const frame = sample.toVideoFrame();
        try {
          grader.render(frame, settings);
          const bmp = gpuCanvas.transferToImageBitmap();
          out2d.drawImage(bmp, 0, 0);
          bmp.close();
        } finally {
          frame.close();
        }
        frames++;
        return outCanvas;
      },
      processedWidth: w,
      processedHeight: h,
    },
    audio: { codec: "aac" },
  });
  if (!conversion.isValid) {
    const why = conversion.discardedTracks.map((d) => `${d.track.type}: ${d.reason}`).join(", ");
    grader.destroy();
    throw new Error("This phone can't export this video (" + why + ")");
  }
  const audio = conversion.utilizedTracks.some((t) => t.type === "audio");
  if (onProgress) conversion.onProgress = (p) => onProgress(p);
  const t0 = performance.now();
  try {
    await conversion.execute();
  } finally {
    grader.destroy();
  }
  const elapsed = (performance.now() - t0) / 1000;
  const name = ("name" in file ? file.name : "video").replace(/\.[^.]+$/, "") + "_graded.mp4";
  return {
    file: new File([output.target.buffer!], name, { type: "video/mp4" }),
    frames, seconds: end, elapsed, width: w, height: h, backend: grader.name, audio,
  };
}
