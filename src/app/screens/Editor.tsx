import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { MediaItem, Project } from "../../core/storage/projects";
import type { Clip, Timeline } from "../../core/schema/timeline";
import { timelineDurationMs } from "../../core/schema/timeline";
import { History, deleteClip, moveClip, replaceMedia, setLook, setMotion, setSpeed, setText, setTransition, splitClip, toggleEffect, trimClip } from "../../core/edit/ops";
import { EFFECTS } from "../../core/effects/catalog";
import { MOTIONS } from "../../core/templates/motion";
import { LOOKS } from "../../core/render/looks";
import { SoundtrackPlayer, mixSoundtrack } from "../../core/audio/mix";
import type { AssetBlob } from "../../core/render/media-source";
import { store } from "../store";
import { href, navigate } from "../router";
import { BlobImage, Button, Card, TopBar } from "../components/ui";
import { Player } from "../components/Player";
import { soundSources } from "../edit";

const TRANSITIONS = ["cut", ...Object.values(EFFECTS).filter((e) => e.kind === "transition" && e.name !== "cut").map((e) => e.name)];
const CLIP_FX = ["vignette", "filmGrain", "rgbSplit", "motionBlur", "lightLeakOverlay", "letterbox", "parallax", "splitScreen"];
const TEXT_ANIMS = Object.values(EFFECTS).filter((e) => e.kind === "text").map((e) => e.name);
const STYLES = ["bold", "serif", "mono", "script"] as const;
const label = (name: string) => EFFECTS[name]?.label ?? name.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());

const blobCache = new Map<string, Promise<Blob | null>>();
const getBlob = (id: string) => { if (!blobCache.has(id)) blobCache.set(id, store.getFile(id)); return blobCache.get(id)!; };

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
  const byId = useMemo(() => new Map(media.map((m) => [m.id, m])), [media]);
  const assetBlob = async (assetId: string): Promise<AssetBlob | null> => {
    const m = byId.get(assetId);
    const b = m ? await getBlob(assetId) : null;
    return m && b ? { kind: m.kind === "video" ? "video" : "image", blob: b } : null;
  };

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

        <TimelineView tl={tl} pps={pps} playhead={playhead} sel={sel} thumbs={thumbs}
          onSelect={setSel} onSeek={seek}
          onMove={(cid, index) => commit(moveClip(tl, cid, index))}
          onTrim={(cid, d) => commit(trimClip(tl, cid, d))} />

        {selClip && !isText && (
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
            <Row label="Text"><input className="sel w-full" defaultValue={selClip.text!.content} key={selClip.id} onBlur={(e) => commit(setText(tl, selClip.id, { content: e.target.value }))} data-testid="text-content" /></Row>
            <Row label="Animation">
              <select className="sel" value={selClip.text!.animation ?? "textRiseBlur"} onChange={(e) => commit(setText(tl, selClip.id, { animation: e.target.value }))}>
                {TEXT_ANIMS.map((a) => <option key={a} value={a}>{label(a)}</option>)}
              </select>
            </Row>
            <Row label="Style">
              <div className="flex gap-1">{STYLES.map((s) => (
                <button key={s} onClick={() => commit(setText(tl, selClip.id, { style: s }))} className={`rounded-lg border px-2 py-1 text-xs font-semibold capitalize ${selClip.text!.style === s ? "border-accent bg-accent/15" : "border-line bg-panel2"}`}>{s}</button>
              ))}</div>
            </Row>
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
function TimelineView({ tl, pps, playhead, sel, thumbs, onSelect, onSeek, onMove, onTrim }: {
  tl: Timeline; pps: number; playhead: number; sel: string | null; thumbs: Record<string, Blob | null>;
  onSelect: (id: string) => void; onSeek: (ms: number) => void; onMove: (id: string, index: number) => void; onTrim: (id: string, durationMs: number) => void;
}) {
  const main = tl.tracks.find((t) => t.kind === "video")!;
  const text = tl.tracks.find((t) => t.kind === "text");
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
    const c = main.clips.find((x) => x.id === drag.id) ?? text?.clips.find((x) => x.id === drag.id);
    if (c && Math.abs(drag.dx) > 4) {
      const dms = (drag.dx / pps) * 1000;
      if (drag.mode === "trim") onTrim(c.id, c.durationMs + dms);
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
                style={{ left, width: w, zIndex: d ? 50 : i + 1, background: "#222" }}>
                <BlobImage blob={thumbs[c.assetId ?? ""] ?? null} className="pointer-events-none h-full w-full object-cover opacity-90" />
                {x && <span className="pointer-events-none absolute left-0 top-0 h-full bg-accent2/40" style={{ width: px(x.durationMs) }} title={x.type} />}
                <span onPointerDown={(e) => down(e, c.id, "trim")} data-testid="trim-handle" className="absolute right-0 top-0 h-full w-3 cursor-ew-resize bg-white/70" style={{ touchAction: "none" }} />
              </div>
            );
          })}
        </TrackRow>
        {text && (
          <TrackRow name="Text">
            {text.clips.map((c) => (
              <div key={c.id} data-testid="tl-text" onPointerDown={(e) => { e.stopPropagation(); onSelect(c.id); }}
                className={`absolute top-1 h-7 truncate rounded-md border px-1.5 text-[11px] leading-6 ${sel === c.id ? "border-accent bg-accent/30" : "border-line bg-panel2"}`}
                style={{ left: px(c.startMs), width: Math.max(20, px(c.durationMs)) }}>T {c.text?.content}</div>
            ))}
          </TrackRow>
        )}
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
