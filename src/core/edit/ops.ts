/**
 * Editing operations for the advanced editor. Each takes a timeline and returns a NEW timeline
 * (never mutates), so undo/redo is a simple history of values. After every change the main track
 * is re-flowed: clips follow each other, overlapping exactly by their transition, never leaving a
 * gap. A transition belongs to the clip it leads INTO, so it travels with that clip when moved.
 */
import type { Clip, EffectRef, Keyframe, Keyframes, Speed, Timeline, Track, Transition } from "../schema/timeline";
import { speedIntegral, valueAt } from "../render/timeline-math";
import { timelineDurationMs } from "../schema/timeline";
import { MOTIONS } from "../templates/motion";
import { withDefaults } from "../effects/catalog";
import { newId } from "../util/id";

const clone = (tl: Timeline): Timeline => structuredClone(tl);
const MIN_CLIP_MS = 300;

const mainOf = (tl: Timeline) => {
  const t = tl.tracks.find((x) => x.kind === "video");
  if (!t) throw new Error("timeline has no video track");
  return t;
};

/** Lay out the main track in its current order; fix transition links and lengths. */
export function reflow(tl: Timeline): Timeline {
  const main = mainOf(tl);
  const byTo = new Map(tl.transitions.filter((x) => x.trackId === main.id).map((x) => [x.toClipId, x]));
  const kept: Transition[] = tl.transitions.filter((x) => x.trackId !== main.id);
  let end = 0;
  main.clips.forEach((c, i) => {
    const x = i > 0 ? byTo.get(c.id) : undefined;
    if (x) {
      const prev = main.clips[i - 1];
      x.fromClipId = prev.id;
      x.durationMs = Math.max(80, Math.min(x.durationMs, Math.floor(Math.min(prev.durationMs, c.durationMs) / 2)));
      kept.push(x);
      c.startMs = Math.max(0, end - x.durationMs);
    } else {
      c.startMs = end;
    }
    end = c.startMs + c.durationMs;
  });
  tl.transitions = kept;
  // text stays where it was, but never past the end
  const total = timelineDurationMs({ ...tl, tracks: [main] });
  for (const tr of tl.tracks) {
    if (tr.kind === "video") continue;
    tr.clips = tr.clips.filter((c) => c.startMs < total - 200).map((c) => ({ ...c, durationMs: Math.min(c.durationMs, total - c.startMs) }));
  }
  return tl;
}

const findClip = (tl: Timeline, id: string): Clip => {
  for (const t of tl.tracks) { const c = t.clips.find((x) => x.id === id); if (c) return c; }
  throw new Error(`no clip ${id}`);
};

/** Move a main-track clip to position `index` (its incoming transition moves with it). */
export function moveClip(tl0: Timeline, clipId: string, index: number): Timeline {
  const tl = clone(tl0), main = mainOf(tl);
  const from = main.clips.findIndex((c) => c.id === clipId);
  if (from < 0) throw new Error(`no clip ${clipId}`);
  const [c] = main.clips.splice(from, 1);
  main.clips.splice(Math.max(0, Math.min(main.clips.length, index)), 0, c);
  return reflow(tl);
}

/** Change a clip's length (the rest of the edit moves up or down to follow). */
export function trimClip(tl0: Timeline, clipId: string, durationMs: number): Timeline {
  const tl = clone(tl0), c = findClip(tl, clipId);
  let d = Math.max(MIN_CLIP_MS, Math.round(durationMs));
  const a = c.assetId ? tl.assets[c.assetId] : undefined;
  if (a?.kind === "video" && typeof c.source.speed === "number" && c.source.speed > 0) d = Math.min(d, Math.floor((a.durationMs - c.source.inMs) / c.source.speed));
  c.durationMs = Math.max(MIN_CLIP_MS, d);
  return reflow(tl);
}

/** The part [a, b] of a keyframe track, re-timed to 0..1, with exact values at both cut points. */
function sliceTrack(k: Keyframe[], a: number, b: number): Keyframe[] {
  const inside = k.filter((x) => x.t > a && x.t < b).map((x) => ({ ...x, t: (x.t - a) / (b - a) }));
  return [{ t: 0, v: valueAt(k, a, 0) }, ...inside, { t: 1, v: valueAt(k, b, 0), ease: k.find((x) => x.t >= b)?.ease }];
}
function sliceKeyframes(k: Keyframes, a: number, b: number): Keyframes {
  const out: Keyframes = {};
  for (const [prop, track] of Object.entries(k) as [keyof Keyframes, Keyframe[]][]) if (track?.length) out[prop] = sliceTrack(track, a, b);
  return out;
}
const sliceSpeed = (sp: Speed, a: number, b: number): Speed => (typeof sp === "number" ? sp : { ramp: sliceTrack(sp.ramp, a, b) });

