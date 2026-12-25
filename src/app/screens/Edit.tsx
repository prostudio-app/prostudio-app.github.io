import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EditSettings, MediaItem, Project } from "../../core/storage/projects";
import type { ScenePlan } from "../../core/adapt/adapt";
import { averageSpeed } from "../../core/adapt/adapt";
import { templateById } from "../../core/templates/library";
import { EFFECTS } from "../../core/effects/catalog";
import { formatDuration } from "../../core/util/format";
import { store } from "../store";
import { href, navigate } from "../router";
import { BlobImage, Button, Card, TopBar } from "../components/ui";
import { generateEdit, musicStyle, songSamples, soundSources } from "../edit";
import { SoundtrackPlayer, mixSoundtrack } from "../../core/audio/mix";
import { STYLES, type MusicStyle } from "../../core/audio/generate";
import { exportTimeline, type ExportQuality, type ExportResult } from "../../core/export/exportTimeline";
import { Player } from "../components/Player";
import type { AssetBlob } from "../../core/render/media-source";

const ROLE: Record<ScenePlan["role"], string> = { opener: "Opening", build: "Build-up", burst: "Fast cut", hero: "Hero moment", montage: "Montage", closer: "Closing" };
const MOTION: Record<string, string> = {
  none: "Still", pushIn: "Push in", pushInFast: "Fast push", pullOut: "Pull out", punchZoom: "Punch zoom", panLeft: "Pan left", panRight: "Pan right",
  tiltUp: "Tilt up", tiltDown: "Tilt down", drift: "Drift", shakeHit: "Shake hit", spinIn: "Spin in", swing3d: "3D swing", riseFade: "Rise & fade",
};
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

const blobCache = new Map<string, Promise<Blob | null>>();
const getBlob = (mediaId: string) => { if (!blobCache.has(mediaId)) blobCache.set(mediaId, store.getFile(mediaId)); return blobCache.get(mediaId)!; };

