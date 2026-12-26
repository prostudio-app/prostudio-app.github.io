import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { MediaItem, Project } from "../../core/storage/projects";
import type { Clip, Timeline } from "../../core/schema/timeline";
import { timelineDurationMs } from "../../core/schema/timeline";
import { History, addAudio, addGenerator, addOverlay, addText, deleteClip, moveClip, moveClipStart, removeKeyframe, replaceMedia, setBox, setFades, setKeyframe, setLook, setMoodFilter, setMotion, setSpeed, setText, setTextStyle, setTransition, setVolume, splitClip, toggleEffect, trimClip } from "../../core/edit/ops";
import { FONTS, STYLES as TEXT_STYLES, resolveStyle } from "../../core/render/text";
import { poseAt } from "../../core/render/timeline-math";
import { MOODS, MOOD_LABELS } from "../../core/look/mood";
import { EFFECTS } from "../../core/effects/catalog";
import { MOTIONS } from "../../core/templates/motion";
import { LOOKS } from "../../core/render/looks";
import { SoundtrackPlayer, mixSoundtrack } from "../../core/audio/mix";
import { store } from "../store";
import { href, navigate } from "../router";
import { BlobImage, Button, Card, TopBar } from "../components/ui";
import { Player } from "../components/Player";
import { assetBlobFor, soundSources } from "../edit";

const TRANSITIONS = ["cut", ...Object.values(EFFECTS).filter((e) => e.kind === "transition" && e.name !== "cut").map((e) => e.name)];
const CLIP_FX = [/* enhance has its own control */ "parallax3d", "bgBlur", "depthFog", "subjectShadow", "glow", "lensFlare", "particles", "bokeh", "motionBlur", "directionalBlur", "rgbSplit", "filmGrain", "dust", "vintage", "vignette", "lightLeakOverlay", "letterbox", "parallax", "splitScreen", "freeze"];
const TEXT_ANIMS = Object.values(EFFECTS).filter((e) => e.kind === "text").map((e) => e.name);
const STYLES = Object.keys(TEXT_STYLES);
const GENERATORS = ["particles", "confetti", "bokeh", "lensFlare", "lightSweep", "dust"] as const;
const KF_PROPS = [["scale", "Zoom", 0.5, 3, 0.05], ["x", "Move X", -0.5, 0.5, 0.01], ["y", "Move Y", -0.5, 0.5, 0.01], ["rotation", "Rotate", -45, 45, 1], ["opacity", "Opacity", 0, 1, 0.05]] as const;
type Panel = "media" | "transitions" | "effects" | "text" | "audio" | "color";
const label = (name: string) => EFFECTS[name]?.label ?? name.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());


