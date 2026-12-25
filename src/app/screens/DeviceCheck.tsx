import { useEffect, useRef, useState } from "react";
import { capsReport, detectCaps, type CapRow } from "../../core/device/caps";
import { createGrader, DEFAULTS, PRESETS, RANGES, type GradeKey, type GradeSettings, type Grader } from "../../core/render/grader";
import { exportGraded, type GradeExportResult } from "../../core/export/gradeExport";
import { href } from "../router";
import { Button, Card, TopBar } from "../components/ui";

const LABELS: Record<GradeKey, string> = { exposure: "Exposure", contrast: "Contrast", saturation: "Saturation", warmth: "Warmth", tint: "Tint", fade: "Fade", vignette: "Vignette" };

/** Phase-0 diagnostics: what the phone can do, a live GPU grade with fps, and a 10 s export. */
export function DeviceCheck() {
  const [caps, setCaps] = useState<CapRow[] | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [engine, setEngine] = useState("");
  const [fps, setFps] = useState<number | null>(null);
  const [preset, setPreset] = useState("Original");
  const [maxEdge, setMaxEdge] = useState(1920);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<GradeExportResult | null>(null);
  const [outUrl, setOutUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<string | null>(null);
  const settings = useRef<GradeSettings>({ ...DEFAULTS });
  const [, force] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const grader = useRef<Grader | null>(null);

  useEffect(() => { detectCaps().then(setCaps); }, []);
  useEffect(() => () => { grader.current?.destroy(); grader.current = null; }, []);
  useEffect(() => () => { if (outUrl) URL.revokeObjectURL(outUrl); }, [outUrl]);

  useEffect(() => {
    if (!file || !video.current || !stage.current) return;
    const v = video.current;
    const url = URL.createObjectURL(file);
    let alive = true;
    (async () => {
      v.src = url;
      await new Promise<void>((ok, bad) => { v.onloadedmetadata = () => ok(); v.onerror = () => bad(new Error("This video can't be played here.")); });
      // a fresh canvas each time: a canvas can only ever hold one GPU context
      const canvas = document.createElement("canvas");
      const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
      canvas.width = Math.round(v.videoWidth * k);
      canvas.height = Math.round(v.videoHeight * k);
      canvas.className = "block h-auto max-h-[62vh] w-auto max-w-full";
      stage.current!.querySelector("canvas")?.remove();
      stage.current!.prepend(canvas);
      grader.current?.destroy();
      const g = await createGrader(canvas);
      grader.current = g;
      setEngine(g.name);
      await v.play();
      let frames = 0, t0 = performance.now(), misses = 0;
      const tick = () => {
        if (!alive || grader.current !== g) return;
        if (v.readyState >= 2) {
          try { g.render(v, settings.current); frames++; misses = 0; } catch (e) { if (++misses > 90) { setError("Preview stopped: " + (e as Error).message); return; } }
        }
        const now = performance.now();
        if (now - t0 >= 1000) { setFps(Math.round((frames * 1000) / (now - t0))); setEngine(g.name); frames = 0; t0 = now; }
        if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(tick); else requestAnimationFrame(tick);
      };
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(tick); else requestAnimationFrame(tick);
    })().catch((e) => setError("Preview failed: " + (e as Error).message));
    return () => { alive = false; v.pause(); URL.revokeObjectURL(url); };
  }, [file]);

  const choosePreset = (name: string) => { setPreset(name); settings.current = { ...DEFAULTS, ...PRESETS[name] }; force((n) => n + 1); };

  const runExport = async () => {
    if (!file) return;
    setError(null); setResult(null); setProgress(0);
    try {
      const r = await exportGraded(file, settings.current, { seconds: 10, maxEdge, onProgress: setProgress });
      setResult(r);
      setOutUrl(URL.createObjectURL(r.file));
    } catch (e) {
      setError("Export failed: " + (e as Error).message);
    } finally {
      setProgress(null);
    }
  };

  const share = async () => {
    if (!result) return;
    const f = result.file;
    if (navigator.canShare?.({ files: [f] })) {
      try { await navigator.share({ files: [f], title: "Pro Studio export" }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
    }
    const a = document.createElement("a");
    a.href = outUrl!; a.download = f.name; a.click();
  };

  const copyReport = async () => {
    const extra = [`Live preview: ${fps != null ? `${fps} fps on ${engine}` : "not run"}`];
    extra.push(result ? `Export: ${result.width}x${result.height}, ${result.seconds.toFixed(1)} s of video in ${result.elapsed.toFixed(1)} s (${(result.frames / result.elapsed).toFixed(1)} fps), ${(result.file.size / 1e6).toFixed(1)} MB, sound ${result.audio ? "kept" : "none"}, ${result.backend}` : "Export: not run");
    if (error) extra.push("Last error: " + error);
    const text = capsReport(caps ?? [], extra);
    setReport(text);
    try { await navigator.clipboard.writeText(text); } catch { /* the text is shown below to copy by hand */ }
  };

  return (
    <div className="min-h-screen pb-12">
      <TopBar title="Device check" back={href({ name: "home" })} />
      <main className="mx-auto max-w-2xl space-y-4 px-4 pt-4">
        <Card>
          <h2 className="text-lg font-semibold">1 · Your phone</h2>
          <p className="mb-2 text-sm text-muted">Green = ready, red = needs a workaround.</p>
          <ul id="caps" className="divide-y divide-line">
            {caps === null ? <li className="py-2 text-muted">Checking…</li> : caps.map((r) => (
              <li key={r.key} className="grid grid-cols-[22px_1fr] gap-x-2 py-2 text-sm">
                <span>{r.ok === null ? "•" : r.ok ? "✅" : "❌"}</span><span>{r.label}</span>
                {r.detail && <span className="col-start-2 break-words text-xs text-muted">{r.detail}</span>}
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <h2 className="text-lg font-semibold">2 · Live GPU colour test</h2>
          <p className="mb-3 text-sm text-muted">Pick a video; it plays through the GPU colour engine.</p>
          <label className="grad flex min-h-12 cursor-pointer items-center justify-center rounded-2xl font-semibold text-white">
            <input id="pick" type="file" accept="video/*" className="hidden" onChange={(e) => { setError(null); setFile(e.target.files?.[0] ?? null); }} />
            Choose a video
          </label>
          <div ref={stage} className={`relative mt-3 flex justify-center overflow-hidden rounded-2xl bg-black ${file ? "" : "hidden"}`}>
            <span id="fps" className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 font-mono text-xs text-ok">{fps != null ? `${fps} fps` : "–"}</span>
            <span id="engine" className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 font-mono text-xs text-[#c9c3ff]">{engine}</span>
          </div>
          <video ref={video} playsInline muted loop className="hidden" />
          {file && (
            <>
              <div className="flex gap-2 overflow-x-auto py-3" id="presets">
                {Object.keys(PRESETS).map((n) => (
                  <button key={n} onClick={() => choosePreset(n)} className={`shrink-0 rounded-full border px-3.5 py-2 text-sm font-semibold ${preset === n ? "grad border-transparent text-white" : "border-line bg-panel2"}`}>{n}</button>
                ))}
              </div>
              <div className="space-y-1">
                {(Object.keys(DEFAULTS) as GradeKey[]).map((k) => (
                  <label key={k} className="grid grid-cols-[82px_1fr_40px] items-center gap-2 text-sm">
                    <span>{LABELS[k]}</span>
                    <input type="range" min={RANGES[k][0]} max={RANGES[k][1]} step={0.01} value={settings.current[k]} className="accent-accent"
                      onChange={(e) => { settings.current = { ...settings.current, [k]: +e.target.value }; setPreset("Custom"); force((n) => n + 1); }} />
                    <span className="text-right text-xs text-muted">{settings.current[k].toFixed(2)}</span>
                  </label>
                ))}
              </div>
            </>
          )}
        </Card>

        <Card>
          <h2 className="text-lg font-semibold">3 · Export test</h2>
          <p className="mb-3 text-sm text-muted">Exports the first 10 seconds with your look and sound.</p>
          <div className="mb-3 grid grid-cols-2 gap-2">
            {[[1920, "1080p"], [0, "Original size"]].map(([v, l]) => (
              <button key={v} onClick={() => setMaxEdge(v as number)} className={`rounded-xl border p-2.5 text-sm font-semibold ${maxEdge === v ? "border-accent bg-accent/15" : "border-line bg-panel2"}`}>{l}</button>
            ))}
          </div>
          <Button kind="primary" className="w-full" disabled={!file || progress !== null} onClick={runExport}>{progress !== null ? `Exporting… ${Math.round(progress * 100)}%` : "Export 10 seconds"}</Button>
          {result && outUrl && (
            <div id="result" className="mt-3 space-y-3">
              <video id="outVideo" src={outUrl} playsInline controls className="max-h-[60vh] w-full rounded-2xl bg-black" />
              <ul id="stats" className="grid grid-cols-2 gap-2 text-xs text-muted">
                {[[`${(result.frames / result.elapsed).toFixed(1)} fps`, "export speed"], [`${result.elapsed.toFixed(1)} s`, "time taken"], [`${result.width}×${result.height}`, "size"],
                  [`${(result.file.size / 1e6).toFixed(1)} MB`, "file"], [result.audio ? "kept" : "none", "sound"], [result.backend, "engine"]].map(([v, l]) => (
                  <li key={l} className="rounded-xl border border-line bg-panel2 p-2"><b className="block text-base text-fg">{v}</b>{l}</li>
                ))}
              </ul>
              <Button kind="primary" className="w-full" onClick={share}>Save / Share video</Button>
            </div>
          )}
          {error && <p id="err" className="mt-3 text-sm text-bad">{error}</p>}
        </Card>

        <Card>
          <h2 className="text-lg font-semibold">Send me the results</h2>
          <p className="mb-3 text-sm text-muted">Copies a text report to paste in the chat. Nothing is sent by this page.</p>
          <Button className="w-full" onClick={copyReport}>{report ? "Copied ✓  paste it in the chat" : "Copy report"}</Button>
          {report && <pre id="report" className="mt-3 max-h-60 overflow-auto whitespace-pre-wrap rounded-xl bg-ink p-3 text-[11px] text-muted">{report}</pre>}
        </Card>
      </main>
    </div>
  );
}
