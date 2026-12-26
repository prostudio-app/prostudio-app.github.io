import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EditSettings, MediaItem, Project } from "../../core/storage/projects";
import type { ScenePlan } from "../../core/adapt/adapt";
import { averageSpeed } from "../../core/adapt/adapt";
import { templateById } from "../../core/templates/library";
import { EFFECTS } from "../../core/effects/catalog";
import { formatDuration } from "../../core/util/format";
import { timelineDurationMs } from "../../core/schema/timeline";
import { store } from "../store";
import { href, navigate } from "../router";
import { BlobImage, Button, Card, Chips, DurationPicker, TopBar } from "../components/ui";
import { ERA_LABELS } from "../../core/adapt/adapt";
import { assetBlobFor, generateEdit, musicStyle, songSamples, soundSources, textFor, usableMedia } from "../edit";
import { suggest } from "../../core/ai/assistant";
import { summarize, textIdeas } from "../../core/ai/text";
import { STYLES as TEXT_STYLES } from "../../core/render/text";
import { SoundtrackPlayer, mixSoundtrack } from "../../core/audio/mix";
import { STYLES, type MusicStyle } from "../../core/audio/generate";
import { exportTimeline, type ExportQuality, type ExportResult } from "../../core/export/exportTimeline";
import { Player } from "../components/Player";