/**
 * Split a main-track clip at timeline time `atMs` into two clips that play on seamlessly: the
 * second starts at the exact source time the first ends on (speed ramps integrated), and the camera
 * move and speed ramp are cut at that point, so neither half jumps.
 */
export function splitClip(tl0: Timeline, clipId: string, atMs: number): Timeline {
  const tl = clone(tl0), main = mainOf(tl);
  const i = main.clips.findIndex((c) => c.id === clipId);
  if (i < 0) throw new Error(`no clip ${clipId}`);
  const c = main.clips[i];
  const cut = Math.round(atMs - c.startMs);
  if (cut < MIN_CLIP_MS || c.durationMs - cut < MIN_CLIP_MS) return tl0; // too close to an edge
  const f = cut / c.durationMs;
  const second: Clip = {
    ...structuredClone(c), id: `c${newId().slice(0, 8)}`, durationMs: c.durationMs - cut,
    source: { inMs: c.source.inMs + Math.round(speedIntegral(c.source.speed, f) * c.durationMs), speed: sliceSpeed(c.source.speed, f, 1) },
    keyframes: sliceKeyframes(c.keyframes, f, 1),
  };
  c.keyframes = sliceKeyframes(c.keyframes, 0, f);
  c.source = { ...c.source, speed: sliceSpeed(c.source.speed, 0, f) };
  c.durationMs = cut;
  main.clips.splice(i + 1, 0, second);
  return reflow(tl);
}

/** Remove a clip (its incoming transition goes with it). Keeps at least one clip. */
export function deleteClip(tl0: Timeline, clipId: string): Timeline {
  const tl = clone(tl0);
  for (const t of tl.tracks) {
    const i = t.clips.findIndex((c) => c.id === clipId);
    if (i < 0) continue;
    if (t.kind === "video" && t.clips.length <= 1) return tl0;
    t.clips.splice(i, 1);
    tl.transitions = tl.transitions.filter((x) => x.toClipId !== clipId && x.fromClipId !== clipId);
  }
  return reflow(tl);
}

/** Set (or remove with null) the transition leading into a main-track clip. */
export function setTransition(tl0: Timeline, toClipId: string, type: string | null, durationMs = 400): Timeline {
  const tl = clone(tl0), main = mainOf(tl);
  const i = main.clips.findIndex((c) => c.id === toClipId);
  if (i <= 0) return tl0; // the first clip has nothing to transition from
  tl.transitions = tl.transitions.filter((x) => x.toClipId !== toClipId);
  if (type && type !== "cut") {
    tl.transitions.push({ id: `x${newId().slice(0, 8)}`, trackId: main.id, fromClipId: main.clips[i - 1].id, toClipId, type, durationMs, params: withDefaults(type) });
  }
  return reflow(tl);
}

export function setMotion(tl0: Timeline, clipId: string, motion: string): Timeline {
  const tl = clone(tl0), c = findClip(tl, clipId);
  c.keyframes = structuredClone(MOTIONS[motion] ?? {});
  return tl;
}

/** Turn a clip effect on (with defaults) or off. */
export function toggleEffect(tl0: Timeline, clipId: string, type: string, on: boolean, params: Record<string, number | string> = {}): Timeline {
  const tl = clone(tl0), c = findClip(tl, clipId);
  c.effects = c.effects.filter((e) => e.type !== type);
  if (on) c.effects.push({ type, params: withDefaults(type, params) } as EffectRef);
  return tl;
}

/** Colour look for one clip, or for every clip when `clipId` is null. */
export function setLook(tl0: Timeline, clipId: string | null, look: string): Timeline {
  const tl = clone(tl0);
  const clips = clipId ? [findClip(tl, clipId)] : mainOf(tl).clips;
  for (const c of clips) {
    const g = c.effects.find((e) => e.type === "grade");
    if (g) g.params = { ...g.params, look }; else c.effects.unshift({ type: "grade", params: withDefaults("grade", { look }) });
  }
  return tl;
}

/**
 * Playback speed of a video clip. The clip keeps its length (so the edit stays on the beat); if
 * the faster speed would run past the end of the source, the in-point moves earlier, and past
 * that the renderer holds the last frame.
 */
export function setSpeed(tl0: Timeline, clipId: string, speed: Speed): Timeline {
  const tl = clone(tl0), c = findClip(tl, clipId);
  c.source = { ...c.source, speed };
  const a = c.assetId ? tl.assets[c.assetId] : undefined;
  if (a?.kind === "video") {
    const need = speedIntegral(speed, 1) * c.durationMs;
    c.source.inMs = Math.max(0, Math.min(c.source.inMs, Math.round(a.durationMs - need)));
  }
  return tl;
}

