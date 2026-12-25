import { useCallback, useEffect, useRef, useState } from "react";
import type { MediaItem, Project } from "../../core/storage/projects";
import { ASPECTS, type AspectRatio } from "../../core/schema/timeline";
import { formatBytes, formatDuration, orientationOf } from "../../core/util/format";
import { store } from "../store";
import { href, navigate } from "../router";
import { BlobImage, Button, Card, TopBar } from "../components/ui";
import type { MediaAnalysis } from "../../core/analysis/analyze";

interface Tile { item: MediaItem; thumb: Blob | null }

const ASPECT_LABEL: Record<AspectRatio, string> = { "9:16": "Reels / Shorts", "16:9": "YouTube", "1:1": "Square", "4:5": "Feed post" };

export function ProjectScreen({ id }: { id: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [analysing, setAnalysing] = useState<{ id: string; label: string } | null>(null);
  const analysingRef = useRef(false);
  const failed = useRef(new Set<string>()); // items whose analysis failed: not retried this visit
  const away = useRef(false);
  useEffect(() => { away.current = false; return () => { away.current = true; }; }, []);
  const fileInput = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    const p = await store.getProject(id);
    if (!p) { setMissing(true); return; }
    setProject(p);
    const media = await store.listMedia(id);
    // songs live with the edit's music, not among the photos and videos
    setTiles(await Promise.all(media.filter((m) => m.kind !== "audio").map(async (item) => ({ item, thumb: await store.getThumbnail(item.id) }))));
  }, [id]);

  useEffect(() => { reload().catch((e) => setProblems([(e as Error).message])); }, [reload]);

  // Analyse every item that has no (current) analysis, one at a time, in the background.
  const analyseAll = useCallback(async () => {
    if (analysingRef.current) return;
    analysingRef.current = true;
    try {
      // analysis runs in a background worker (falls back to this thread if the phone can't)
      const { analyzeInBackground: analyzeMedia, ANALYSIS_VERSION } = await import("../../core/analysis/client");
      for (;;) {
        if (away.current) break; // left the project screen: stop, so playback elsewhere stays smooth
        const media = await store.listMedia(id);
        const todo = media.filter((m) => (m.kind === "image" || m.kind === "video") && m.analysis?.version !== ANALYSIS_VERSION && !failed.current.has(m.id));
        if (!todo.length) break;
        const m = todo[0], left = todo.length;
        setAnalysing({ id: m.id, label: `Analysing ${m.name} · ${left} left` });
        const blob = await store.getFile(m.id);
        if (!blob) break;
        try {
          const analysis = await analyzeMedia(blob, m.kind as "image" | "video", (pr) => setAnalysing({ id: m.id, label: `Analysing ${m.name} · ${Math.round(pr * 100)}% · ${left} left` }));
          await store.updateMedia({ ...m, analysis });
        } catch (e) {
          failed.current.add(m.id); // keep the item usable without analysis, try the next one
          setProblems((ps) => [...ps, `${m.name}: analysis failed (${(e as Error).message})`]);
        }
        await reload();
      }
    } finally {
      analysingRef.current = false;
      setAnalysing(null);
    }
  }, [id, reload]);

  useEffect(() => { if (tiles.some((t) => t.item.kind !== "audio" && !t.item.analysis && !failed.current.has(t.item.id))) analyseAll(); }, [tiles, analyseAll]);

  const addFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (!list.length) return;
    const bad: string[] = [];
    setBusy("Preparing…");
    const { probeFile } = await import("../../core/media/probe"); // the video engine loads on first use
    for (let i = 0; i < list.length; i++) {
      setBusy(`Reading ${i + 1} of ${list.length}…`);
      try {
        const probed = await probeFile(list[i]);
        if (probed.kind === "video" && !probed.decodable) throw new Error(`${list[i].name}: this phone can't decode its video (${probed.videoCodec ?? "unknown codec"})`);
        await store.addMedia(id, list[i], probed);
      } catch (e) {
        bad.push((e as Error).message);
      }
    }
    setBusy(null);
    setProblems(bad);
    await reload();
  };

  /** Move a photo or clip one place earlier (-1) or later (+1) in the project's list. */
  const move = async (mediaId: string, by: -1 | 1) => {
    const list = tiles.map((t) => t.item);
    const i = list.findIndex((m) => m.id === mediaId), j = i + by;
    if (i < 0 || j < 0 || j >= list.length) return;
    const a = list[i], b = list[j];
    await store.updateMedia({ ...a, order: b.order });
    await store.updateMedia({ ...b, order: a.order === b.order ? a.order + by : a.order });
    await reload();
  };

  const remove = async (mediaId: string) => {
    await store.removeMedia(mediaId);
    setOpen(null);
    await reload();
  };

  const setAspect = async (aspect: AspectRatio) => {
    if (!project) return;
    const p = { ...project, timeline: { ...project.timeline, output: { ...project.timeline.output, aspect, ...ASPECTS[aspect] } } };
    await store.saveProject(p);
    setProject(p);
  };

  const rename = async (name: string) => {
    if (!project || !name.trim() || name === project.name) return;
    const p = { ...project, name: name.trim() };
    await store.saveProject(p);
    setProject(p);
  };

  const del = async () => {
    if (!project) return;
    await store.deleteProject(project.id);
    navigate({ name: "home" });
  };

  if (missing) {
    return (
      <div className="min-h-screen">
        <TopBar title="Not found" back={href({ name: "home" })} />
        <p className="p-6 text-muted">This project doesn't exist on this device.</p>
      </div>
    );
  }
  if (!project) return <div className="min-h-screen"><TopBar title="Loading…" back={href({ name: "home" })} /></div>;

  const photos = tiles.filter((t) => t.item.kind === "image").length;
  const videos = tiles.filter((t) => t.item.kind === "video");
  const videoMs = videos.reduce((s, t) => s + t.item.durationMs, 0);

  return (
    <div className="min-h-screen pb-36"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}>
      <TopBar back={href({ name: "home" })}
        title={<input aria-label="Project name" defaultValue={project.name} onBlur={(e) => rename(e.target.value)}
          className="w-full bg-transparent font-semibold outline-none focus:underline" />} />

      <main className="mx-auto max-w-2xl space-y-4 px-4 pt-4">
        <Card>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-lg font-semibold">Your media</h2>
            <span className="text-sm text-muted" data-testid="media-summary">
              {photos} {photos === 1 ? "photo" : "photos"} · {videos.length} {videos.length === 1 ? "video" : "videos"}{videos.length ? ` · ${formatDuration(videoMs)}` : ""}
            </span>
          </div>

          <input ref={fileInput} id="add-media" type="file" multiple accept="image/*,video/*" className="hidden"
            onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} />
          <Button kind="primary" className="w-full" disabled={!!busy} onClick={() => fileInput.current?.click()}>
            {busy ?? "＋ Add photos & videos"}
          </Button>
          {analysing && <p className="mt-2 truncate text-center text-xs text-accent2" data-testid="analysis-status">{analysing.label}</p>}

          {problems.length > 0 && (
            <ul className="mt-3 space-y-1 rounded-2xl border border-bad/40 bg-bad/10 p-3 text-sm text-bad" data-testid="problems">
              {problems.map((p, i) => <li key={i}>{p}</li>)}
            </ul>
          )}

          {tiles.length === 0 ? (
            <p className="mt-4 rounded-2xl border border-dashed border-line p-6 text-center text-sm text-muted">
              Add the photos and clips for your video. Mix both: the editor picks the best moments.
            </p>
          ) : (
            <ul className="mt-4 grid grid-cols-3 gap-2" data-testid="media-grid">
              {tiles.map(({ item, thumb }) => (
                <li key={item.id} className="relative">
                  <button onClick={() => setOpen(open === item.id ? null : item.id)}
                    className={`block w-full overflow-hidden rounded-xl border ${open === item.id ? "border-accent" : "border-line"}`}>
                    <BlobImage blob={thumb} alt={item.name} className="aspect-square w-full object-cover" />
                    <span className="absolute bottom-1 left-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-semibold backdrop-blur">
                      {item.kind === "video" ? `▶ ${formatDuration(item.durationMs)}` : "Photo"}
                    </span>
                    {item.analysis && item.analysis.quality >= 70 && <span className="absolute right-1 top-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-semibold text-[#ffd166] backdrop-blur" title="High quality">★</span>}
                    {analysing?.id === item.id && <span className="absolute inset-0 grid place-items-center bg-black/45 text-[11px] font-semibold">Analysing…</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {open && (() => {
            const m = tiles.find((t) => t.item.id === open)?.item;
            if (!m) return null;
            return (
              <div className="mt-3 rounded-2xl border border-line bg-panel2 p-3 text-sm" data-testid="media-details">
                <div className="mb-2 truncate font-semibold">{m.name}</div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-muted">
                  <dt>Shape</dt><dd className="text-fg">{orientationOf(m.width, m.height)} · {m.width}×{m.height}</dd>
                  {m.kind === "video" && <><dt>Length</dt><dd className="text-fg">{formatDuration(m.durationMs)} · {Math.round(m.fps)} fps</dd></>}
                  {m.kind === "video" && <><dt>Sound</dt><dd className="text-fg">{m.hasAudio ? "Yes" : "No"}</dd></>}
                  {m.kind === "video" && <><dt>Format</dt><dd className="text-fg">{m.videoCodec ?? "?"}{m.rotation ? ` · turned ${m.rotation}°` : ""}</dd></>}
                  <dt>Size</dt><dd className="text-fg">{formatBytes(m.bytes)}</dd>
                </dl>
                {m.analysis ? <AnalysisView a={m.analysis} kind={m.kind} /> : <p className="mt-2 text-xs text-muted">{analysing?.id === m.id ? "Analysing…" : "Waiting for analysis…"}</p>}
                <div className="mt-3 grid grid-cols-2 gap-2" data-testid="reorder">
                  <Button className="min-h-10 text-sm" disabled={tiles[0]?.item.id === m.id} onClick={() => move(m.id, -1)}>◀ Earlier</Button>
                  <Button className="min-h-10 text-sm" disabled={tiles[tiles.length - 1]?.item.id === m.id} onClick={() => move(m.id, 1)}>Later ▶</Button>
                </div>
                <Button kind="danger" className="mt-2 w-full" onClick={() => remove(m.id)}>Remove from project</Button>
              </div>
            );
          })()}
        </Card>

        <Card>
          <h2 className="mb-3 text-lg font-semibold">Format</h2>
          <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Aspect ratio">
            {(Object.keys(ASPECTS) as AspectRatio[]).map((a) => {
              const on = project.timeline.output.aspect === a;
              const { width, height } = ASPECTS[a];
              return (
                <button key={a} role="radio" aria-checked={on} onClick={() => setAspect(a)}
                  className={`flex flex-col items-center gap-1.5 rounded-2xl border p-2 ${on ? "border-accent bg-accent/15" : "border-line bg-panel2"}`}>
                  <span className="grid h-10 place-items-center">
                    <span className={`block rounded-[4px] border-2 ${on ? "border-accent" : "border-muted"}`} style={{ width: 26 * Math.min(1, width / height), height: 26 * Math.min(1, height / width) }} />
                  </span>
                  <span className="text-sm font-semibold">{a}</span>
                  <span className="text-center text-[10px] leading-tight text-muted">{ASPECT_LABEL[a]}</span>
                </button>
              );
            })}
          </div>
        </Card>

        <button onClick={del} className="w-full py-3 text-sm text-bad">Delete project</button>
      </main>

      <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-ink/90 backdrop-blur-xl">
        <div className="mx-auto max-w-2xl p-3">
          <Button kind="primary" className="w-full" disabled={tiles.length === 0} onClick={() => navigate(project.edit ? { name: "edit", id } : { name: "templates", id })}>
            {project.edit ? "Open my edit →" : "Choose a template →"}
          </Button>
          {tiles.length === 0 && <p className="mt-1.5 text-center text-xs text-muted">Add photos or videos first.</p>}
        </div>
      </div>
    </div>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const CATEGORY: Record<MediaAnalysis["category"], string> = { people: "People", animals: "Animals", food: "Food", vehicles: "Vehicles", objects: "Objects", scenery: "Scenery" };

/** What the analysis engine found, in plain words. */
function AnalysisView({ a, kind }: { a: MediaAnalysis; kind: string }) {
  const motion = a.motion < 0.01 ? "Still" : a.motion < 0.04 ? "Gentle" : a.motion < 0.09 ? "Lively" : "Fast";
  return (
    <div className="mt-3 border-t border-line pt-3" data-testid="analysis">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted">Analysis</span>
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-line"><span className="block h-full grad" style={{ width: `${a.quality}%` }} /></span>
        <span className="text-xs font-semibold" data-testid="quality">Quality {a.quality}</span>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-muted">
        <dt>Content</dt><dd className="text-fg" data-testid="category">{CATEGORY[a.category]}{a.subjects.some((s) => s.score >= 0.6) ? ` · ${a.subjects.filter((s) => s.score >= 0.6).slice(0, 3).map((s) => s.label).join(", ")}` : ""}</dd>
        <dt>Faces</dt><dd className="text-fg" data-testid="faces">{a.faces.count}</dd>
        <dt>Light</dt><dd className="text-fg">{pct(a.brightness)} bright · contrast {pct(a.contrast * 3)}</dd>
        <dt>Sharpness</dt><dd className="text-fg">{a.sharpness >= 1 ? "Sharp" : a.sharpness >= 0.3 ? "OK" : "Soft"} ({a.sharpness.toFixed(2)})</dd>
        <dt>Subject at</dt><dd className="text-fg" data-testid="focal">{pct(a.focal.x)}, {pct(a.focal.y)} ({a.focal.source})</dd>
        {kind === "video" && <><dt>Motion</dt><dd className="text-fg" data-testid="motion">{motion} ({a.motion.toFixed(3)})</dd></>}
        {kind === "video" && <><dt>Scenes</dt><dd className="text-fg" data-testid="scenes">{a.scenesMs.length + 1}{a.scenesMs.length ? ` · cuts at ${a.scenesMs.map((t) => (t / 1000).toFixed(1) + "s").join(", ")}` : ""}</dd></>}
        {kind === "video" && a.bestMoments[0] && <><dt>Best moment</dt><dd className="text-fg" data-testid="best">{(a.bestMoments[0].startMs / 1000).toFixed(1)}–{(a.bestMoments[0].endMs / 1000).toFixed(1)}s</dd></>}
        {kind === "video" && <><dt>Sound level</dt><dd className="text-fg" data-testid="audio">{a.audio ? (a.audio.silent ? "Silent" : `peak ${a.audio.peakDb} dB`) : "No sound"}</dd></>}
      </dl>
      {a.vision === "unavailable" && <p className="mt-2 text-xs text-bad">Face and object detection couldn't start on this device.</p>}
    </div>
  );
}
