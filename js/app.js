// Phase 0 test app: phone capabilities, live GPU grading with an fps meter, 10-second export.
import { detectCaps, capsReport } from "./caps.js";
import { createGrader, PRESETS, RANGES, DEFAULTS } from "./grader.js";
import { exportGraded } from "./export.js";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const LABELS = { exposure: "Exposure", contrast: "Contrast", saturation: "Saturation", warmth: "Warmth", tint: "Tint", fade: "Fade", vignette: "Vignette" };

const state = { caps: [], file: null, grader: null, settings: { ...DEFAULTS }, preset: "Original", liveFps: null, exportResult: null, error: null };

// ---------- 1. capabilities ----------
async function showCaps() {
  state.caps = await detectCaps();
  const ul = $("caps");
  ul.textContent = "";
  for (const r of state.caps) {
    const li = el("li");
    li.append(el("span", "m", r.ok === null ? "•" : r.ok ? "✅" : "❌"), el("span", null, r.label));
    if (r.detail) li.append(el("span", "d", r.detail));
    ul.append(li);
  }
}

// ---------- 2. live preview ----------
function buildControls() {
  const pr = $("presets");
  pr.textContent = "";
  for (const name of Object.keys(PRESETS)) {
    const b = el("button", "chip" + (name === state.preset ? " on" : ""), name);
    b.addEventListener("click", () => {
      state.preset = name;
      state.settings = { ...DEFAULTS, ...PRESETS[name] };
      buildControls();
    });
    pr.append(b);
  }
  const sl = $("sliders");
  sl.textContent = "";
  for (const key of Object.keys(DEFAULTS)) {
    const [min, max] = RANGES[key];
    const wrap = el("label", "sl");
    const input = el("input");
    Object.assign(input, { type: "range", min, max, step: 0.01, value: state.settings[key] });
    const val = el("span", null, state.settings[key].toFixed(2));
    input.addEventListener("input", () => {
      state.settings[key] = +input.value;
      val.textContent = (+input.value).toFixed(2);
      state.preset = "Custom";
      document.querySelectorAll("#presets .chip").forEach((c) => c.classList.remove("on"));
    });
    wrap.append(el("span", null, LABELS[key]), input, val);
    sl.append(wrap);
  }
  pr.hidden = sl.hidden = false;
}

async function startPreview(file) {
  const video = $("src");
  if (video.src) URL.revokeObjectURL(video.src);
  video.src = URL.createObjectURL(file);
  await new Promise((ok, bad) => { video.onloadedmetadata = ok; video.onerror = () => bad(new Error("This video can't be played here.")); });
  // a new canvas every time: a canvas can only ever hold one GPU context
  const old = $("view");
  const canvas = el("canvas");
  canvas.id = "view";
  old.replaceWith(canvas);
  const long = Math.max(video.videoWidth, video.videoHeight), k = Math.min(1, 1280 / long);
  canvas.width = Math.round(video.videoWidth * k);
  canvas.height = Math.round(video.videoHeight * k);
  state.grader?.destroy();
  state.grader = await createGrader(canvas);
  $("engine").textContent = state.grader.name;
  $("stage").hidden = false;
  buildControls();
  await video.play();

  let frames = 0, t0 = performance.now(), misses = 0;
  const grader = state.grader;
  const tick = () => {
    if (state.grader !== grader) return; // a newer video replaced this loop
    if (video.readyState >= 2) {
      try {
        grader.render(video, state.settings);
        frames++;
        misses = 0;
      } catch (err) {
        // WebGPU refuses a video with no decoded picture yet: skip it; give up only if it never recovers
        if (++misses > 90) { showError("Preview stopped: " + err.message); return; }
      }
    }
    const now = performance.now();
    if (now - t0 >= 1000) {
      state.liveFps = Math.round((frames * 1000) / (now - t0));
      $("fps").textContent = state.liveFps + " fps";
      frames = 0; t0 = now;
    }
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(tick);
    else requestAnimationFrame(tick);
  };
  // start on the first decoded frame, not before it
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(tick);
  else requestAnimationFrame(tick);
}

$("pick").addEventListener("change", async (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  state.file = f;
  showError(null);
  try {
    await startPreview(f);
    $("export").disabled = false;
  } catch (err) {
    showError("Preview failed: " + err.message);
  }
});

// ---------- 3. export ----------
$("export").addEventListener("click", async () => {
  if (!state.file) return;
  const btn = $("export");
  btn.disabled = true;
  btn.textContent = "Exporting…";
  showError(null);
  $("result").hidden = true;
  $("progress").hidden = false;
  $("bar").style.width = "0%";
  const maxEdge = +document.querySelector("input[name=size]:checked").value;
  try {
    const r = await exportGraded(state.file, state.settings, { seconds: 10, maxEdge, onProgress: (p) => { $("bar").style.width = Math.round(p * 100) + "%"; } });
    state.exportResult = r;
    const v = $("outVideo");
    if (v.src) URL.revokeObjectURL(v.src);
    v.src = URL.createObjectURL(r.file);
    const stats = $("stats");
    stats.textContent = "";
    const add = (label, value) => { const li = el("li", null, label); li.prepend(el("b", null, value)); stats.append(li); };
    add("export speed", (r.frames / r.elapsed).toFixed(1) + " fps");
    add("time taken", r.elapsed.toFixed(1) + " s");
    add("size", `${r.width}×${r.height}`);
    add("file", (r.file.size / 1e6).toFixed(1) + " MB");
    add("sound", r.audio ? "kept" : "none");
    add("engine", r.backend);
    $("result").hidden = false;
  } catch (err) {
    showError("Export failed: " + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Export 10 seconds";
    $("progress").hidden = true;
  }
});

$("share").addEventListener("click", async () => {
  const f = state.exportResult?.file;
  if (!f) return;
  if (navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f], title: "Pro Studio export" }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const a = el("a");
  a.href = URL.createObjectURL(f);
  a.download = f.name;
  a.click();
});

// ---------- report ----------
function showError(msg) {
  state.error = msg;
  $("err").hidden = !msg;
  $("err").textContent = msg || "";
}

$("copy").addEventListener("click", async () => {
  const extra = [];
  extra.push(`Live preview: ${state.liveFps != null ? state.liveFps + " fps on " + (state.grader?.name || "?") : "not run"}`);
  const r = state.exportResult;
  extra.push(r ? `Export: ${r.width}x${r.height}, ${r.seconds.toFixed(1)} s of video in ${r.elapsed.toFixed(1)} s (${(r.frames / r.elapsed).toFixed(1)} fps), ${(r.file.size / 1e6).toFixed(1)} MB, sound ${r.audio ? "kept" : "none"}, ${r.backend}` : "Export: not run");
  if (state.error) extra.push("Last error: " + state.error);
  const text = capsReport(state.caps, extra);
  $("report").textContent = text;
  $("report").hidden = false;
  try { await navigator.clipboard.writeText(text); $("copy").textContent = "Copied ✓  paste it in the chat"; } catch { $("copy").textContent = "Select the text below and copy it"; }
});

showCaps();