export function setText(tl0: Timeline, clipId: string, patch: Partial<NonNullable<Clip["text"]>>): Timeline {
  const tl = clone(tl0), c = findClip(tl, clipId);
  if (!c.text) throw new Error("not a text clip");
  c.text = { ...c.text, ...patch };
  return tl;
}

/**
 * Point a clip at different media while keeping its timing, motion and effects. The clip keeps its
 * length; a video too short for it is slowed down to fit (down to 0.25×).
 */
export function replaceMedia(tl0: Timeline, clipId: string, asset: Timeline["assets"][string], focal = { x: 0.5, y: 0.5 }): Timeline {
  const tl = clone(tl0), c = findClip(tl, clipId);
  tl.assets[asset.id] = asset;
  c.assetId = asset.id;
  c.focal = focal;
  let speed = c.source.speed;
  if (asset.kind === "video") {
    const need = speedIntegral(speed, 1) * c.durationMs;
    if (need > asset.durationMs) {
      const k = Math.max(0.25 / Math.max(0.01, speedIntegral(speed, 1)), asset.durationMs / need);
      speed = typeof speed === "number" ? speed * k : { ramp: speed.ramp.map((x) => ({ ...x, v: x.v * k })) };
    }
  }
  c.source = { inMs: 0, speed };
  return tl;
}

/** Undo/redo history of timelines. */
export class History {
  private past: Timeline[] = [];
  private future: Timeline[] = [];
  constructor(public current: Timeline, private readonly limit = 100) {}
  push(next: Timeline) { if (next === this.current) return; this.past.push(this.current); if (this.past.length > this.limit) this.past.shift(); this.current = next; this.future = []; }
  undo(): boolean { const p = this.past.pop(); if (!p) return false; this.future.push(this.current); this.current = p; return true; }
  redo(): boolean { const f = this.future.pop(); if (!f) return false; this.past.push(this.current); this.current = f; return true; }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
}

// ---- v2 multitrack operations -----------------------------------------------------------

const trackOf = (tl: Timeline, kind: Track["kind"], id: string): Track => {
  let t = tl.tracks.find((x) => x.id === id);
  if (!t) { t = { id, kind, clips: [] }; tl.tracks.push(t); }
  return t;
};
const baseClip = (startMs: number, durationMs: number): Omit<Clip, "id"> => ({ startMs, durationMs, source: { inMs: 0, speed: 1 }, fit: "cover", focal: { x: 0.5, y: 0.5 }, keyframes: {}, effects: [] });

/** Place a photo or clip on an overlay layer: picture-in-picture (a box) or full frame (B-roll). */
export function addOverlay(tl0: Timeline, asset: Timeline["assets"][string], startMs: number, durationMs: number, box = { x: 0.55, y: 0.06, w: 0.4, h: 0.3 }): Timeline {
  const tl = clone(tl0);
  tl.assets[asset.id] = asset;
  trackOf(tl, "overlay", "overlay").clips.push({ ...baseClip(startMs, durationMs), id: `o${newId().slice(0, 8)}`, assetId: asset.id, box, fadeInMs: 200, fadeOutMs: 200 });
  return reflow(tl);
}

/** A generated overlay (particles, bokeh, lens flare, dust, confetti, light sweep) for a stretch of time. */
export function addGenerator(tl0: Timeline, type: NonNullable<Clip["generator"]>["type"], startMs: number, durationMs: number, amount = 0.6): Timeline {
  const tl = clone(tl0);
  trackOf(tl, "overlay", "fx").clips.push({ ...baseClip(startMs, durationMs), id: `g${newId().slice(0, 8)}`, generator: { type, params: { amount } } });
  return reflow(tl);
}

/** A sound (voice-over, effect, extra music) on an audio track. */
export function addAudio(tl0: Timeline, asset: Timeline["assets"][string], startMs: number, durationMs?: number): Timeline {
  const tl = clone(tl0);
  tl.assets[asset.id] = asset;
  const total = timelineDurationMs(tl);
  const d = Math.max(MIN_CLIP_MS, Math.min(durationMs ?? asset.durationMs, total - startMs));
  trackOf(tl, "audio", "audio").clips.push({ ...baseClip(startMs, d), id: `a${newId().slice(0, 8)}`, assetId: asset.id, volume: 1, fadeInMs: 300, fadeOutMs: 600 });
  return reflow(tl);
}

export function setVolume(tl0: Timeline, clipId: string, volume: number): Timeline {
  const tl = clone(tl0), c = findClip(tl, clipId);
  c.volume = Math.max(0, Math.min(2, volume));
  return tl;
}

