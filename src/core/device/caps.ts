// Phase 0: what can this phone/browser do? Every check is a real feature probe, not a
// user-agent guess. Each row: { key, label, ok: true | false | null (info only), detail }.

export interface CapRow { key: string; label: string; ok: boolean | null; detail: string }
const row = (key: string, label: string, ok: boolean | null, detail = ""): CapRow => ({ key, label, ok, detail });
type NavExtras = Navigator & { deviceMemory?: number; standalone?: boolean };
const nav = navigator as NavExtras;

async function videoEncode(codec: string, width: number, height: number, bitrate: number): Promise<boolean> {
  if (!("VideoEncoder" in window)) return false;
  try {
    const r = await VideoEncoder.isConfigSupported({ codec, width, height, bitrate, framerate: 30 });
    return !!r.supported;
  } catch { return false; }
}
async function videoDecode(codec: string, width: number, height: number): Promise<boolean> {
  if (!("VideoDecoder" in window)) return false;
  try {
    const r = await VideoDecoder.isConfigSupported({ codec, codedWidth: width, codedHeight: height });
    return !!r.supported;
  } catch { return false; }
}

export async function detectCaps(): Promise<CapRow[]> {
  const out: CapRow[] = [];
  const ua = navigator.userAgent;
  out.push(row("device", "Browser", null, ua));
  out.push(row("screen", "Screen", null, `${screen.width}×${screen.height} at ${devicePixelRatio}× pixel density`));
  out.push(row("cpu", "CPU cores", null, String(navigator.hardwareConcurrency || "unknown")));
  if (nav.deviceMemory) out.push(row("ram", "Memory (approx.)", null, `${nav.deviceMemory} GB`));

  // GPU
  let gpu = false, gpuDetail = "not available (iOS 26 + newer iPhone needed)";
  if (navigator.gpu) {
    try {
      // the GPU process can still be starting when the page loads: ask once more before saying no
      let a = await navigator.gpu.requestAdapter();
      if (!a) { await new Promise((r) => setTimeout(r, 600)); a = await navigator.gpu.requestAdapter(); }
      if (a) {
        gpu = true;
        const i = a.info || {};
        gpuDetail = [i.vendor, i.architecture, i.description].filter(Boolean).join(" · ") || "available";
        gpuDetail += ` · max texture ${a.limits.maxTextureDimension2D}px`;
      } else gpuDetail = "present but no GPU adapter";
    } catch (e) { gpuDetail = "error: " + (e as Error).message; }
  }
  out.push(row("webgpu", "WebGPU (fast GPU effects)", gpu, gpuDetail));
  {
    const c = document.createElement("canvas").getContext("webgl2");
    let d = "not available";
    if (c) {
      const dbg = c.getExtension("WEBGL_debug_renderer_info");
      d = (dbg ? c.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "available") + ` · max texture ${c.getParameter(c.MAX_TEXTURE_SIZE)}px`;
    }
    out.push(row("webgl2", "WebGL2 (GPU fallback)", !!c, d));
  }

  // Video
  const hasCodecs = "VideoEncoder" in window && "VideoDecoder" in window;
  out.push(row("webcodecs", "WebCodecs (video export engine)", hasCodecs, hasCodecs ? "VideoEncoder + VideoDecoder" : "missing"));
  out.push(row("h264_1080", "Export H.264 1080p", await videoEncode("avc1.640028", 1080, 1920, 8e6)));
  out.push(row("h264_4k", "Export H.264 4K", await videoEncode("avc1.640033", 2160, 3840, 30e6)));
  out.push(row("hevc_enc", "Export HEVC 1080p", await videoEncode("hvc1.1.6.L123.B0", 1080, 1920, 6e6)));
  out.push(row("hevc_dec", "Open iPhone HEVC videos", await videoDecode("hvc1.1.6.L123.B0", 1920, 1080)));
  let aac = false;
  if ("AudioEncoder" in window) {
    try { aac = !!(await AudioEncoder.isConfigSupported({ codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 })).supported; } catch { aac = false; }
  }
  out.push(row("aac", "Create new sound (AAC encoder)", aac, aac ? "" : "original sound is still kept by copying it"));

  // Sharing, storage, install
  let share = false;
  try { share = !!(navigator.canShare && navigator.canShare({ files: [new File(["x"], "t.mp4", { type: "video/mp4" })] })); } catch { share = false; }
  out.push(row("share", "Share video to apps (Instagram…)", share, share ? "share sheet with files" : "will offer download instead"));
  out.push(row("opfs", "Private project storage", !!navigator.storage?.getDirectory));
  if (navigator.storage?.estimate) {
    try {
      const e = await navigator.storage.estimate();
      out.push(row("quota", "Storage the app may use", null, `${((e.quota ?? 0) / 1e9).toFixed(1)} GB`));
    } catch { /* estimate is optional */ }
  }
  out.push(row("offline", "Works offline (service worker)", "serviceWorker" in navigator));
  out.push(row("installed", "Opened from home screen", null, (matchMedia("(display-mode: standalone)").matches || nav.standalone) ? "yes" : "no (opened in the browser)"));

  // Future AI features
  out.push(row("offscreen", "Background rendering (OffscreenCanvas)", typeof OffscreenCanvas !== "undefined"));
  const simd = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
  out.push(row("simd", "Fast AI maths (WebAssembly SIMD)", simd));
  out.push(row("audioworklet", "Live audio processing", typeof AudioWorkletNode !== "undefined"));
  return out;
}

export function capsReport(rows: CapRow[], extra: string[] = []): string {
  const mark = (ok: boolean | null) => (ok === null ? "•" : ok ? "✅" : "❌");
  return ["Pro Studio · phase 0 report", new Date().toISOString(), ""]
    .concat(rows.map((r) => `${mark(r.ok)} ${r.label}${r.detail ? ": " + r.detail : ""}`))
    .concat(extra.length ? ["", ...extra] : [])
    .join("\n");
}
