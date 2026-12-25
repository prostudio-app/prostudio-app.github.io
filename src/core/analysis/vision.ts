/**
 * On-device computer vision with Google MediaPipe (Apache-2.0): faces and everyday objects.
 * The engine (wasm) and the two models are served by this site (public/mediapipe, public/models),
 * loaded only when analysis first needs them, then reused.
 */
import { FaceDetector, FilesetResolver, ObjectDetector } from "@mediapipe/tasks-vision";

export interface Box { x: number; y: number; w: number; h: number; score: number }
export interface Detected { label: string; score: number; box: Box }
export interface VisionResult { faces: Box[]; objects: Detected[] }

interface Detectors { face: FaceDetector; objects: ObjectDetector; delegate: "GPU" | "CPU" }
let loading: Promise<Detectors> | null = null;

const base = () => new URL(import.meta.env.BASE_URL, location.href).href.replace(/\/$/, "");

async function load(delegate: "GPU" | "CPU"): Promise<Detectors> {
  const files = await FilesetResolver.forVisionTasks(`${base()}/mediapipe`);
  const face = await FaceDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${base()}/models/face_short.tflite`, delegate },
    runningMode: "IMAGE", minDetectionConfidence: 0.6,
  });
  const objects = await ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${base()}/models/efficientdet_lite0.tflite`, delegate },
    runningMode: "IMAGE", scoreThreshold: 0.5, maxResults: 6,
  });
  return { face, objects, delegate };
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