export function setFades(tl0: Timeline, clipId: string, fadeInMs: number, fadeOutMs: number): Timeline {
  const tl = clone(tl0), c = findClip(tl, clipId);
  const max = Math.floor(c.durationMs / 2);
  c.fadeInMs = Math.max(0, Math.min(max, Math.round(fadeInMs)));
  c.fadeOutMs = Math.max(0, Math.min(max, Math.round(fadeOutMs)));
  return tl;
}

/** Add or replace a keyframe on a property at clip time `t` (0..1). */
export function setKeyframe(tl0: Timeline, clipId: string, prop: keyof Keyframes, t: number, value: number, ease: Keyframe["ease"] = "easeInOut"): Timeline {
  const tl = clone(tl0), c = findClip(tl, clipId);
  const tt = Math.max(0, Math.min(1, Math.round(t * 1000) / 1000));
  const list = (c.keyframes[prop] ?? []).filter((k) => Math.abs(k.t - tt) > 0.005);
  list.push({ t: tt, v: value, ease });
  c.keyframes = { ...c.keyframes, [prop]: list.sort((a, b) => a.t - b.t) };
  return tl;
}

export function removeKeyframe(tl0: Timeline, clipId: string, prop: keyof Keyframes, t: number): Timeline {
  const tl = clone(tl0), c = findClip(tl, clipId);
  const list = (c.keyframes[prop] ?? []).filter((k) => Math.abs(k.t - t) > 0.005);
  const next = { ...c.keyframes };
  if (list.length) next[prop] = list; else delete next[prop];
  c.keyframes = next;
  return tl;
}

/** Slide an overlay, text or audio clip to start at `startMs` (kept inside the edit). */
export function moveClipStart(tl0: Timeline, clipId: string, startMs: number): Timeline {
  const tl = clone(tl0);
  const main = mainOf(tl);
  if (main.clips.some((c) => c.id === clipId)) return tl0; // main-track clips are reordered, not slid
  const c = findClip(tl, clipId);
  const total = timelineDurationMs({ ...tl, tracks: [main] });
  c.startMs = Math.max(0, Math.min(Math.round(startMs), total - c.durationMs));
  return tl;
}

/** Add a text clip (title, caption, lower third…) at `startMs`. */
export function addText(tl0: Timeline, startMs: number, durationMs: number, text: NonNullable<Clip["text"]>): Timeline {
  const tl = clone(tl0);
  const total = timelineDurationMs({ ...tl, tracks: [mainOf(tl)] });
  const d = Math.max(MIN_CLIP_MS, Math.min(durationMs, total));
  const s = Math.max(0, Math.min(Math.round(startMs), total - d));
  trackOf(tl, "text", "text").clips.push({ ...baseClip(s, d), fit: "contain", id: `t${newId().slice(0, 8)}`, text });
  return reflow(tl);
}

/** Merge styling into a text clip (font, size, colour, position, alignment, background, shadow, outline, effect). */
export function setTextStyle(tl0: Timeline, clipId: string, patch: Partial<NonNullable<NonNullable<Clip["text"]>["styleDef"]>>): Timeline {
  const tl = clone(tl0), c = findClip(tl, clipId);
  if (!c.text) throw new Error("not a text clip");
  c.text = { ...c.text, styleDef: { ...c.text.styleDef, ...patch } };
  return tl;
}

/** Move/resize an overlay layer's box (fractions of the frame). */
export function setBox(tl0: Timeline, clipId: string, box: NonNullable<Clip["box"]>): Timeline {
  const tl = clone(tl0), c = findClip(tl, clipId);
  const w = Math.max(0.1, Math.min(1, box.w)), h = Math.max(0.1, Math.min(1, box.h));
  c.box = { w, h, x: Math.max(0, Math.min(1 - w, box.x)), y: Math.max(0, Math.min(1 - h, box.y)) };
  return tl;
}

/** Change a clip's mood filter (mood and/or strength), or remove auto-enhance with null. */
export function setMoodFilter(tl0: Timeline, clipId: string, patch: { mood?: string; moodAmt?: number } | null): Timeline {
  const tl = clone(tl0), c = findClip(tl, clipId);
  if (patch === null) { c.effects = c.effects.filter((e) => e.type !== "enhance"); return tl; }
  const e = c.effects.find((x) => x.type === "enhance");
  if (e) e.params = { ...e.params, ...patch };
  else c.effects.push({ type: "enhance", params: { exp: 0, black: 0, white: 1, wbR: 1, wbG: 1, wbB: 1, vib: 0, lift: 0, moodAmt: 0.7, mood: "natural", ...patch } });
  return tl;
}
