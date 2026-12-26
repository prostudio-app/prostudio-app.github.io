/**
 * Timeline maths shared by the compositor, the player and the exporter: easing, keyframe values,
 * speed-ramp integration, which clips are on screen at a time, and the cover-crop window.
 * Pure functions, unit-tested.
 */
import type { Clip, Easing, Keyframe, Keyframes, Speed, Timeline, Transition } from "../schema/timeline";

export const EASE: Record<Easing, (x: number) => number> = {
  linear: (x) => x,
  easeIn: (x) => x * x * x,
  easeOut: (x) => 1 - Math.pow(1 - x, 3),
  easeInOut: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  // camera moves that keep momentum through cuts (never fully stop at a clip's ends): 70 % linear,
  // 30 % sine ease, so motion reads as filmed rather than keyframed
  glide: (x) => 0.7 * x + 0.3 * (0.5 - 0.5 * Math.cos(Math.PI * x)),
  easeOutBack: (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); },
  easeInExpo: (x) => (x <= 0 ? 0 : Math.pow(2, 10 * x - 10)),
  easeOutExpo: (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x)),
  step: (x) => (x < 1 ? 0 : 1),
};

/** Value of a keyframe track at clip time t (0..1). The ease of a keyframe shapes the segment arriving at it. */
export function valueAt(kfs: Keyframe[] | undefined, t: number, fallback: number): number {
  if (!kfs || !kfs.length) return fallback;
  if (t <= kfs[0].t) return kfs[0].v;
  for (let i = 1; i < kfs.length; i++) {
    const a = kfs[i - 1], b = kfs[i];
    if (t <= b.t) {
      const span = b.t - a.t;
      const x = span > 0 ? (t - a.t) / span : 1;
      return a.v + (b.v - a.v) * EASE[b.ease ?? "linear"](x);
    }
  }
  return kfs[kfs.length - 1].v;
}

export interface ClipPose { x: number; y: number; scale: number; rotation: number; rotationY: number; opacity: number; blur: number }

export function poseAt(k: Keyframes, t: number): ClipPose {
  return {
    x: valueAt(k.x, t, 0), y: valueAt(k.y, t, 0), scale: valueAt(k.scale, t, 1), rotation: valueAt(k.rotation, t, 0),
    rotationY: valueAt(k.rotationY, t, 0), opacity: valueAt(k.opacity, t, 1), blur: valueAt(k.blur, t, 0),
  };
}

/**
 * Fraction of the clip's duration worth of source consumed by clip time t (0..1):
 * ∫₀ᵗ speed(u) du. A constant speed s gives s·t; a ramp is integrated piecewise.
 */
export function speedIntegral(speed: Speed, t: number): number {
  if (typeof speed === "number") return speed * t;
  const k = speed.ramp;
  if (!k.length) return t;
  let area = 0, prevT = 0, prevV = k[0].v;
  const add = (t0: number, v0: number, t1: number, v1: number) => { area += ((v0 + v1) / 2) * (t1 - t0); };
  for (const kf of k) {
    if (kf.t <= prevT) { prevV = kf.v; continue; }
    if (t <= kf.t) { const v = prevV + ((kf.v - prevV) * (t - prevT)) / (kf.t - prevT); add(prevT, prevV, t, v); return area; }
    add(prevT, prevV, kf.t, kf.v);
    prevT = kf.t; prevV = kf.v;
  }
  add(prevT, prevV, t, prevV);
  return area;
}

/** Source time (ms) shown by a clip at timeline time `ms`, held on the last frame if the source ends. */
export function sourceTimeMs(c: Clip, ms: number, sourceDurationMs: number): number {
  let local = Math.max(0, Math.min(1, (ms - c.startMs) / c.durationMs));
  // freeze frame: the picture stops at `at` (0..1 of the clip) and holds
  const freeze = c.effects.find((e) => e.type === "freeze");
  if (freeze) local = Math.min(local, typeof freeze.params.at === "number" ? freeze.params.at : 0.55);
  const t = c.source.inMs + speedIntegral(c.source.speed, local) * c.durationMs;
  return Math.max(0, Math.min(t, Math.max(0, sourceDurationMs - 34)));
}

export interface ActiveVideo { clip: Clip; local: number }
export interface ActiveFrame {
  /** the clip on screen, or the outgoing clip of a transition */
  a: ActiveVideo | null;
  /** the incoming clip during a transition */
  b: ActiveVideo | null;
  transition: Transition | null;
  /** 0..1 progress through the transition */
  progress: number;
  texts: ActiveVideo[];
}

const isOn = (c: Clip, ms: number) => ms >= c.startMs && ms < c.startMs + c.durationMs;
const local = (c: Clip, ms: number) => Math.max(0, Math.min(1, (ms - c.startMs) / c.durationMs));

/** What is on screen at timeline time `ms`. */
export function activeAt(tl: Timeline, ms: number): ActiveFrame {
  const main = tl.tracks.find((t) => t.kind === "video");
  const res: ActiveFrame = { a: null, b: null, transition: null, progress: 0, texts: [] };
  if (main) {
    const on = main.clips.filter((c) => isOn(c, ms)).sort((x, y) => x.startMs - y.startMs);
    if (on.length >= 2) {
      const [from, to] = on.slice(-2);
      const x = tl.transitions.find((t) => t.fromClipId === from.id && t.toClipId === to.id) ?? null;
      res.a = { clip: from, local: local(from, ms) };
      res.b = { clip: to, local: local(to, ms) };
      res.transition = x;
      res.progress = x ? Math.max(0, Math.min(1, (ms - to.startMs) / x.durationMs)) : 1;
      if (!x) { res.a = res.b; res.b = null; } // overlapping without a transition: newest wins
    } else if (on.length === 1) {
      res.a = { clip: on[0], local: local(on[0], ms) };
    } else {
      // after the end: hold the last clip's last frame (never black)
      const last = [...main.clips].sort((x, y) => x.startMs + x.durationMs - (y.startMs + y.durationMs)).pop();
      if (last && ms >= last.startMs) res.a = { clip: last, local: 1 };
    }
  }
  for (const tr of tl.tracks) if (tr.kind === "text") for (const c of tr.clips) if (isOn(c, ms)) res.texts.push({ clip: c, local: local(c, ms) });
  return res;
}

/**
 * Cover-crop window inside the media (in media UV, 0..1): fills the output, keeps the focal point
 * in view, and moves with the clip's pose (x/y are fractions of the frame, scale zooms in).
 */
export function cropWindow(mediaAspect: number, outAspect: number, focal: { x: number; y: number }, pose: ClipPose): { cx: number; cy: number; w: number; h: number } {
  const s = Math.max(0.05, pose.scale);
  const w = Math.min(1, outAspect / mediaAspect) / s;
  const h = Math.min(1, mediaAspect / outAspect) / s;
  let cx = focal.x - pose.x * w, cy = focal.y - pose.y * h;
  cx = Math.max(w / 2, Math.min(1 - w / 2, cx));
  cy = Math.max(h / 2, Math.min(1 - h / 2, cy));
  if (w >= 1) cx = 0.5;
  if (h >= 1) cy = 0.5;
  return { cx, cy, w, h };
}
