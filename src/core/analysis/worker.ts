/// <reference lib="webworker" />
/**
 * Background analysis: runs the analysis engine off the screen's thread, so the app never freezes
 * while photos and clips are being analysed. Messages: { id, blob, kind, base } in;
 * { id, progress } and then { id, result } or { id, error } out.
 */
import { analyzeMedia } from "./analyze";
import { setVisionBase } from "./vision";

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = async (e: MessageEvent<{ id: number; blob: Blob; kind: "image" | "video"; base: string }>) => {
  const { id, blob, kind, base } = e.data;
  setVisionBase(base);
  try {
    const result = await analyzeMedia(blob, kind, (progress) => self.postMessage({ id, progress }));
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: (err as Error).message });
  }
};