/** The advanced editor: multitrack timeline, drag to reorder, trim, split, effects, undo/redo. */
export function EditorScreen({ id }: { id: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, Blob | null>>({});
  const history = useRef<History | null>(null);
  const [tl, setTl] = useState<Timeline | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [playhead, setPlayhead] = useState(0);
  const [seekTo, setSeekTo] = useState<{ ms: number } | undefined>();
  const [pps, setPps] = useState(60); // pixels per second (zoom)
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>("media");
  const soundInput = useRef<HTMLInputElement>(null);
  const soundtrack = useRef(new SoundtrackPlayer());

  useEffect(() => {
    (async () => {
      const p = await store.getProject(id);
      if (!p) { navigate({ name: "home" }); return; }
      const m = await store.listMedia(id);
      setProject(p); setMedia(m);
      setThumbs(Object.fromEntries(await Promise.all(m.map(async (x) => [x.id, await store.getThumbnail(x.id)] as const))));
      history.current = new History(p.timeline);
      setTl(p.timeline);
    })().catch((e) => setError((e as Error).message));
  }, [id]);

  useEffect(() => {
    if (!tl) return;
    let alive = true;
    const t = setTimeout(() => { mixSoundtrack(tl, soundSources).then((b) => { if (alive) soundtrack.current.buffer = b; }).catch(() => undefined); }, 300);
    return () => { alive = false; clearTimeout(t); };
  }, [tl]);

  const audio = useMemo(() => ({ play: (ms: number) => soundtrack.current.play(ms), stop: () => soundtrack.current.stop(), now: () => soundtrack.current.now() }), []);
  const assetBlob = useMemo(() => assetBlobFor(media), [media]);
  useEffect(() => () => soundtrack.current.close(), []);

  if (!project || !tl || !history.current) return <div className="min-h-screen"><TopBar title="Editor" back={href({ name: "edit", id })} />{error && <p className="p-4 text-bad">{error}</p>}</div>;
  const h = history.current;

  const commit = async (next: Timeline) => {
    if (next === tl) return;
    h.push(next);
    setTl(next);
    const p = { ...project, timeline: next, edit: project.edit ? { ...project.edit, manual: true } : project.edit };
    setProject(p);
    await store.saveProject(p).catch((e) => setError((e as Error).message));
  };
  const step = async (dir: "undo" | "redo") => {
    if (!(dir === "undo" ? h.undo() : h.redo())) return;
    setTl(h.current);
    const p = { ...project, timeline: h.current };
    setProject(p);
    await store.saveProject(p);
  };

  const main = tl.tracks.find((t) => t.kind === "video")!;
  const textTrack = tl.tracks.find((t) => t.kind === "text");
  const duration = timelineDurationMs(tl);
  const frame = 1000 / tl.output.fps;
  const selClip: Clip | undefined = tl.tracks.flatMap((t) => t.clips).find((c) => c.id === sel);
  const isText = !!selClip?.text;
  const selTrack = tl.tracks.find((t) => t.clips.some((c) => c.id === sel));
  const isMain = selTrack === main;
  const isLayer = !!selClip && !isText && !isMain;
  const assetOf = (m: MediaItem) => ({ id: m.id, kind: m.kind, name: m.name, width: m.width, height: m.height, durationMs: m.durationMs, hasAudio: m.hasAudio });
  const at = Math.max(0, Math.min(playhead, duration - 1000));
  const addSound = async (f: File) => {
    try {
      const { probeFile } = await import("../../core/media/probe");
      const probed = await probeFile(f);
      if (probed.kind !== "audio" && !probed.hasAudio) throw new Error("this file has no sound");
      const item = await store.addMedia(id, f, { ...probed, kind: "audio" });
      setMedia(await store.listMedia(id));
      await commit(addAudio(tl, assetOf(item), at));
    } catch (x) { setError("Couldn't add the sound: " + (x as Error).message); }
  };
  const seek = (ms: number) => { const v = Math.max(0, Math.min(duration, ms)); setPlayhead(v); setSeekTo({ ms: v }); };

  return (
    <div className="min-h-screen pb-10">
      <TopBar title="Advanced editor" back={href({ name: "edit", id })}
        right={<span className="pr-1 font-mono text-xs text-muted" data-testid="editor-playhead">{(playhead / 1000).toFixed(2)}s</span>} />
      <main className="mx-auto max-w-2xl space-y-3 px-3 pt-3">
        {error && <p className="rounded-2xl border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</p>}
        <Player timeline={tl} assets={assetBlob} audio={audio} onTime={setPlayhead} seekTo={seekTo} />

        <div className="flex flex-wrap items-center gap-1.5" data-testid="toolbar">
          <ToolButton onClick={() => step("undo")} disabled={!h.canUndo} label="↶ Undo" />
          <ToolButton onClick={() => step("redo")} disabled={!h.canRedo} label="↷ Redo" />
          <ToolButton onClick={() => { const c = main.clips.find((x) => playhead >= x.startMs && playhead < x.startMs + x.durationMs); if (c) commit(splitClip(tl, c.id, playhead)); }} label="✂ Split" />
          <ToolButton onClick={() => { if (sel) { commit(deleteClip(tl, sel)); setSel(null); } }} disabled={!sel} label="🗑 Delete" />
          <ToolButton onClick={() => seek(Math.round((playhead - frame) / frame) * frame)} label="◀ 1f" />
          <ToolButton onClick={() => seek(Math.round((playhead + frame) / frame) * frame)} label="1f ▶" />
          <ToolButton onClick={() => setPps((v) => Math.max(15, v / 1.5))} label="−" />
          <ToolButton onClick={() => setPps((v) => Math.min(300, v * 1.5))} label="＋" />
        </div>

        <div className="glass rounded-2xl p-2" data-testid="panels">
          <div className="flex gap-1 overflow-x-auto [scrollbar-width:none]" role="tablist">
            {([["media", "▦ Media"], ["transitions", "⇄ Transitions"], ["effects", "✦ Effects"], ["text", "T Text"], ["audio", "♪ Audio"], ["color", "◐ Colour"]] as [Panel, string][]).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={panel === k} onClick={() => setPanel(k)} className="chip" aria-pressed={panel === k} data-testid={`panel-${k}`}>{l}</button>
            ))}
          </div>
          <div className="mt-2 text-xs">
            {panel === "media" && (
              <div>
                <p className="mb-1 text-muted">Tap to add as a picture-in-picture layer at the playhead</p>
                <ul className="grid grid-cols-6 gap-1" data-testid="layer-media">
                  {media.filter((m) => m.kind !== "audio").map((m) => (
                    <li key={m.id}><button onClick={() => commit(addOverlay(tl, assetOf(m), at, Math.min(3000, duration - at)))} className="block w-full overflow-hidden rounded border border-line" aria-label={`Add ${m.name} as a layer`}>
                      <BlobImage blob={thumbs[m.id] ?? null} className="aspect-square w-full object-cover" /></button></li>
                  ))}
                </ul>
              </div>
            )}
            {panel === "transitions" && (
              <div className="flex flex-wrap gap-1.5" data-testid="transitions-panel">
                {sel && isMain && main.clips[0]?.id !== sel ? TRANSITIONS.map((t) => (
                  <button key={t} className="chip" aria-pressed={(tl.transitions.find((x) => x.toClipId === sel)?.type ?? "cut") === t} onClick={() => commit(setTransition(tl, sel, t === "cut" ? null : t))}>{label(t)}</button>
                )) : <p className="text-muted">Select a video clip (not the first) to choose how it comes in.</p>}
              </div>
            )}
            {panel === "effects" && (
              <div>
                <p className="mb-1 text-muted">Effect layers over the whole picture, from the playhead for 3 s</p>
                <div className="flex flex-wrap gap-1.5" data-testid="fx-layers">
                  {GENERATORS.map((g) => <button key={g} className="chip" onClick={() => commit(addGenerator(tl, g, at, Math.min(3000, duration - at)))}>＋ {label(g === "confetti" ? "particles" : g === "lightSweep" ? "lensFlare" : g)}{g === "confetti" ? " (confetti)" : g === "lightSweep" ? " (sweep)" : ""}</button>)}
                </div>
                {sel && isMain && <p className="mt-2 text-muted">Clip effects for the selected clip are in the inspector below.</p>}
              </div>
            )}
            {panel === "text" && (
              <div className="flex flex-wrap gap-1.5" data-testid="text-presets">
                {([["Title", "headline", "cinematicTitle", "title"], ["Caption", "caption", "wordPop", "caption"], ["Lower third", "caption", "blockReveal", "lowerThird"], ["Callout", "sticker", "letterPop", "callout"], ["Neon", "neonCity", "neonFlicker", "title"], ["Social title", "impact", "stomp", "social"], ["Subtitle", "glowSoft", "wordFade", "subtitle"], ["Handwritten", "handwritten", "handwritten", "title"]] as const).map(([name, style, anim, layout]) => (
                  <button key={name} className="chip" onClick={() => { const next = addText(tl, at, 2500, { content: name === "Lower third" ? "Your name" : "Your text", style, animation: anim, layout, ...(layout === "lowerThird" ? { sub: "Subtitle" } : {}) }); commit(next); setSel(next.tracks.find((t) => t.kind === "text")!.clips.at(-1)!.id); }}>＋ {name}</button>
                ))}
              </div>
            )}
            {panel === "audio" && (
              <div className="space-y-2" data-testid="audio-panel">
                <Button className="min-h-9 w-full text-xs" onClick={() => soundInput.current?.click()}>＋ Add a sound or voice-over at the playhead</Button>
                <input ref={soundInput} type="file" accept="audio/*,video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) addSound(f); }} />
                <p className="text-muted">Select a sound clip (or a video clip) to set its volume and fades.</p>
              </div>
            )}
            {panel === "color" && (
              <div className="flex flex-wrap gap-1.5" data-testid="color-panel">
                {Object.keys(LOOKS).map((l) => <button key={l} className="chip" aria-pressed={sel ? String(selClip?.effects.find((e) => e.type === "grade")?.params.look) === l : false} onClick={() => commit(setLook(tl, sel && isMain ? sel : null, l))}>{label(l)}</button>)}
                <p className="w-full text-muted">With a clip selected the look applies to it; otherwise to every clip.</p>
              </div>
            )}
          </div>
        </div>

        <TimelineView tl={tl} pps={pps} playhead={playhead} sel={sel} thumbs={thumbs}
          onSelect={setSel} onSeek={seek}
          onMove={(cid, index) => commit(moveClip(tl, cid, index))}
          onSlide={(cid, start) => commit(moveClipStart(tl, cid, start))}
          onTrim={(cid, d) => commit(trimClip(tl, cid, d))} />

        {selClip && (selClip.assetId && (tl.assets[selClip.assetId]?.kind !== "image")) && (
          <Card data-testid="sound-inspector">
            <Row label="Volume"><input type="range" min={0} max={2} step={0.05} defaultValue={selClip.volume ?? (isMain ? 0 : 1)} key={`v${selClip.id}`} className="w-full accent-accent" data-testid="volume"
              onPointerUp={(e) => commit(setVolume(tl, selClip.id, Number((e.target as HTMLInputElement).value)))} onKeyUp={(e) => commit(setVolume(tl, selClip.id, Number((e.target as HTMLInputElement).value)))} />
              <span className="ml-2 w-10 text-right text-xs text-muted">{Math.round((selClip.volume ?? (isMain ? 0 : 1)) * 100)}%</span></Row>
            <Row label="Fade in / out">
              <select className="sel" value={selClip.fadeInMs ?? 0} onChange={(e) => commit(setFades(tl, selClip.id, Number(e.target.value), selClip.fadeOutMs ?? 0))} data-testid="fade-in">{[0, 250, 500, 1000, 2000].map((v) => <option key={v} value={v}>{v / 1000}s</option>)}</select>
              <select className="sel ml-2" value={selClip.fadeOutMs ?? 0} onChange={(e) => commit(setFades(tl, selClip.id, selClip.fadeInMs ?? 0, Number(e.target.value)))} data-testid="fade-out">{[0, 250, 500, 1000, 2000].map((v) => <option key={v} value={v}>{v / 1000}s</option>)}</select>
            </Row>
            {isMain && <p className="mt-1 text-xs text-muted">Raise a clip's volume to hear its own sound over the music.</p>}
          </Card>
        )}

        {selClip && !isText && (selClip.assetId || selClip.generator) && (
          <KeyframeCard clip={selClip} playhead={playhead} onAdd={(prop, v) => commit(setKeyframe(tl, selClip.id, prop, (playhead - selClip.startMs) / selClip.durationMs, v))}
            onRemove={(prop, t) => commit(removeKeyframe(tl, selClip.id, prop, t))} />
        )}

        {isLayer && selClip?.assetId && (
          <Card data-testid="layer-inspector">
            <p className="mb-1 text-sm font-semibold">Layer position and size</p>
            {(["x", "y", "w", "h"] as const).map((k) => {
              const b = selClip.box ?? { x: 0, y: 0, w: 1, h: 1 };
              return <Row key={k} label={{ x: "Left", y: "Top", w: "Width", h: "Height" }[k]}><input type="range" min={0} max={1} step={0.01} defaultValue={b[k]} key={`${selClip.id}${k}`} className="w-full accent-accent"
                onPointerUp={(e) => commit(setBox(tl, selClip.id, { ...b, [k]: Number((e.target as HTMLInputElement).value) }))} /></Row>;
            })}
            <div className="mt-2 flex gap-1.5">
              <button className="chip" onClick={() => commit(setBox(tl, selClip.id, { x: 0, y: 0, w: 1, h: 1 }))}>Full frame</button>
              <button className="chip" onClick={() => commit(setBox(tl, selClip.id, { x: 0.55, y: 0.06, w: 0.4, h: 0.3 }))}>Corner</button>
              <button className="chip" onClick={() => commit(setBox(tl, selClip.id, { x: 0, y: 0, w: 0.5, h: 1 }))}>Split left</button>
            </div>
          </Card>
        )}

        {selClip && !isText && isMain && (
          <Card data-testid="inspector">
            <div className="mb-2 flex items-center gap-2">
              <BlobImage blob={thumbs[selClip.assetId ?? ""] ?? null} className="h-10 w-8 rounded object-cover" />
              <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{tl.assets[selClip.assetId ?? ""]?.name}</div>
                <div className="text-xs text-muted">{(selClip.startMs / 1000).toFixed(2)}s · {(selClip.durationMs / 1000).toFixed(2)}s long</div></div>
            </div>
            <Row label="Camera move">
              <select className="sel" value={motionName(selClip)} onChange={(e) => commit(setMotion(tl, selClip.id, e.target.value))} data-testid="motion-select">
                {Object.keys(MOTIONS).map((m) => <option key={m} value={m}>{label(m)}</option>)}
              </select>
            </Row>
            {main.clips[0]?.id !== selClip.id && (
              <Row label="Transition in">
                <select className="sel" value={tl.transitions.find((x) => x.toClipId === selClip.id)?.type ?? "cut"} onChange={(e) => commit(setTransition(tl, selClip.id, e.target.value === "cut" ? null : e.target.value))} data-testid="transition-select">
                  {TRANSITIONS.map((t) => <option key={t} value={t}>{label(t)}</option>)}
                </select>
              </Row>
            )}
            <Row label="Look">
              <select className="sel" value={String(selClip.effects.find((e) => e.type === "grade")?.params.look ?? "natural")} onChange={(e) => commit(setLook(tl, selClip.id, e.target.value))} data-testid="look-select">
                {Object.keys(LOOKS).map((l) => <option key={l} value={l}>{label(l)}</option>)}
              </select>
              <button className="ml-2 text-xs text-accent2" onClick={() => commit(setLook(tl, null, String(selClip.effects.find((e) => e.type === "grade")?.params.look ?? "natural")))}>Apply to all</button>
            </Row>
            <Row label="Mood filter">
              {(() => {
                const en = selClip.effects.find((x) => x.type === "enhance");
                return (<>
                  <select className="sel" data-testid="mood-select" value={en ? String(en.params.mood) : "off"}
                    onChange={(e) => commit(setMoodFilter(tl, selClip.id, e.target.value === "off" ? null : { mood: e.target.value }))}>
                    <option value="off">Off (as shot)</option>
                    {MOODS.map((m) => <option key={m} value={m}>{MOOD_LABELS[m]}</option>)}
                  </select>
                  {en && <input type="range" min={0} max={1} step={0.05} defaultValue={Number(en.params.moodAmt ?? 0.7)} key={`m${selClip.id}`} aria-label="Mood filter strength" className="ml-2 w-24 accent-accent"
                    onPointerUp={(e) => commit(setMoodFilter(tl, selClip.id, { moodAmt: Number((e.target as HTMLInputElement).value) }))} />}
                </>);
              })()}
            </Row>
            {tl.assets[selClip.assetId ?? ""]?.kind === "video" && (
              <Row label="Speed">
                <div className="flex gap-1">{[0.25, 0.5, 1, 1.5, 2].map((v) => (
                  <button key={v} onClick={() => commit(setSpeed(tl, selClip.id, v))} data-testid={`speed-${v}`}
                    className={`rounded-lg border px-2 py-1 text-xs font-semibold ${selClip.source.speed === v ? "border-accent bg-accent/15" : "border-line bg-panel2"}`}>{v}×</button>
                ))}</div>
              </Row>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5" data-testid="effect-toggles">
              {CLIP_FX.map((fx) => {
                const on = selClip.effects.some((e) => e.type === fx);
                return <button key={fx} onClick={() => commit(toggleEffect(tl, selClip.id, fx, !on))}
                  className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${on ? "grad border-transparent text-white" : "border-line bg-panel2"}`}>{label(fx)}</button>;
              })}
            </div>
            <p className="mb-1 mt-3 text-xs text-muted">Replace media (keeps timing, motion and effects)</p>
            <ul className="grid grid-cols-6 gap-1">
              {media.filter((m) => m.kind !== "audio").map((m) => (
                <li key={m.id}><button onClick={() => commit(replaceMedia(tl, selClip.id, { id: m.id, kind: m.kind, name: m.name, width: m.width, height: m.height, durationMs: m.durationMs, hasAudio: m.hasAudio }, m.analysis ? { x: m.analysis.focal.x, y: m.analysis.focal.y } : undefined))}
                  className={`block w-full overflow-hidden rounded border ${m.id === selClip.assetId ? "border-accent" : "border-transparent"}`}>
                  <BlobImage blob={thumbs[m.id] ?? null} className="aspect-square w-full object-cover" />
                </button></li>
              ))}
            </ul>
          </Card>
        )}

        {selClip && isText && (
          <Card data-testid="text-inspector">
            <Row label="Text"><input className="sel w-full" defaultValue={selClip.text!.content} key={selClip.id} onBlur={(e) => { if (e.target.value !== selClip.text!.content) commit(setText(tl, selClip.id, { content: e.target.value })); }} data-testid="text-content" /></Row>
            <Row label="Animation">
              <select className="sel" value={selClip.text!.animation ?? "textRiseBlur"} onChange={(e) => commit(setText(tl, selClip.id, { animation: e.target.value }))}>
                {TEXT_ANIMS.map((a) => <option key={a} value={a}>{label(a)}</option>)}
              </select>
            </Row>
            <Row label="Style">
              <div className="flex flex-wrap gap-1">{STYLES.map((s) => (
                <button key={s} onClick={() => commit(setText(tl, selClip.id, { style: s, styleDef: undefined }))} className={`rounded-lg border px-2 py-1 text-xs font-semibold ${selClip.text!.style === s ? "border-accent bg-accent/15" : "border-line bg-panel2"}`}>{s}</button>
              ))}</div>
            </Row>
            <TextStyleControls clip={selClip} onStyle={(p) => commit(setTextStyle(tl, selClip.id, p))}
              onLayout={(layout) => commit(setText(tl, selClip.id, { layout }))} onDuration={(ms) => commit(trimClip(tl, selClip.id, ms))} />
          </Card>
        )}
        {!sel && <p className="text-center text-xs text-muted">Tap a clip to edit it. Drag a clip to move it, drag its right edge to trim. Tap the ruler to move the playhead.{textTrack ? "" : ""}</p>}
        <Button className="w-full" onClick={() => navigate({ name: "edit", id })}>Done</Button>
      </main>
      <style>{`.sel{background:var(--color-panel2);border:1px solid var(--color-line);border-radius:10px;padding:6px 8px;font-size:13px;color:var(--color-fg)}`}</style>
    </div>
  );
}

function motionName(c: Clip): string {
  const k = JSON.stringify(c.keyframes);
  return Object.entries(MOTIONS).find(([, v]) => JSON.stringify(v) === k)?.[0] ?? "none";
}

function ToolButton({ onClick, disabled, label: text }: { onClick: () => void; disabled?: boolean; label: string }) {
  return <button onClick={onClick} disabled={disabled} className="rounded-xl border border-line bg-panel2 px-2.5 py-1.5 text-xs font-semibold disabled:opacity-40">{text}</button>;
}

function Row({ label: text, children }: { label: string; children: React.ReactNode }) {
  return <div className="mt-2 flex items-center gap-2 text-sm"><span className="w-28 shrink-0 text-muted">{text}</span><div className="flex min-w-0 flex-1 items-center">{children}</div></div>;
}

/** Multitrack timeline: ruler, video track (drag to reorder, edge to trim), text track, music track. */
function TimelineView({ tl, pps, playhead, sel, thumbs, onSelect, onSeek, onMove, onSlide, onTrim }: {
  tl: Timeline; pps: number; playhead: number; sel: string | null; thumbs: Record<string, Blob | null>;
  onSelect: (id: string) => void; onSeek: (ms: number) => void; onMove: (id: string, index: number) => void; onSlide: (id: string, startMs: number) => void; onTrim: (id: string, durationMs: number) => void;
}) {
  const main = tl.tracks.find((t) => t.kind === "video")!;
  const duration = timelineDurationMs(tl);
  const px = (ms: number) => (ms / 1000) * pps;
  const [drag, setDragState] = useState<{ id: string; mode: "move" | "trim"; x0: number; dx: number } | null>(null);
  // the drag is also kept in a ref, updated at once: pointer events can arrive faster than re-renders
  const dragRef = useRef<typeof drag>(null);
  const setDrag = (d: typeof drag) => { dragRef.current = d; setDragState(d); };
  const scroller = useRef<HTMLDivElement>(null);

  const down = (e: RPointerEvent, id: string, mode: "move" | "trim") => {
    e.stopPropagation();
    try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch { /* some browsers refuse capture: dragging still works */ }
    setDrag({ id, mode, x0: e.clientX, dx: 0 });
    onSelect(id);
  };
  const moveP = (e: RPointerEvent) => { const d = dragRef.current; if (d) setDrag({ ...d, dx: e.clientX - d.x0 }); };
  const up = () => {
    const drag = dragRef.current;
    if (!drag) return;
    const c = tl.tracks.flatMap((t) => t.clips).find((x) => x.id === drag.id);
    if (c && Math.abs(drag.dx) > 4) {
      const dms = (drag.dx / pps) * 1000;
      if (drag.mode === "trim") onTrim(c.id, c.durationMs + dms);
      else if (!main.clips.includes(c)) onSlide(c.id, c.startMs + dms);
      else if (main.clips.includes(c)) {
        const centre = c.startMs + c.durationMs / 2 + dms;
        const others = main.clips.filter((x) => x.id !== c.id);
        const index = others.filter((x) => x.startMs + x.durationMs / 2 < centre).length;
        onMove(c.id, index);
      }
    }
    setDrag(null);
  };
  const ticks = Array.from({ length: Math.ceil(duration / 1000) + 1 }, (_, i) => i);
  const width = px(duration) + 40;

  return (
    <div ref={scroller} className="overflow-x-auto rounded-2xl border border-line bg-panel" data-testid="timeline" onPointerMove={moveP} onPointerUp={up} onPointerCancel={() => setDrag(null)}>
      <div className="relative select-none" style={{ width, touchAction: drag ? "none" : "pan-x" }}>
        <div className="relative h-6 cursor-pointer border-b border-line" data-testid="ruler"
          onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); onSeek(((e.clientX - r.left) / pps) * 1000); }}>
          {ticks.map((s) => <span key={s} className="absolute top-0 h-full border-l border-line pl-0.5 text-[9px] text-muted" style={{ left: px(s * 1000) }}>{s}s</span>)}
        </div>
        <TrackRow name="Video">
          {main.clips.map((c, i) => {
            const d = drag?.id === c.id ? drag : null;
            const left = px(c.startMs) + (d?.mode === "move" ? d.dx : 0);
            const w = Math.max(14, px(c.durationMs) + (d?.mode === "trim" ? d.dx : 0));
            const x = tl.transitions.find((t) => t.toClipId === c.id);
            return (
              <div key={c.id} data-testid="tl-clip" data-clip={c.id} onPointerDown={(e) => down(e, c.id, "move")}
                className={`absolute top-1 h-12 overflow-hidden rounded-lg border-2 ${sel === c.id ? "border-accent" : "border-black/40"} ${d ? "opacity-80 shadow-xl" : ""}`}
                style={{ left, width: w, zIndex: d ? 50 : i + 1, background: "#222", touchAction: "none" }}>
                <BlobImage blob={thumbs[c.assetId ?? ""] ?? null} className="pointer-events-none h-full w-full object-cover opacity-90" />
                {x && <span className="pointer-events-none absolute left-0 top-0 h-full bg-accent2/40" style={{ width: px(x.durationMs) }} title={x.type} />}
                <span onPointerDown={(e) => down(e, c.id, "trim")} data-testid="trim-handle" className="absolute right-0 top-0 h-full w-3 cursor-ew-resize bg-white/70" style={{ touchAction: "none" }} />
              </div>
            );
          })}
        </TrackRow>
        {tl.tracks.filter((t) => t !== main && t.kind !== "audio").map((t) => (
          <TrackRow key={t.id} name={t.kind === "text" ? "Text" : t.id === "fx" ? "Effects" : "Layer"}>
            {t.clips.map((c) => {
              const d = drag?.id === c.id ? drag : null;
              return (
                <div key={c.id} data-testid={t.kind === "text" ? "tl-text" : "tl-layer"} onPointerDown={(e) => down(e, c.id, "move")}
                  className={`absolute top-1 h-7 truncate rounded-md border px-1.5 text-[11px] leading-6 ${sel === c.id ? "border-gold bg-accent/40" : t.kind === "text" ? "border-line bg-panel2" : "border-accent2/40 bg-accent2/20"}`}
                  style={{ left: px(c.startMs) + (d?.mode === "move" ? d.dx : 0), width: Math.max(20, px(c.durationMs) + (d?.mode === "trim" ? d.dx : 0)), touchAction: "none" }}>
                  {c.text ? `T ${c.text.content}` : c.generator ? `✦ ${c.generator.type}` : `▣ ${tl.assets[c.assetId ?? ""]?.name ?? ""}`}
                  <span onPointerDown={(e) => down(e, c.id, "trim")} className="absolute right-0 top-0 h-full w-2.5 cursor-ew-resize bg-white/50" style={{ touchAction: "none" }} />
                </div>
              );
            })}
          </TrackRow>
        ))}
        {tl.tracks.filter((t) => t.kind === "audio").map((t) => (
          <TrackRow key={t.id} name="Sound">
            {t.clips.map((c) => (
              <div key={c.id} data-testid="tl-audio" onPointerDown={(e) => down(e, c.id, "move")}
                className={`absolute top-1 h-7 truncate rounded-md border px-1.5 text-[11px] leading-6 text-accent2 ${sel === c.id ? "border-gold bg-accent2/40" : "border-accent2/40 bg-accent2/15"}`}
                style={{ left: px(c.startMs) + (drag?.id === c.id && drag.mode === "move" ? drag.dx : 0), width: Math.max(20, px(c.durationMs)), touchAction: "none" }}>♪ {tl.assets[c.assetId ?? ""]?.name}</div>
            ))}
          </TrackRow>
        ))}
        {tl.music && (
          <TrackRow name="Music">
            <div className="absolute top-1 h-7 truncate rounded-md bg-accent2/25 px-1.5 text-[11px] leading-7 text-accent2" style={{ left: 0, width: px(duration) }}>♪ {tl.assets[tl.music.assetId]?.name}</div>
          </TrackRow>
        )}
        <div className="pointer-events-none absolute bottom-0 top-0 w-0.5 bg-[#ffd166]" style={{ left: px(playhead) }} data-testid="tl-playhead" />
      </div>
    </div>
  );
}

function TrackRow({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="relative border-b border-line" style={{ height: name === "Video" ? 56 : 36 }}>
      <span className="pointer-events-none absolute left-1 top-0 z-[60] text-[9px] font-semibold uppercase tracking-wider text-white/60">{name}</span>
      {children}
    </div>
  );
}

/** Keyframes for the selected clip: pick a property, set its value at the playhead; remove existing ones. */
function KeyframeCard({ clip, playhead, onAdd, onRemove }: { clip: Clip; playhead: number; onAdd: (prop: keyof Clip["keyframes"], v: number) => void; onRemove: (prop: keyof Clip["keyframes"], t: number) => void }) {
  const [prop, setProp] = useState<(typeof KF_PROPS)[number][0]>("scale");
  const spec = KF_PROPS.find((p) => p[0] === prop)!;
  const local = Math.max(0, Math.min(1, (playhead - clip.startMs) / clip.durationMs));
  const now = poseAt(clip.keyframes, local)[prop === "rotation" ? "rotation" : prop];
  const [val, setVal] = useState(now);
  useEffect(() => setVal(now), [now, prop]);
  const inside = playhead >= clip.startMs && playhead <= clip.startMs + clip.durationMs;
  return (
    <Card data-testid="keyframes">
      <p className="mb-1 text-sm font-semibold">Keyframes</p>
      <Row label="Property"><select className="sel" value={prop} onChange={(e) => setProp(e.target.value as typeof prop)} data-testid="kf-prop">{KF_PROPS.map((p) => <option key={p[0]} value={p[0]}>{p[1]}</option>)}</select></Row>
      <Row label={`Value ${typeof val === "number" ? val.toFixed(2) : ""}`}><input type="range" min={spec[2]} max={spec[3]} step={spec[4]} value={val} onChange={(e) => setVal(Number(e.target.value))} className="w-full accent-accent" data-testid="kf-value" /></Row>
      <Button className="mt-2 min-h-9 w-full text-xs" disabled={!inside} onClick={() => onAdd(prop, val)} data-testid="kf-add">◆ Set keyframe at {(playhead / 1000).toFixed(2)}s</Button>
      {!inside && <p className="mt-1 text-xs text-muted">Move the playhead inside this clip to add a keyframe.</p>}
      <ul className="mt-2 flex flex-wrap gap-1.5" data-testid="kf-list">
        {(clip.keyframes[prop] ?? []).map((k) => (
          <li key={k.t}><button className="chip" onClick={() => onRemove(prop, k.t)} title="Remove">◆ {(clip.startMs / 1000 + (k.t * clip.durationMs) / 1000).toFixed(2)}s = {k.v.toFixed(2)} ✕</button></li>
        ))}
      </ul>
    </Card>
  );
}

/** Text customisation: font, size, colour, gradient, position, alignment, layout, duration, background, shadow, outline, effect. */
function TextStyleControls({ clip, onStyle, onLayout, onDuration }: {
  clip: Clip; onStyle: (p: NonNullable<NonNullable<Clip["text"]>["styleDef"]>) => void; onLayout: (l: NonNullable<NonNullable<Clip["text"]>["layout"]>) => void; onDuration: (ms: number) => void;
}) {
  const st = resolveStyle(clip.text!);
  return (
    <div className="mt-2 border-t border-line pt-2" data-testid="text-style">
      <Row label="Font"><select className="sel" value={st.font} onChange={(e) => onStyle({ font: e.target.value })} data-testid="text-font">{Object.keys(FONTS).map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}</select></Row>
      <Row label="Size"><input type="range" min={0.03} max={0.2} step={0.005} defaultValue={st.size} key={`s${clip.id}`} className="w-full accent-accent" onPointerUp={(e) => onStyle({ size: Number((e.target as HTMLInputElement).value) })} data-testid="text-size" /></Row>
      <Row label="Colour"><input type="color" value={st.color} onChange={(e) => onStyle({ color: e.target.value, gradient: undefined })} data-testid="text-color" />
        <span className="ml-3 text-xs text-muted">Gradient</span><input type="color" className="ml-1" value={st.gradient?.[0] ?? "#c9b8ff"} onChange={(e) => onStyle({ gradient: [e.target.value, st.gradient?.[1] ?? "#f0c04a"], effect: "gradient" })} />
        <input type="color" className="ml-1" value={st.gradient?.[1] ?? "#f0c04a"} onChange={(e) => onStyle({ gradient: [st.gradient?.[0] ?? "#c9b8ff", e.target.value], effect: "gradient" })} /></Row>
      <Row label="Position"><input type="range" min={0.05} max={0.95} step={0.01} defaultValue={st.x ?? 0.5} key={`x${clip.id}`} aria-label="Horizontal position" className="w-1/2 accent-accent" onPointerUp={(e) => onStyle({ x: Number((e.target as HTMLInputElement).value) })} data-testid="text-x" />
        <input type="range" min={0.05} max={0.95} step={0.01} defaultValue={st.y ?? 0.5} key={`y${clip.id}`} aria-label="Vertical position" className="ml-2 w-1/2 accent-accent" onPointerUp={(e) => onStyle({ y: Number((e.target as HTMLInputElement).value) })} data-testid="text-y" /></Row>
      <Row label="Align"><div className="flex gap-1">{(["left", "center", "right"] as const).map((a) => <button key={a} className="chip" aria-pressed={(st.align ?? "center") === a} onClick={() => onStyle({ align: a })}>{a}</button>)}</div></Row>
      <Row label="Layout"><select className="sel" value={clip.text!.layout ?? "title"} onChange={(e) => onLayout(e.target.value as NonNullable<NonNullable<Clip["text"]>["layout"]>)} data-testid="text-layout">{["title", "subtitle", "lowerThird", "callout", "social", "caption"].map((l) => <option key={l} value={l}>{label(l)}</option>)}</select></Row>
      <Row label="Duration"><select className="sel" value={[1000, 1500, 2000, 3000, 4000, 6000].includes(clip.durationMs) ? clip.durationMs : ""} onChange={(e) => onDuration(Number(e.target.value))} data-testid="text-duration">
        <option value="" disabled>{(clip.durationMs / 1000).toFixed(1)}s</option>{[1000, 1500, 2000, 3000, 4000, 6000].map((v) => <option key={v} value={v}>{v / 1000}s</option>)}</select></Row>
      <Row label="Background"><input type="checkbox" checked={!!st.background} onChange={(e) => onStyle({ background: e.target.checked ? "rgba(0,0,0,0.55)" : null })} className="h-4 w-4 accent-accent" data-testid="text-bg" />
        {st.background && <input type="color" className="ml-2" value={st.background.startsWith("#") ? st.background : "#000000"} onChange={(e) => onStyle({ background: e.target.value })} />}</Row>
      <Row label="Shadow"><input type="checkbox" checked={!!st.shadow} onChange={(e) => onStyle({ shadow: e.target.checked })} className="h-4 w-4 accent-accent" data-testid="text-shadow" /></Row>
      <Row label="Outline"><input type="checkbox" checked={!!st.outline} onChange={(e) => onStyle({ outline: e.target.checked ? "#000000" : null })} className="h-4 w-4 accent-accent" data-testid="text-outline" />
        {st.outline && <input type="color" className="ml-2" value={st.outline} onChange={(e) => onStyle({ outline: e.target.value })} />}</Row>
      <Row label="Effect"><div className="flex flex-wrap gap-1">{(["none", "neon", "glow", "3d", "gradient"] as const).map((x) => <button key={x} className="chip" aria-pressed={(st.effect ?? "none") === x} onClick={() => onStyle({ effect: x })} data-testid={`text-effect-${x}`}>{x}</button>)}</div></Row>
    </div>
  );
}