export function EditScreen({ id }: { id: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, Blob | null>>({});
  const [plan, setPlan] = useState<ScenePlan[]>([]);
  const [duration, setDuration] = useState(0);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const soundtrack = useRef(new SoundtrackPlayer());
  const [sound, setSound] = useState<string>("");
  const [songBusy, setSongBusy] = useState<string | null>(null);
  const [quality, setQuality] = useState<ExportQuality>("1080p");
  const [fps, setFps] = useState<24 | 30 | 60>(30);
  const [codec, setCodec] = useState<"avc" | "hevc">("avc");
  const [exporting, setExporting] = useState<number | null>(null);
  const [exported, setExported] = useState<ExportResult | null>(null);
  const [exportUrl, setExportUrl] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const songInput = useRef<HTMLInputElement>(null);

  const run = useCallback(async (p: Project, m: MediaItem[], edit: EditSettings) => {
    setBusy(true); setError(null);
    try {
      const { project: next, result } = await generateEdit(p, m, edit);
      setProject(next); setPlan(result.plan); setDuration(result.durationMs);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const p = await store.getProject(id);
      if (!p) { navigate({ name: "home" }); return; }
      if (!p.edit) { navigate({ name: "templates", id }); return; }
      const m = await store.listMedia(id);
      setMedia(m);
      setThumbs(Object.fromEntries(await Promise.all(m.map(async (x) => [x.id, await store.getThumbnail(x.id)] as const))));
      if (p.edit.manual) {
        // hand-edited in the advanced editor: show it as it is, never regenerate silently
        setProject(p);
        setPlan([]); // the storyboard describes generated edits; the editor shows hand edits
        setDuration(p.timeline.tracks[0].clips.reduce((a, c) => Math.max(a, c.startMs + c.durationMs), 0));
      } else await run(p, m, p.edit); // regenerate from the saved settings: media may have changed meanwhile
    })().catch((e) => setError((e as Error).message));
  }, [id, run]);

  const timeline = project?.timeline;
  useEffect(() => {
    if (!timeline) return;
    let alive = true;
    setSound(timeline.music ? "Preparing music…" : "Preparing sound…");
    const t = setTimeout(async () => {
      try {
        const buf = await mixSoundtrack(timeline, soundSources);
        if (!alive) return;
        soundtrack.current.buffer = buf;
        setSound(buf ? (timeline.music ? `♪ ${timeline.assets[timeline.music.assetId]?.name ?? "Music"}` : "♪ Clip sound") : "No sound");
      } catch (e) { if (alive) setSound("Sound unavailable: " + (e as Error).message); }
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [timeline]);
  useEffect(() => () => { if (exportUrl) URL.revokeObjectURL(exportUrl); }, [exportUrl]);
  const playerAudio = useMemo(() => ({ play: (ms: number) => soundtrack.current.play(ms), stop: () => soundtrack.current.stop(), now: () => soundtrack.current.now() }), []);

  if (!project?.edit) return <div className="min-h-screen"><TopBar title="Loading…" back={href({ name: "project", id })} />{error && <p className="p-4 text-bad">{error}</p>}</div>;
  const edit = project.edit;
  const template = templateById(edit.templateId)!;
  const update = (patch: Partial<EditSettings>) => run(project, media, { ...edit, ...patch, manual: false });
  const byId = new Map(media.map((m) => [m.id, m]));
  const assetBlob = async (assetId: string): Promise<AssetBlob | null> => {
    const m = byId.get(assetId);
    const blob = m ? await getBlob(assetId) : null;
    return m && blob ? { kind: m.kind === "video" ? "video" : "image", blob } : null;
  };

  const addSong = async (f: File) => {
    setSongBusy("Reading your song…");
    try {
      const { probeFile } = await import("../../core/media/probe");
      const probed = await probeFile(f);
      if (probed.kind !== "audio" && !probed.hasAudio) throw new Error("this file has no sound");
      const item = await store.addMedia(id, f, { ...probed, kind: "audio" });
      setSongBusy("Finding the beats…");
      const s = await songSamples(f);
      if (!s) throw new Error("this phone can't decode the song");
      const { detectBeats } = await import("../../core/audio/beats");
      const r = detectBeats(s.samples, s.sampleRate);
      const m = await store.listMedia(id);
      setMedia(m);
      await run(project, m, { ...edit, music: { kind: "upload", mediaId: item.id, bpm: r.bpm, beatsMs: r.beatsMs } });
    } catch (e) {
      setError("Song not added: " + (e as Error).message);
    } finally {
      setSongBusy(null);
    }
  };

  const runExport = async () => {
    setExported(null); setExporting(0); setError(null);
    abort.current = new AbortController();
    try {
      const audio = await mixSoundtrack(project.timeline, soundSources);
      const r = await exportTimeline(project.timeline, assetBlob, { quality, fps, codec, audio, onProgress: setExporting, signal: abort.current.signal }, `${edit.title || template.name}`);
      setExported(r);
      setExportUrl(URL.createObjectURL(r.file));
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError("Export failed: " + (e as Error).message);
    } finally {
      setExporting(null);
    }
  };

  const shareExport = async () => {
    if (!exported || !exportUrl) return;
    const f = exported.file;
    if (navigator.canShare?.({ files: [f] })) {
      try { await navigator.share({ files: [f], title: edit.title || template.name }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
    }
    const a = document.createElement("a");
    a.href = exportUrl; a.download = f.name; a.click();
  };

  return (
    <div className="min-h-screen pb-36">
      <TopBar title={template.name} back={href({ name: "templates", id })}
        right={<span className="pr-1 text-sm text-muted" data-testid="edit-duration">{formatDuration(duration)}</span>} />
      <main className="mx-auto max-w-2xl space-y-4 px-4 pt-4">
        {error && <p className="rounded-2xl border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</p>}

        <Player timeline={project.timeline} assets={assetBlob} audio={playerAudio} />

        <div className="grid grid-cols-1 gap-2">
          <Button onClick={() => navigate({ name: "editor", id })} data-testid="open-editor">✎ Advanced editor (timeline, trims, effects)</Button>
          {edit.manual && (
            <p className="rounded-2xl border border-accent/40 bg-accent/10 p-3 text-xs text-[#c9c3ff]" data-testid="manual-note">
              You edited this by hand. The changes below (regenerate, template, media, music, text) rebuild the edit and replace your hand edits.
            </p>
          )}
        </div>

        <Card>
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => update({ seed: edit.seed + 1 })} disabled={busy}>↻ Regenerate</Button>
            <Button onClick={() => navigate({ name: "templates", id })}>Change template</Button>
          </div>
          <label className="mt-3 flex items-center justify-between gap-3 text-sm">
            <span>Use all my media <span className="block text-xs text-muted">Off: the editor keeps the best shots</span></span>
            <input type="checkbox" checked={edit.includeAll} onChange={(e) => update({ includeAll: e.target.checked })} className="h-5 w-5 accent-accent" data-testid="include-all" />
          </label>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="text-xs text-muted">Title
              <input defaultValue={edit.title} onBlur={(e) => e.target.value !== edit.title && update({ title: e.target.value })} data-testid="title-input"
                className="mt-1 w-full rounded-xl border border-line bg-panel2 px-3 py-2 text-sm text-fg outline-none focus:border-accent" />
            </label>
            <label className="text-xs text-muted">Closing text
              <input defaultValue={edit.outro} onBlur={(e) => e.target.value !== edit.outro && update({ outro: e.target.value })}
                className="mt-1 w-full rounded-xl border border-line bg-panel2 px-3 py-2 text-sm text-fg outline-none focus:border-accent" />
            </label>
          </div>
        </Card>

        <Card>
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="font-semibold">Music</h2>
            <span className="truncate pl-2 text-xs text-accent2" data-testid="sound-status">{songBusy ?? sound}</span>
          </div>
          <div className="flex flex-wrap gap-2" data-testid="music-options">
            {([["auto", `Auto · ${STYLES[musicStyle(template, { ...edit, music: { kind: "auto" } })!].label}`], ...Object.entries(STYLES).map(([k, v]) => [k, v.label]), ["none", "No music"]] as [string, string][]).map(([k, label]) => {
              const m = edit.music ?? { kind: "auto" };
              const on = k === "auto" ? m.kind === "auto" : k === "none" ? m.kind === "none" : m.kind === "generated" && m.style === k;
              return (
                <button key={k} onClick={() => update({ music: k === "auto" ? { kind: "auto" } : k === "none" ? { kind: "none" } : { kind: "generated", style: k as MusicStyle } })}
                  className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${on ? "grad border-transparent text-white" : "border-line bg-panel2"}`}>{label}</button>
              );
            })}
            <button onClick={() => songInput.current?.click()} disabled={!!songBusy} data-testid="upload-song"
              className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${edit.music?.kind === "upload" ? "grad border-transparent text-white" : "border-line bg-panel2"}`}>
              {edit.music?.kind === "upload" ? `♪ Your song · ${Math.round(edit.music.bpm)} bpm` : "＋ Your own song"}
            </button>
            <input ref={songInput} type="file" accept="audio/*" className="hidden" id="song-input" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) addSong(f); }} />
          </div>
          <p className="mt-2 text-xs text-muted">Built-in music is composed by the app, so it's free to use anywhere. With your own song, the cuts follow its beats.</p>
        </Card>

        <section>
          <h2 className="mb-2 flex items-baseline justify-between text-sm font-semibold uppercase tracking-wider text-muted">
            <span>Storyboard</span><span data-testid="scene-count">{plan.length} scenes · {project.timeline.transitions.length} transitions</span>
          </h2>
          <ol className="space-y-2" data-testid="storyboard">
            {plan.map((s, i) => {
              const m = byId.get(s.mediaId);
              const sp = averageSpeed(s.speed);
              return (
                <li key={s.instanceId}>
                  {s.transitionIn && (
                    <div className="flex items-center gap-2 py-1 pl-6 text-[11px] text-accent2" data-testid="transition">
                      <span className="h-3 w-px bg-accent2/60" />{EFFECTS[s.transitionIn.type]?.label ?? s.transitionIn.type} · {secs(s.transitionIn.durationMs)}
                    </div>
                  )}
                  <button onClick={() => setReplacing(replacing === s.instanceId ? null : s.instanceId)} data-testid="scene"
                    className={`flex w-full items-center gap-3 rounded-2xl border bg-panel p-2 text-left ${replacing === s.instanceId ? "border-accent" : "border-line"}`}>
                    <span className="w-5 text-center text-xs text-muted">{i + 1}</span>
                    <BlobImage blob={thumbs[s.mediaId] ?? null} className="h-16 w-12 shrink-0 rounded-lg object-cover" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-sm font-semibold">
                        {ROLE[s.role]}{s.pinned && <span className="rounded bg-accent/25 px-1 text-[10px] text-[#c9c3ff]">your pick</span>}{s.reused && <span className="rounded bg-line px-1 text-[10px] text-muted">reused</span>}
                      </span>
                      <span className="block truncate text-xs text-muted">{secs(s.startMs)}–{secs(s.startMs + s.durationMs)} · {MOTION[s.motion] ?? s.motion}{sp < 0.98 ? ` · slow-mo ${Math.round(sp * 100)}%` : ""}</span>
                      <span className="block truncate text-[11px] text-muted">{m?.name}{m?.kind === "video" ? ` · uses ${secs(s.inMs)}–${secs(s.inMs + Math.min(m.durationMs, s.durationMs * sp))}` : ""}</span>
                    </span>
                  </button>
                  {replacing === s.instanceId && (
                    <div className="mt-2 rounded-2xl border border-line bg-panel2 p-2" data-testid="replace-sheet">
                      <p className="mb-2 px-1 text-xs text-muted">Pick media for this scene. Its motion, timing and transition stay the same.</p>
                      <ul className="grid grid-cols-5 gap-1.5">
                        {media.filter((x) => x.kind !== "audio").map((x) => (
                          <li key={x.id}>
                            <button onClick={() => { setReplacing(null); update({ pins: { ...edit.pins, [s.instanceId]: x.id } }); }} data-testid="replace-option"
                              className={`block w-full overflow-hidden rounded-lg border ${x.id === s.mediaId ? "border-accent" : "border-transparent"}`}>
                              <BlobImage blob={thumbs[x.id] ?? null} className="aspect-square w-full object-cover" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>

        <Card className="scroll-mt-20">
          <h2 className="mb-3 font-semibold" id="export">Export</h2>
          <div className="space-y-2 text-sm">
            {([["Quality", ["720p", "1080p", "4K"], quality, setQuality], ["Frame rate", [24, 30, 60], fps, setFps], ["Format", ["avc", "hevc"], codec, setCodec]] as const).map(([label, opts, val, set]) => (
              <div key={label} className="flex items-center gap-2">
                <span className="w-24 text-muted">{label}</span>
                <div className="grid flex-1 grid-cols-3 gap-1.5">
                  {opts.map((o) => (
                    <button key={String(o)} onClick={() => (set as (v: typeof o) => void)(o)} data-testid={`opt-${o}`}
                      className={`rounded-xl border py-2 font-semibold ${val === o ? "border-accent bg-accent/15" : "border-line bg-panel2"}`}>{o === "avc" ? "H.264" : o === "hevc" ? "HEVC" : typeof o === "number" ? `${o} fps` : o}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {exporting !== null && (
            <div className="mt-3">
              <div className="h-2 overflow-hidden rounded-full bg-line"><div className="grad h-full transition-all" style={{ width: `${Math.round(exporting * 100)}%` }} /></div>
              <div className="mt-1 flex justify-between text-xs text-muted"><span data-testid="export-progress">Exporting… {Math.round(exporting * 100)}%</span><button onClick={() => abort.current?.abort()} className="text-bad">Cancel</button></div>
            </div>
          )}
          {exported && exportUrl && (
            <div className="mt-3 space-y-2" data-testid="export-result">
              <video src={exportUrl} controls playsInline className="max-h-[50vh] w-full rounded-2xl bg-black" data-testid="export-video" />
              <p className="text-xs text-muted" data-testid="export-stats">{exported.width}×{exported.height} · {exported.fps} fps · {exported.codec === "avc" ? "H.264" : "HEVC"} · {(exported.file.size / 1e6).toFixed(1)} MB · {exported.audio ? "with sound" : "silent"} · made in {exported.elapsed.toFixed(0)} s</p>
              {exported.notes.map((n) => <p key={n} className="text-xs text-accent2">{n}</p>)}
              <Button kind="primary" className="w-full" onClick={shareExport}>Save / Share video</Button>
            </div>
          )}
        </Card>
      </main>

      <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-ink/90 backdrop-blur-xl">
        <div className="mx-auto max-w-2xl p-3">
          <Button kind="primary" className="w-full" disabled={exporting !== null || busy} onClick={runExport} data-testid="export-button">
            {exporting !== null ? `Exporting… ${Math.round(exporting * 100)}%` : `Export ${quality} · ${fps} fps`}
          </Button>
        </div>
      </div>
    </div>
  );
}
