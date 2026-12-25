/**
 * Runs media analysis in a background worker (the screen stays smooth). If the browser can't run
 * it there, it falls back to the screen's thread, so analysis always happens.
 */
import type { MediaAnalysis } from "./analyze";

let worker: Worker | null = null;
let workerBroken = false;
let nextId = 1;
const pending = new Map<number, { ok: (a: MediaAnalysis) => void; bad: (e: Error) => void; progress?: (p: number) => void }>();

function getWorker(): Worker | null {
  if (workerBroken || typeof Worker === "undefined") return null;
  if (!worker) {
    try {
      worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "classic" });
      worker.onmessage = (e: MessageEvent<{ id: number; progress?: number; result?: MediaAnalysis; error?: string }>) => {
        const p = pending.get(e.data.id);
        if (!p) return;
        if (e.data.progress !== undefined) { p.progress?.(e.data.progress); return; }
        pending.delete(e.data.id);
        if (e.data.result) p.ok(e.data.result); else p.bad(new Error(e.data.error ?? "analysis failed"));
      };
      worker.onerror = () => {
        // the worker itself can't run here: finish everything on the main thread instead
        workerBroken = true;
        worker = null;
        for (const [, p] of pending) p.bad(new Error("__worker_unavailable__"));
        pending.clear();
      };
    } catch {
      workerBroken = true;
      return null;
    }
  }
  return worker;
}

export async function analyzeInBackground(blob: Blob, kind: "image" | "video", onProgress?: (p: number) => void): Promise<MediaAnalysis> {
  const w = getWorker();
  if (w) {
    try {
      return await new Promise<MediaAnalysis>((ok, bad) => {
        const id = nextId++;
        pending.set(id, { ok, bad, progress: onProgress });
        w.postMessage({ id, blob, kind, base: new URL(import.meta.env.BASE_URL, location.href).href });
      });
    } catch (e) {
      if ((e as Error).message !== "__worker_unavailable__") throw e;
    }
  }
  const { analyzeMedia } = await import("./analyze");
  return analyzeMedia(blob, kind, onProgress);
}

export { ANALYSIS_VERSION } from "./version";