const ROLE: Record<ScenePlan["role"], string> = { opener: "Opening", build: "Build-up", burst: "Fast cut", hero: "Hero moment", montage: "Montage", closer: "Closing" };
const MOTION: Record<string, string> = {
  none: "Still", pushIn: "Push in", pushInFast: "Fast push", pullOut: "Pull out", punchZoom: "Punch zoom", panLeft: "Pan left", panRight: "Pan right",
  tiltUp: "Tilt up", tiltDown: "Tilt down", drift: "Drift", shakeHit: "Shake hit", spinIn: "Spin in", swing3d: "3D swing", riseFade: "Rise & fade",
};
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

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
  const exportStart = useRef(0);
  const [exported, setExported] = useState<ExportResult | null>(null);
  const [exportUrl, setExportUrl] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const songInput = useRef<HTMLInputElement>(null);
  /** the newest edit settings, updated as soon as a change starts (two quick changes must not undo each other) */
  const editRef = useRef<EditSettings | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; abort.current?.abort(); soundtrack.current.close(); }; }, []);

  const run = useCallback(async (p: Project, m: MediaItem[], edit: EditSettings) => {
    setBusy(true); setError(null);
    try {
      const { project: next, result } = await generateEdit(p, m, edit);
      editRef.current = next.edit ?? null;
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
        editRef.current = p.edit;
        setPlan([]); // the storyboard describes generated edits; the editor shows hand edits
        setDuration(timelineDurationMs(p.timeline));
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
        const song = timeline.music ? timeline.assets[timeline.music.assetId] : undefined;
        const short = song && !song.id.startsWith("gen-") && song.durationMs < timelineDurationMs(timeline) - 500;
        setSound(buf ? (song ? `♪ ${song.name}${short ? " · shorter than the edit: the end is silent" : ""}` : "♪ Clip sound") : "No sound");
      } catch (e) { if (alive) setSound("Sound unavailable: " + (e as Error).message); }
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [timeline]);
  useEffect(() => () => { if (exportUrl) URL.revokeObjectURL(exportUrl); }, [exportUrl]);
  const playerAudio = useMemo(() => ({ play: (ms: number) => soundtrack.current.play(ms), stop: () => soundtrack.current.stop(), now: () => soundtrack.current.now() }), []);

  if (!project?.edit) return <div className="min-h-screen"><TopBar title="Loading…" back={href({ name: "project", id })} />{error && <p className="p-4 text-bad">{error}</p>}</div>;
  const edit = project.edit;
  const template = templateById(edit.templateId)!;
  // changes that ask for a different edit release the frozen scenes; text and replacements keep them
  const update = (patch: Partial<EditSettings>) => {
    const reshuffle = "seed" in patch || "templateId" in patch || "includeAll" in patch || "music" in patch || "durationMs" in patch || "keepOrder" in patch;
    // an era change keeps the same shots (only the look changes): no reshuffle
    const base = editRef.current ?? edit;
    const next: EditSettings = { ...base, ...(reshuffle ? { locked: undefined } : {}), ...patch, manual: false };
    editRef.current = next;
    return run(project, media, next);
  };
  const byId = new Map(media.map((m) => [m.id, m]));
  const assetBlob = assetBlobFor(media);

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
      const { detectDrops } = await import("../../core/audio/beats");
      const dropsMs = detectDrops(s.samples, s.sampleRate, r.beatsMs);
      if (!mounted.current) return; // the user left: don't touch the project behind their back
      // re-read: the project may have changed while the beats were being found
      const fresh = await store.getProject(id);
      if (!fresh?.edit) return;
      const m = await store.listMedia(id);
      setMedia(m);
      const base = editRef.current ?? fresh.edit;
      const next: EditSettings = { ...base, music: { kind: "upload", mediaId: item.id, bpm: r.bpm, beatsMs: r.beatsMs, dropsMs }, locked: undefined, manual: false };
      editRef.current = next;
      await run(fresh, m, next);
    } catch (e) {
      setError("Song not added: " + (e as Error).message);
    } finally {
      setSongBusy(null);
    }
  };

  const runExport = async () => {
    setExported(null); setExporting(0); setError(null);
    exportStart.current = performance.now();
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
          <Button onClick={() => navigate({ name: "editor", id })} disabled={!!songBusy} data-testid="open-editor">✎ Advanced editor (timeline, trims, effects)</Button>
          {edit.manual && (
            <p className="rounded-2xl border border-accent/40 bg-accent/10 p-3 text-xs text-[#c9c3ff]" data-testid="manual-note">
              You edited this by hand. The changes below (regenerate, template, media, music, text) rebuild the edit and replace your hand edits.
            </p>
          )}
        </div>

        <Card>
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => update({ seed: edit.seed + 1 })} disabled={busy || !!songBusy}>↻ Regenerate</Button>
            <Button onClick={() => navigate({ name: "templates", id })} disabled={!!songBusy}>Change template</Button>
          </div>
          <label className="mt-3 flex items-center justify-between gap-3 text-sm">
            <span>Use all my media <span className="block text-xs text-muted">Off: the editor keeps the best shots</span></span>
            <input type="checkbox" checked={edit.includeAll} disabled={!!songBusy} onChange={(e) => update({ includeAll: e.target.checked })} className="h-5 w-5 accent-accent" data-testid="include-all" />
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

        <Card data-testid="length-card">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="font-semibold">Total length</h2>
            <span className="text-xs text-muted" data-testid="edit-length">{(timelineDurationMs(project.timeline) / 1000).toFixed(1)} s</span>
          </div>
          <DurationPicker value={edit.durationMs} onChange={(ms) => update({ durationMs: ms })} />
          <label className="mt-3 flex items-center justify-between gap-3 text-sm">
            <span>Keep my order <span className="block text-xs text-muted">The middle of the video follows your media list</span></span>
            <input type="checkbox" checked={!!edit.keepOrder} disabled={!!songBusy} onChange={(e) => update({ keepOrder: e.target.checked })} className="h-5 w-5 accent-accent" data-testid="keep-order" />
          </label>
        </Card>

        <Card data-testid="era-card">
          <h2 className="mb-2 font-semibold">Era look</h2>
          <Chips label="Era look" testId="era-chips" value={edit.era ?? "template"} onChange={(v) => update({ era: v === "template" ? undefined : (v as EditSettings["era"]) })}
            options={[{ value: "template", label: "Template's own" }, ...Object.entries(ERA_LABELS).map(([k, l]) => ({ value: k, label: l }))]} />
          <p className="mt-2 text-xs text-muted">Vintage: film glow, grain and a gently wandering frame · Retro: camcorder tape · Modern: crisp, beat punch-ins · Futuristic: holographic light.</p>
        </Card>

        <AssistantCard project={project} media={media} busy={busy || !!songBusy}
          onIdea={(patch) => update(patch)}
          onApply={async (tl) => {
            const p = { ...project, timeline: tl, edit: { ...edit, manual: true } };
            setProject(p);
            await store.saveProject(p).catch((x) => setError((x as Error).message));
          }} />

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
                <button key={k} disabled={!!songBusy} onClick={() => update({ music: k === "auto" ? { kind: "auto" } : k === "none" ? { kind: "none" } : { kind: "generated", style: k as MusicStyle } })}
                  className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${on ? "grad border-transparent text-white" : "border-line bg-panel2"}`}>{label}</button>
              );
            })}
            <button onClick={() => songInput.current?.click()} disabled={!!songBusy} data-testid="upload-song"
              className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${edit.music?.kind === "upload" ? "grad border-transparent text-white" : "border-line bg-panel2"}`}>
              {edit.music?.kind === "upload" ? `♪ Your song · ${Math.round(edit.music.bpm)} bpm` : "＋ Your own song"}
            </button>
            <input ref={songInput} type="file" accept="audio/*" className="hidden" id="song-input" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) addSong(f); }} />
          </div>
          {edit.music?.kind === "upload" && (() => {
            const m = edit.music;
            return (
              <div className="mt-3 rounded-2xl border border-line bg-panel2 p-3 text-sm" data-testid="beat-adjust">
                <div className="flex items-baseline justify-between"><span>Beat timing</span><span className="text-xs text-muted">{(m.offsetMs ?? 0) > 0 ? "+" : ""}{m.offsetMs ?? 0} ms · {m.dropsMs?.length ?? 0} drops found</span></div>
                <input type="range" min={-300} max={300} step={20} defaultValue={m.offsetMs ?? 0} aria-label="Beat timing offset" data-testid="beat-offset"
                  onPointerUp={(e) => update({ music: { ...m, offsetMs: Number((e.target as HTMLInputElement).value) } })}
                  onKeyUp={(e) => update({ music: { ...m, offsetMs: Number((e.target as HTMLInputElement).value) } })} className="mt-2 w-full accent-accent" />
                <p className="mt-1 text-xs text-muted">If cuts land a little before or after the beat, slide to line them up.</p>
              </div>
            );
          })()}
          <p className="mt-2 text-xs text-muted">Built-in music is composed by the app, so it's free to use anywhere. With your own song, the cuts follow its beats and the biggest transitions land on its drops.</p>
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
                        {ROLE[s.role]}{edit.pins[s.instanceId] && <span className="rounded bg-accent/25 px-1 text-[10px] text-[#c9c3ff]">your pick</span>}{s.reused && <span className="rounded bg-line px-1 text-[10px] text-muted">reused</span>}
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
                            <button onClick={() => { setReplacing(null); update({ pins: { ...edit.pins, [s.instanceId]: x.id }, locked: Object.fromEntries(plan.filter((o) => o.instanceId !== s.instanceId).map((o) => [o.instanceId, o.mediaId])) }); }} data-testid="replace-option"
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
            {([["Quality", ["720p", "1080p", "2K", "4K"], quality, setQuality], ["Frame rate", [24, 30, 60], fps, setFps], ["Format", ["avc", "hevc"], codec, setCodec]] as const).map(([label, opts, val, set]) => (
              <div key={label} className="flex items-center gap-2">
                <span className="w-24 text-muted">{label}</span>
                <div className="grid flex-1 grid-cols-4 gap-1.5">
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
              <div className="mt-1 flex justify-between text-xs text-muted"><span data-testid="export-progress">Exporting… {Math.round(exporting * 100)}%{(() => {
                // time left, from the pace so far (shown once there is enough to judge)
                const spent = (performance.now() - exportStart.current) / 1000;
                if (exporting < 0.05 || spent < 3) return "";
                const left = Math.max(0, spent / exporting - spent);
                return ` · about ${left < 60 ? `${Math.ceil(left)} s` : `${Math.ceil(left / 60)} min`} left`;
              })()}</span><button onClick={() => abort.current?.abort()} className="text-bad">Cancel</button></div>
            </div>
          )}
          {exported && exportUrl && (
            <div className="mt-3 space-y-2" data-testid="export-result">
              <video src={exportUrl} controls playsInline className="max-h-[50vh] w-full rounded-2xl bg-black" data-testid="export-video" />
              <p className="text-xs text-muted" data-testid="export-stats">{exported.width}×{exported.height} · {exported.fps} fps · {exported.codec === "avc" ? "H.264" : "HEVC"} · {(exported.file.size / 1e6).toFixed(1)} MB · {exported.audio ? "with sound" : "silent"} · made in {exported.elapsed.toFixed(0)} s</p>
              {exported.timing && (
                <p className="text-xs text-muted" data-testid="export-timing">Where the time went: drawing {exported.timing.drawSec.toFixed(0)} s · reading clips {exported.timing.readSec.toFixed(0)} s · capturing {exported.timing.captureSec.toFixed(0)} s · encoding {exported.timing.encodeSec.toFixed(0)} s</p>
              )}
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

/**
 * AI assistant: suggestions that change the edit (applied like a hand edit, so they can be undone in
 * the advanced editor) and text ideas (titles, captions, chapters, promo lines, a typography pick)
 * built from what the analysis found. Everything stays editable.
 */
function AssistantCard({ project, media, busy, onApply, onIdea }: {
  project: Project; media: MediaItem[]; busy: boolean; onApply: (tl: Project["timeline"]) => void; onIdea: (patch: Partial<EditSettings>) => void;
}) {
  const edit = project.edit!;
  const template = templateById(edit.templateId)!;
  const [seed, setSeed] = useState(edit.seed);
  const byId = useMemo(() => new Map(media.map((m) => [m.id, m])), [media]);
  const tips = useMemo(() => suggest(project.timeline, (id) => byId.get(id)?.analysis), [project.timeline, byId]);
  const ideas = useMemo(() => textIdeas(summarize(usableMedia(media).map((m) => m.analysis)), template.categories[0], seed), [media, template, seed]);
  const lines = textFor(template, media, edit);
  return (
    <Card data-testid="assistant">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="font-semibold"><span className="grad-text">✦</span> AI assistant</h2>
        <button type="button" className="text-xs text-accent2" onClick={() => setSeed(seed + 1)} data-testid="new-ideas">New ideas ↻</button>
      </div>
      {tips.length > 0 && (
        <ul className="mb-3 space-y-2" data-testid="suggestions">
          {tips.map((s) => (
            <li key={s.id} className="flex items-center gap-3 rounded-2xl border border-line bg-panel2 p-3">
              <div className="min-w-0 flex-1"><div className="text-sm font-semibold">{s.title}</div><div className="text-xs text-muted">{s.why}</div></div>
              <Button className="min-h-9 shrink-0 px-3 text-xs" disabled={busy} onClick={() => onApply(s.apply(project.timeline))}>Apply</Button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">Title ideas</p>
      <div className="mt-1 flex flex-wrap gap-2" data-testid="title-ideas">
        {ideas.titles.map((t) => <button key={t} type="button" className="chip" disabled={busy} onClick={() => onIdea({ title: t })}>{t}</button>)}
      </div>
      <p className="mt-3 text-xs text-muted">Suggested type style: <b className="text-fg">{TEXT_STYLES[ideas.style]?.font ?? ideas.style}</b> ({ideas.style}) · Promo line: “{ideas.promo[0]}”</p>
      <label className="mt-3 block text-xs text-muted">Captions (one per line)
        <textarea key={`c${seed}${lines.captions.join()}`} defaultValue={lines.captions.join("\n")} rows={3} data-testid="captions-input"
          onBlur={(e) => { const v = e.target.value.split("\n").map((x) => x.trim()).filter(Boolean); if (v.join() !== lines.captions.join()) onIdea({ captions: v }); }}
          className="mt-1 w-full rounded-xl border border-line bg-panel2 px-3 py-2 text-sm text-fg outline-none focus:border-accent" />
      </label>
      <label className="mt-2 block text-xs text-muted">Story chapters (one per line)
        <textarea key={`s${seed}${lines.chapters.join()}`} defaultValue={lines.chapters.join("\n")} rows={3} data-testid="chapters-input"
          onBlur={(e) => { const v = e.target.value.split("\n").map((x) => x.trim()).filter(Boolean); if (v.join() !== lines.chapters.join()) onIdea({ chapters: v }); }}
          className="mt-1 w-full rounded-xl border border-line bg-panel2 px-3 py-2 text-sm text-fg outline-none focus:border-accent" />
      </label>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Button className="min-h-9 text-xs" disabled={busy} onClick={() => onIdea({ captions: ideas.captions })}>Use new captions</Button>
        <Button className="min-h-9 text-xs" disabled={busy} onClick={() => onIdea({ captions: ideas.promo })}>Use promo lines</Button>
      </div>
    </Card>
  );
}
