/**
 * On-device computer vision with Google MediaPipe (Apache-2.0): faces and everyday objects.
 * The engine (wasm) and the two models are served by this site (public/mediapipe, public/models),
 * loaded only when analysis first needs them, then reused.
 */
import { FaceDetector, FilesetResolver, ImageSegmenter, ObjectDetector } from "@mediapipe/tasks-vision";

export interface Box { x: number; y: number; w: number; h: number; score: number }
export interface Detected { label: string; score: number; box: Box }
export interface VisionResult { faces: Box[]; objects: Detected[] }

interface Detectors { face: FaceDetector; objects: ObjectDetector; segmenter: ImageSegmenter | null; delegate: "GPU" | "CPU" }
let loading: Promise<Detectors> | null = null;

// where the site's files live; a background worker is told this, since its own location differs
let siteBase: string | null = null;
export function setVisionBase(url: string) { siteBase = url.replace(/\/$/, ""); }
const base = () => siteBase ?? new URL(import.meta.env.BASE_URL, location.href).href.replace(/\/$/, "");

/**
 * The engine binary (~14 MB) is downloaded completely first (with one retry) and handed to
 * MediaPipe from memory: compiling it straight from a network stream fails if the connection
 * hiccups mid-download (seen in long test runs; common on phones), which forces a second download.
 */
let binaryUrl: Promise<string> | null = null;
function engineBinary(path: string): Promise<string> {
  if (!binaryUrl) {
    binaryUrl = (async () => {
      let lastError: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const r = await fetch(path);
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: "application/wasm" }));
        } catch (e) { lastError = e; }
      }
      throw new Error("couldn't download the vision engine: " + (lastError as Error).message);
    })().catch((e) => { binaryUrl = null; throw e; });
  }
  return binaryUrl;
}

async function load(delegate: "GPU" | "CPU"): Promise<Detectors> {
  const resolved = await FilesetResolver.forVisionTasks(`${base()}/mediapipe`);
  const files = { ...resolved, wasmBinaryPath: await engineBinary(resolved.wasmBinaryPath) };
  const face = await FaceDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${base()}/models/face_short.tflite`, delegate },
    runningMode: "IMAGE", minDetectionConfidence: 0.6,
  });
  const objects = await ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${base()}/models/efficientdet_lite0.tflite`, delegate },
    runningMode: "IMAGE", scoreThreshold: 0.5, maxResults: 6,
  });
  // subject cut-out (DeepLab v3, 21 classes; class 0 = background). Optional: analysis works without it
  const segmenter = await ImageSegmenter.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${base()}/models/deeplab_v3.tflite`, delegate },
    runningMode: "IMAGE", outputConfidenceMasks: true, outputCategoryMask: false,
  }).catch(() => null);
  return { face, objects, segmenter, delegate };
}

/** Load once; the phone's GPU is faster, the CPU works everywhere. */
function detectors(): Promise<Detectors> {
  if (!loading) loading = load("GPU").catch(() => load("CPU")).catch((e) => { loading = null; throw e; });
  return loading;
}

/** Faces and objects in one picture, as boxes in 0..1 coordinates. */
export async function detect(image: HTMLCanvasElement | OffscreenCanvas | ImageBitmap): Promise<VisionResult> {
  const d = await detectors();
  const w = image.width, h = image.height;
  const src = image as unknown as HTMLCanvasElement; // MediaPipe accepts canvases and bitmaps
  const box = (b: { originX: number; originY: number; width: number; height: number } | undefined, score: number): Box =>
    b ? { x: b.originX / w, y: b.originY / h, w: b.width / w, h: b.height / h, score } : { x: 0, y: 0, w: 0, h: 0, score };
  const faces = d.face.detect(src).detections.map((x) => box(x.boundingBox, x.categories[0]?.score ?? 0));
  const objects = d.objects.detect(src).detections.map((x) => ({
    label: x.categories[0]?.categoryName ?? "object",
    score: x.categories[0]?.score ?? 0,
    box: box(x.boundingBox, x.categories[0]?.score ?? 0),
  }));
  return { faces, objects };
}

/** Which engine runs the models (for diagnostics), or null before first use. */
export async function visionBackend(): Promise<string | null> {
  return loading ? (await loading).delegate : null;
}

export interface SubjectMask { w: number; h: number; data: Uint8Array; coverage: number }

/**
 * Soft subject mask (0 = background, 255 = subject) at about `long` pixels on the long edge, or null
 * when the picture has no clear subject (pure scenery) or segmentation isn't available.
 */
export async function segmentSubject(image: HTMLCanvasElement | OffscreenCanvas, long = 128): Promise<SubjectMask | null> {
  const d = await detectors();
  if (!d.segmenter) return null;
  const res = d.segmenter.segment(image as unknown as HTMLCanvasElement);
  try {
    const bg = res.confidenceMasks?.[0];
    if (!bg) return null;
    const w0 = bg.width, h0 = bg.height, conf = bg.getAsFloat32Array();
    const k = Math.min(1, long / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    const data = new Uint8Array(w * h);
    let fg = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = Math.min(w0 - 1, Math.floor(x / k)), sy = Math.min(h0 - 1, Math.floor(y / k));
      const v = Math.round((1 - conf[sy * w0 + sx]) * 255);
      data[y * w + x] = v;
      if (v > 127) fg++;
    }
    const coverage = fg / (w * h);
    // a "subject" covering almost nothing or almost everything isn't a usable cut-out
    return coverage > 0.03 && coverage < 0.85 ? { w, h, data, coverage } : null;
  } finally {
    res.close?.();
  }
}
