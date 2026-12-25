// Copies MediaPipe's vision engine (wasm) from node_modules into public/, so the site serves it
// itself: no third-party CDN at run time, and it works offline once cached.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const from = path.join(root, "node_modules/@mediapipe/tasks-vision/wasm");
const to = path.join(root, "public/mediapipe");
fs.mkdirSync(to, { recursive: true });
for (const f of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) {
  const src = path.join(from, f), dst = path.join(to, f);
  if (!fs.existsSync(dst) || fs.statSync(dst).size !== fs.statSync(src).size) fs.copyFileSync(src, dst);
}
console.log("mediapipe engine ready in public/mediapipe");
