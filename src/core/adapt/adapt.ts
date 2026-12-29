/**
 * Template adaptation engine: template + the user's analysed media + output format → timeline.
 *
 * 1. Size the edit: repeating scenes grow or shrink with the amount of media.
 * 2. Score every media item for every scene (kind, motion, faces, quality, shape, length).
 * 3. Assign media to scenes, most important scenes first; reuse only when media runs out.
 * 4. Time everything on the beat grid; transitions straddle each beat.
 * 5. Trim videos to their best window (inside a best moment, not across a scene cut).
 * 6. Crop around the subject (focal point) and apply the scene's camera move.
 * Pure and deterministic for a given seed, so it is unit-tested without a browser.
 */
import { createEmptyTimeline, type Clip, type EffectRef, type Keyframe, type OutputSpec, type Speed, type Timeline, type Transition } from "../schema/timeline";
import type { MediaAnalysis } from "../analysis/analyze";
import type { SceneDef, TemplateDef } from "../templates/schema";
import { MOTIONS, followMotion } from "../templates/motion";
import { withDefaults } from "../effects/catalog";
import type { Keyframes } from "../schema/timeline";
import { enhanceFor, moodOf, type Mood } from "../look/mood";
import type { Tone } from "../analysis/stats";

export interface AdaptMedia {
  id: string;
  kind: "image" | "video";
  name: string;
  width: number;
  height: number;
  durationMs: number;
  hasAudio: boolean;
  analysis?: MediaAnalysis;
}

export interface AdaptOptions {
  output: OutputSpec;
  /** use every item, lengthening the repeating scenes, instead of only the best ones */
  includeAll?: boolean;
  /** different seeds give different (equally valid) edits: "regenerate" */
  seed?: number;
  title?: string;
  outro?: string;
  /** scene instance id → media id: the user's own choice for that scene (replace media) */
  pins?: Record<string, string>;
  /** beat times from the music engine (phase 6); without them the template's bpm is used */
  beatsMs?: number[];
  /** the total length the user chose (ms); the edit hits it exactly. Without it the template decides. */
  targetDurationMs?: number;
  /** big moments in the music (ms): the cut nearest each one gets an impactful transition */
  dropsMs?: number[];
  /** lines for caption text slots (generated ideas, editable) */
  captions?: string[];
  /** lines for chapter text slots (storytelling sequence, editable); captions are used if absent */
  chapters?: string[];
  /** keep the user's media order through the middle of the edit (opener, hero and closer still pick the best) */
  keepOrder?: boolean;
  /** v3: an era look over the whole edit, replacing the template's own era effects */
  era?: Era;
  /** the date for camcorder stamps (tests pass a fixed one) */
  today?: Date;
}

/** What the engine decided for one scene, for the storyboard and for tests. */
export interface ScenePlan {
  instanceId: string;
  sceneId: string;
  role: SceneDef["role"];
  mediaId: string;
  clipId: string;
  startMs: number;
  durationMs: number;
  inMs: number;
  speed: Speed;
  motion: string;
  transitionIn?: { type: string; durationMs: number };
  reused: boolean;
  pinned: boolean;
  score: number;
}

export interface AdaptResult { timeline: Timeline; plan: ScenePlan[]; durationMs: number }

/**
 * Seeded jitter for one (scene, media) pair, 0..1. It depends only on the seed and the pair, not
 * on how many choices came before, so pinning one scene can't shift the choices of the others.
 */
function jitter(seed: number, scene: string, media: string): number {
  let h = (seed * 2654435761) >>> 0;
  for (const ch of scene + "|" + media) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0; h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/** Average playback speed of a speed setting over the clip (to know how much source it eats). */
export function averageSpeed(speed: Speed): number {
  if (typeof speed === "number") return speed;
  const k = speed.ramp;
  if (k.length === 1) return k[0].v;
  let area = 0;
  for (let i = 1; i < k.length; i++) area += ((k[i].v + k[i - 1].v) / 2) * (k[i].t - k[i - 1].t);
  const first = k[0], last = k[k.length - 1];
  area += first.v * first.t + last.v * (1 - last.t);
  return area;
}

function scaleSpeed(speed: Speed, factor: number): Speed {
  if (typeof speed === "number") return speed * factor;
  return { ramp: speed.ramp.map((kf: Keyframe) => ({ ...kf, v: kf.v * factor })) };
}

/** How well an item suits a scene (higher is better). */
export function scoreFor(want: SceneDef["want"], m: AdaptMedia, output: OutputSpec, neededSourceMs: number): number {
  const a = m.analysis;
  let s = 0;
  const kind = want.kind ?? "any";
  if (kind === "video" && m.kind === "image") s -= 35;
  if (kind === "image" && m.kind === "video") s -= 20;
  const motion = a?.motion ?? (m.kind === "video" ? 0.03 : 0);
  if (want.motion === "low") s -= Math.min(30, motion * 400);
  if (want.motion === "high") s += m.kind === "video" ? Math.min(30, motion * 500) : -12;
  if (want.subject === "face") s += (a?.faces.count ?? 0) > 0 ? 25 : -5;
  const q = a?.quality ?? 60;
  s += want.quality === "best" ? q * 0.6 : q * 0.25;
  const ma = m.width / Math.max(1, m.height), oa = output.width / output.height;
  s -= Math.abs(Math.log(ma / oa)) * 8; // a very different shape loses more to cropping
  if (m.kind === "video" && m.durationMs < neededSourceMs) s -= 25 * (1 - m.durationMs / neededSourceMs);
  return s;
}

/** Pick the source window [inMs, inMs + span] of a video: inside its best moment and not across a cut. */
export function chooseWindow(m: AdaptMedia, spanMs: number, avoid: Set<number> = new Set()): number {
  const dur = m.durationMs;
  if (spanMs >= dur) return 0;
  const cuts = m.analysis?.scenesMs ?? [];
  const crosses = (start: number) => cuts.some((c) => c > start + 100 && c < start + spanMs - 100);
  const clamp = (v: number) => Math.max(0, Math.min(dur - spanMs, v));
  const candidates: number[] = [];
  for (const mo of m.analysis?.bestMoments ?? []) candidates.push(clamp((mo.startMs + mo.endMs) / 2 - spanMs / 2));
  candidates.push(clamp(dur / 2 - spanMs / 2), 0, clamp(dur - spanMs));
  for (let t = 0; t <= dur - spanMs; t += Math.max(250, spanMs / 2)) candidates.push(t);
  // prefer windows not used yet for this clip (reuse shows a different moment)
  const fresh = candidates.filter((c) => ![...avoid].some((u) => Math.abs(u - c) < spanMs * 0.6));
  const pool = fresh.length ? fresh : candidates;
  return Math.round(pool.find((c) => !crosses(c)) ?? pool[0]);
}

interface Instance { def: SceneDef; instanceId: string }

function expandScenes(t: TemplateDef, n: number, includeAll: boolean): Instance[] {
  const reps = t.scenes.map((s) => (s.repeat ? s.repeat[0] : 1));
  const minTotal = reps.reduce((a, b) => a + b, 0);
  const maxTotal = t.scenes.reduce((a, s) => a + (s.repeat ? s.repeat[1] : 1), 0);
  const target = includeAll ? Math.max(n, minTotal) : Math.max(minTotal, Math.min(n, maxTotal));
  let extra = target - minTotal;
  const repeating = t.scenes.map((s, i) => (s.repeat ? i : -1)).filter((i) => i >= 0);
  while (extra > 0 && repeating.length) {
    let grew = false;
    for (const i of repeating) {
      if (extra <= 0) break;
      const max = t.scenes[i].repeat![1];
      if (includeAll || reps[i] < max) { reps[i]++; extra--; grew = true; }
    }
    if (!grew) break;
  }
  const out: Instance[] = [];
  t.scenes.forEach((def, i) => { for (let k = 0; k < reps[i]; k++) out.push({ def, instanceId: reps[i] > 1 ? `${def.id}#${k + 1}` : def.id }); });
  return out;
}

const ROLE_PRIORITY: Record<SceneDef["role"], number> = { hero: 0, opener: 1, closer: 2, build: 3, burst: 4, montage: 5 };

/** Which way a clip's camera is moving at its end (for swipes and speed ramps that follow it). */
function directionOf(c: Clip): string | null {
  const x = c.keyframes.x, y = c.keyframes.y;
  const dx = x && x.length > 1 ? x[x.length - 1].v - x[0].v : 0, dy = y && y.length > 1 ? y[y.length - 1].v - y[0].v : 0;
  if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return null;
  return Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? "left" : "right") : (dy < 0 ? "up" : "down");
}

/**
 * Mixed transitions: choose this cut's transition from the template palette. Impactful ones lead
 * into hero moments and fast cuts, calm ones elsewhere; never the same twice in a row; every
 * palette entry is used before any repeats; a match cut when both shots have their subject in the
 * same place.
 */
function pickTransition(pal: { calm: string[]; impact: string[] }, def: SceneDef, prev: Clip, next: Clip, nextMedia: AdaptMedia, prevMedia: AdaptMedia, used: string[], seed: number, k: number): string {
  const impact = def.role === "hero" || def.role === "burst" || def.role === "closer";
  // calm moments use the edit's two signature transitions (alternating), so the edit has one
  // consistent visual language; impact moments draw from the impact palette
  const sig = pal.calm.filter((x) => x !== "cut");
  const pool = impact ? pal.impact : [sig[Math.floor(jitter(seed, "sigA", "") * sig.length) % sig.length], sig[(Math.floor(jitter(seed, "sigA", "") * sig.length) + 1) % sig.length]].filter(Boolean);
  const last = used[used.length - 1];
  const sameSpot = Math.hypot(prev.focal.x - next.focal.x, prev.focal.y - next.focal.y) < 0.08 && prevMedia.kind === nextMedia.kind;
  if (sameSpot && pool.includes("matchCut") && last !== "matchCut") return "matchCut";
  const fresh = pool.filter((p) => p !== last && !used.includes(p));
  const options = fresh.length ? fresh : pool.filter((p) => p !== last);
  const list = options.length ? options : pool;
  return list[Math.floor(jitter(seed, `t${k}`, def.id) * list.length) % list.length];
}
/** how much of the time a scene deserves compared with its template length */
const ROLE_WEIGHT: Record<SceneDef["role"], number> = { hero: 1.6, opener: 1.35, closer: 1.3, build: 1, montage: 0.9, burst: 0.6 };

/** Scene count for a chosen length: the template's natural pace, within what the length allows. */
function sceneCountFor(t: TemplateDef, targetBeats: number, mediaCount: number): number {
  const typical = t.scenes.reduce((a, s) => a + s.beats * (s.repeat ? (s.repeat[0] + s.repeat[1]) / 2 : 1), 0)
    / t.scenes.reduce((a, s) => a + (s.repeat ? (s.repeat[0] + s.repeat[1]) / 2 : 1), 0);
  const natural = Math.round(targetBeats / typical);
  // every item gets a place whenever each can have at least ~0.6 s (the brief: "arrange all media")
  const beatMs = 60000 / t.bpm;
  const feasible = Math.floor(targetBeats / Math.max(1, Math.ceil(600 / beatMs)));
  const all = Math.min(mediaCount, feasible);
  // long edits reuse media (other moments of a clip, other crops); never more than 3 uses per item
  return Math.max(1, all, Math.min(natural, Math.max(mediaCount, 1) * 3, Math.floor(targetBeats)));
}

/**
 * Share `targetBeats` between the scenes by importance (role × template length), in whole beats
 * where possible (half beats when the length is tight), so the total is exact and clips differ.
 */
export function allocateBeats(defs: SceneDef[], targetBeats: number): number[] {
  const unit = targetBeats >= defs.length ? 1 : 0.5;
  const units = Math.round(targetBeats / unit);
  const w = defs.map((d) => d.beats * ROLE_WEIGHT[d.role]);
  const sum = w.reduce((a, b) => a + b, 0);
  const raw = w.map((x) => (x / sum) * units);
  const out = raw.map((r) => Math.max(1, Math.floor(r)));
  let left = units - out.reduce((a, b) => a + b, 0);
  // largest remainders first; take back from the biggest scenes if the minimums overshot
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]).map(([, i]) => i);
  for (let k = 0; left > 0; k = (k + 1) % order.length) { out[order[k]]++; left--; }
  while (left < 0) { const i = out.indexOf(Math.max(...out)); if (out[i] <= 1) break; out[i]--; left++; }
  return out.map((u) => u * unit);
}

export function adaptTemplate(t: TemplateDef, media: AdaptMedia[], opts: AdaptOptions): AdaptResult {
  if (!media.length) throw new Error("Add at least one photo or video first.");
  const seed = opts.seed ?? 1;
  const out = opts.output;
  const beatMs = 60000 / t.bpm;
  const target = opts.targetDurationMs && opts.targetDurationMs >= 3000 ? Math.round(opts.targetDurationMs) : undefined;
  // beats available inside the chosen length (music beats when known, else the template tempo)
  const targetBeats = target === undefined ? 0
    : opts.beatsMs && opts.beatsMs.length > 1 ? Math.max(1, opts.beatsMs.filter((b) => b <= target - 200).length - 1 + 0)
      : Math.max(1, Math.floor(target / beatMs));
  const instances = target === undefined
    ? expandScenes(t, media.length, !!opts.includeAll)
    : expandScenes(t, opts.includeAll ? Math.max(media.length, sceneCountFor(t, targetBeats, media.length)) : sceneCountFor(t, targetBeats, media.length), true);
  const sceneBeats = target === undefined ? instances.map((i) => i.def.beats) : allocateBeats(instances.map((i) => i.def), targetBeats);

  // ---- timing: scene boundaries on the beat grid
  const beatTime = (b: number): number => {
    const bs = opts.beatsMs;
    if (bs && bs.length > 1) {
      const i = Math.floor(b), f = b - i;
      if (i + 1 < bs.length) return bs[i] + f * (bs[i + 1] - bs[i]);
      const last = bs[bs.length - 1], step = bs[bs.length - 1] - bs[bs.length - 2];
      return last + (b - (bs.length - 1)) * step;
    }
    return b * beatMs;
  };
  const bounds: number[] = [0];
  let beat = 0;
  for (let k = 0; k < instances.length; k++) { beat += sceneBeats[k]; bounds.push(Math.round(beatTime(beat))); }
  // a chosen length is hit exactly: the closing scene runs to the very end
  if (target !== undefined) bounds[bounds.length - 1] = Math.max(bounds[bounds.length - 2] + 300, target);
  const total = bounds[bounds.length - 1];
  // cuts that land on (or within half a beat of) a drop in the music
  const dropCuts = new Set<number>();
  for (const d of opts.dropsMs ?? []) {
    let best = -1, bestD = Infinity;
    for (let k = 1; k < instances.length; k++) { const dd = Math.abs(bounds[k] - d); if (dd < bestD) { bestD = dd; best = k; } }
    // "at the drop" = the nearest cut within half a beat (the QA check uses the same rule)
    if (best > 0 && bestD <= beatMs / 2 + 1) dropCuts.add(best);
  }
  // Restraint (v3.1, user: "breaking mix of transitions"): with a palette, most cuts are clean cuts on
  // the beat, as in professional and social edits. A transition is used only where the edit changes
  // section, at a music drop, into the hero or closing scene, or on every 4th cut of a long run, and
  // never within 1.5 s of the previous one (drops excepted).
  const structural = new Set<number>();
  {
    let lastAt = -Infinity, run = 0;
    for (let k = 1; k < instances.length; k++) {
      const prev = instances[k - 1].def, cur = instances[k].def;
      run = cur.id === prev.id ? run + 1 : 0;
      const key = dropCuts.has(k) || cur.id !== prev.id || cur.role === "hero" || cur.role === "closer" || (run > 0 && run % 4 === 0);
      if (key && (dropCuts.has(k) || bounds[k] - lastAt >= 1500)) { structural.add(k); lastAt = bounds[k]; }
    }
  }
  const transBeats = (ins: Instance, k: number) => ins.def.transitionIn?.beats ?? (t.transitionPalette ? (structural.has(k) ? (ins.def.beats <= 2 ? 0.5 : 0.75) : 0) : 0);
  const halfT = instances.map((ins, k) => {
    if (k === 0 || !transBeats(ins, k)) return 0;
    const want = Math.round((beatTime(transBeats(ins, k)) - beatTime(0)) / 2);
    // never longer than a third of either neighbouring scene (short scenes in short edits)
    return Math.max(0, Math.min(want, Math.floor((bounds[k] - bounds[k - 1]) / 3), Math.floor((bounds[k + 1] - bounds[k]) / 3)));
  });
  // each clip covers its scene plus half of each transition it takes part in
  const clipStart = (k: number) => Math.max(0, bounds[k] - halfT[k]);
  const clipEnd = (k: number) => Math.min(total, bounds[k + 1] + (k + 1 < instances.length ? halfT[k + 1] : 0));

  // ---- assignment, most important scenes first
  const order = instances.map((_, k) => k).sort((a, b) => ROLE_PRIORITY[instances[a].def.role] - ROLE_PRIORITY[instances[b].def.role] || a - b);
  const assigned: (AdaptMedia | null)[] = instances.map(() => null);
  const scores: number[] = instances.map(() => 0);
  const used = new Map<string, number>();
  const byId = new Map(media.map((m) => [m.id, m]));
  // pinned scenes first: their media is taken before any other scene chooses
  instances.forEach((ins, k) => {
    const pin = opts.pins?.[ins.instanceId];
    if (pin && byId.has(pin)) { assigned[k] = byId.get(pin)!; used.set(pin, (used.get(pin) ?? 0) + 1); }
  });
  for (const k of order) {
    const ins = instances[k];
    if (assigned[k]) continue;
    const need = (clipEnd(k) - clipStart(k)) * averageSpeed(ins.def.speed ?? 1);
    let best: AdaptMedia | null = null, bestScore = -Infinity;
    for (const m of media) {
      const uses = used.get(m.id) ?? 0;
      const neighbour = assigned[k - 1]?.id === m.id || assigned[k + 1]?.id === m.id;
      // the seeded jitter is what makes "regenerate" give a visibly different (still sensible) edit
      const s = scoreFor(ins.def.want, m, out, need) - uses * 60 - (neighbour ? 80 : 0) + jitter(seed, ins.instanceId, m.id) * 18;
      if (s > bestScore) { bestScore = s; best = m; }
    }
    assigned[k] = best;
    scores[k] = Math.round(bestScore);
    used.set(best!.id, (used.get(best!.id) ?? 0) + 1);
  }

  // the user's own order: the middle scenes take their media in list order (a story told in sequence)
  if (opts.keepOrder) {
    const rank = new Map(media.map((m, i) => [m.id, i]));
    const mid = instances.map((_, k) => k).filter((k) => !["opener", "hero", "closer"].includes(instances[k].def.role) && !opts.pins?.[instances[k].instanceId]);
    const sorted = mid.map((k) => assigned[k]!).sort((x, y) => rank.get(x.id)! - rank.get(y.id)!);
    mid.forEach((k, i) => { assigned[k] = sorted[i]; });
  }

  // ---- build the timeline
  const tl = createEmptyTimeline(out.aspect, out.fps);
  tl.output = { ...out };
  tl.template = { id: t.id, version: t.version };
  if (target !== undefined) tl.targetDurationMs = target;
  const main = tl.tracks[0];
  const plan: ScenePlan[] = [];
  const windowsUsed = new Map<string, Set<number>>();
  const eraFx = opts.era ? ERA_LOOKS[opts.era] : null;
  // an era look replaces the template's own era and camera-feel effects
  const keepGlobal = (t.globalEffects ?? []).filter((e) => !eraFx || !ERA_EFFECTS.has(e.type));
  const shared: EffectRef[] = [{ type: t.grade.type, params: withDefaults(t.grade.type, t.grade.params) }, ...keepGlobal.map((e) => ({ type: e.type, params: withDefaults(e.type, e.params) })),
    ...(eraFx?.effects ?? []).map((e) => ({ type: e.type, params: withDefaults(e.type, e.params) }))];
  const enhanceStrength = (t.enhanceStrength ?? 1) * (eraFx?.enhance ?? 1);
  let flip = false;
  const usedTransitions: string[] = [];

  instances.forEach((ins, k) => {
    const m = assigned[k]!;
    tl.assets[m.id] = { id: m.id, kind: m.kind, name: m.name, width: m.width, height: m.height, durationMs: m.durationMs, hasAudio: m.hasAudio };
    const startMs = clipStart(k), durationMs = clipEnd(k) - startMs;
    let speed: Speed = ins.def.speed ?? 1;
    let inMs = 0;
    if (m.kind === "video") {
      let span = durationMs * averageSpeed(speed);
      if (span > m.durationMs) {
        // too short for the scene: slow it down to fit (never below 0.4×); past that the
        // renderer holds the last frame rather than showing black
        const factor = Math.max(0.4, m.durationMs / span);
        speed = scaleSpeed(speed, factor);
        span = durationMs * averageSpeed(speed);
      }
      const seen = windowsUsed.get(m.id) ?? new Set<number>();
      inMs = chooseWindow(m, Math.min(span, m.durationMs), seen);
      seen.add(inMs);
      windowsUsed.set(m.id, seen);
    }
    let motion = ins.def.motion;
    if (motion === "follow") { motion = followMotion(m.width / Math.max(1, m.height), out.width / out.height, flip); flip = !flip; }
    const focal = m.analysis ? { x: m.analysis.focal.x, y: m.analysis.focal.y } : { x: 0.5, y: 0.5 };
    const clip: Clip = {
      id: `c${k + 1}`, assetId: m.id, startMs, durationMs, source: { inMs, speed }, fit: "cover", focal,
      keyframes: limitMotion(structuredClone(MOTIONS[motion] ?? {}), durationMs, ins.def.role === "hero" || ins.def.role === "opener" || dropCuts.has(k)),
      effects: [...shared, ...(ins.def.effects ?? []).map((e) => ({ type: e.type, params: withDefaults(e.type, e.params) })),
        ...(m.kind === "image" ? (t.imageEffects ?? []).map((e) => ({ type: e.type, params: withDefaults(e.type, e.params) })) : []),
        // auto-enhance + a filter matched to the picture's mood (from its analysis), under the template's grade
        ...(m.analysis?.tone ? [enhanceEffect(m.analysis.tone, m.analysis.mood ?? moodOf(m.analysis.tone, m.analysis.category, m.analysis.faces.count), enhanceStrength)] : [])],
      sceneId: ins.instanceId,
    };
    if (["punchZoom", "shakeHit", "pushInFast", "spinIn"].includes(motion)) clip.effects = clip.effects.filter((e) => e.type !== "beatPulse");
    main.clips.push(clip);
    let transitionIn: ScenePlan["transitionIn"];
    if (k > 0 && (ins.def.transitionIn || (t.transitionPalette && structural.has(k))) && halfT[k] > 0) {
      let type = t.transitionPalette ? pickTransition(t.transitionPalette, ins.def, main.clips[k - 1], clip, m, assigned[k - 1]!, usedTransitions, seed, k) : ins.def.transitionIn!.type;
      // on a beat drop: the biggest transition the template has (speed ramp or flash first)
      if (dropCuts.has(k)) {
        const impact = t.transitionPalette?.impact ?? [];
        type = ["velocity", "flash", "cinematicZoom", "zoomPunch"].find((x) => impact.includes(x) && x !== usedTransitions[usedTransitions.length - 1]) ?? (usedTransitions[usedTransitions.length - 1] === "flash" ? "zoomPunch" : "flash");
      }
      usedTransitions.push(type);
      const params = { ...withDefaults(type, type === ins.def.transitionIn?.type ? ins.def.transitionIn.params : {}) };
      // swipes and speed ramps follow the outgoing shot's camera move
      if ("direction" in params) params.direction = directionOf(main.clips[k - 1]) ?? params.direction;
      const x: Transition = {
        id: `x${k}`, trackId: main.id, fromClipId: `c${k}`, toClipId: clip.id, type,
        durationMs: halfT[k] * 2, params,
      };
      tl.transitions.push(x);
      transitionIn = { type: x.type, durationMs: x.durationMs };
    }
    plan.push({
      instanceId: ins.instanceId, sceneId: ins.def.id, role: ins.def.role, mediaId: m.id, clipId: clip.id, startMs, durationMs, inMs, speed, motion,
      transitionIn, reused: (used.get(m.id) ?? 0) > 1, pinned: !!opts.pins?.[ins.instanceId], score: scores[k],
    });
  });

  // ---- text: title over the opener, outro over the closer, captions/chapters over marked scenes
  const texts: Clip[] = [];
  const idx = { caption: 0, chapter: 0 };
  const captions = (opts.captions ?? []).filter((c) => c.trim());
  const chapters = (opts.chapters ?? []).filter((c) => c.trim());
  instances.forEach((ins, k) => {
    const td = ins.def.text;
    if (!td) return;
    const content = td.slot === "title" ? opts.title : td.slot === "outro" ? opts.outro
      : td.slot === "chapter" && chapters.length ? chapters[idx.chapter++ % chapters.length]
        : (td.slot === "caption" || td.slot === "chapter") && captions.length ? captions[idx.caption++ % captions.length] : undefined;
    if (!content?.trim()) return;
    // text enters on the beat after the cut and leaves a little before the next one
    const s = bounds[k] + Math.round(beatMs * (td.slot === "title" ? 0.5 : 0.25)), e = bounds[k + 1] - Math.round(beatMs * 0.25);
    if (e - s < 400) return;
    texts.push({
      id: `t${texts.length + 1}`, startMs: s, durationMs: e - s, source: { inMs: 0, speed: 1 }, fit: "contain", focal: { x: 0.5, y: 0.5 },
      keyframes: {}, effects: [], sceneId: ins.instanceId,
      text: { content: content.trim(), style: td.style, animation: td.animation, ...(td.layout ? { layout: td.layout } : {}), ...(td.sub ? { sub: td.sub } : {}) },
    });
  });
  if (texts.length) tl.tracks.push({ id: "text", kind: "text", clips: texts });

  // ---- camcorder on-screen text (retro tape looks): PLAY mark at the start, a date stamp throughout
  if (t.osd || opts.era === "retro") {
    const clipOf = (id: string, startMs: number, durationMs: number, content: string, x: number, y: number, align: "left" | "right"): Clip => ({
      id, startMs, durationMs, source: { inMs: 0, speed: 1 }, fit: "contain", focal: { x: 0.5, y: 0.5 }, keyframes: {}, effects: [],
      text: { content, style: "osd", animation: "fade", styleDef: { x, y, align } },
    });
    const d = opts.today ?? new Date();
    const stamp = `${d.toLocaleString("en", { month: "short" }).toUpperCase()} ${String(d.getDate()).padStart(2, " ")} ${d.getFullYear()}`;
    tl.tracks.push({ id: "osd", kind: "text", clips: [
      clipOf("osd1", 0, Math.min(3000, total), "▶ PLAY", 0.07, 0.07, "left"),
      clipOf("osd2", 0, total, stamp, 0.93, 0.93, "right"),
    ] });
  }

  // ---- generated overlays (particles, bokeh, flares…) over marked scenes
  const fx: Clip[] = [];
  instances.forEach((ins, k) => {
    const ov = ins.def.overlay;
    if (!ov) return;
    fx.push({ id: `g${fx.length + 1}`, startMs: bounds[k], durationMs: bounds[k + 1] - bounds[k], source: { inMs: 0, speed: 1 }, fit: "cover", focal: { x: 0.5, y: 0.5 }, keyframes: {}, effects: [], sceneId: ins.instanceId,
      generator: { type: ov.type, params: { amount: ov.amount ?? 0.6 } } });
  });
  if (fx.length) tl.tracks.push({ id: "fx", kind: "overlay", clips: fx });

  return { timeline: tl, plan, durationMs: total };
}

/** The per-clip "enhance" effect: staged auto-enhance + the mood filter for this picture. */
export function enhanceEffect(tone: Tone, mood: Mood, strength = 1): EffectRef {
  const e = enhanceFor(tone, mood, strength);
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { type: "enhance", params: { exp: r(e.exp), black: r(e.black), white: r(e.white), wbR: r(e.wbR), wbG: r(e.wbG), wbB: r(e.wbB), vib: r(e.vib), lift: r(e.lift), moodAmt: r(e.moodAmt), mood } };
}

/** v3 era looks: vintage film, retro tape (1980s-2000s), modern clean, futuristic hologram. */
export type Era = "vintage" | "retro" | "modern" | "futuristic";
export const ERA_LABELS: Record<Era, string> = { vintage: "Vintage film", retro: "Retro tape (80s-2000s)", modern: "Modern clean", futuristic: "Futuristic" };
const ERA_EFFECTS = new Set(["film", "vhs", "holo", "vintage", "handheld", "beatPulse"]);
const ERA_LOOKS: Record<Era, { effects: EffectRef[]; enhance: number }> = {
  vintage: { effects: [{ type: "film", params: { amount: 0.85 } }, { type: "handheld", params: { amount: 0.55 } }], enhance: 0.65 },
  retro: { effects: [{ type: "vhs", params: { amount: 0.95 } }, { type: "handheld", params: { amount: 0.85 } }], enhance: 0.6 },
  modern: { effects: [{ type: "beatPulse", params: { amount: 0.5 } }, { type: "handheld", params: { amount: 0.15 } }], enhance: 1 },
  futuristic: { effects: [{ type: "holo", params: { amount: 0.65 } }, { type: "beatPulse", params: { amount: 0.35 } }, { type: "handheld", params: { amount: 0.15 } }], enhance: 0.9 },
};

/**
 * Camera speed limit (v3.1, user: "breaking"): preset moves are defined per clip, so on a short clip
 * they moved far too fast and read as a lurch. Each property's change is capped per second (zoom
 * 0.22/s, pan 0.07/s, roll 8°/s; 1.25x for intentional punches on hero, opening and drop cuts) by
 * pulling its keyframes toward the move's final value, so the framing where the clip ends is kept.
 */
/** peak speed of each easing curve relative to its average speed */
const EASE_PEAK: Record<string, number> = { linear: 1, glide: 1.17, easeInOut: 1.5, easeIn: 3, easeOut: 3, easeInExpo: 6.9, easeOutExpo: 6.9, easeOutBack: 3.2, step: 1 };

export function limitMotion(k: Keyframes, durationMs: number, punch: boolean): Keyframes {
  const sec = Math.max(0.2, durationMs / 1000);
  const vmax: Record<string, number> = { scale: 0.22, x: 0.07, y: 0.07, rotation: 8, rotationY: 14 };
  const out: Keyframes = { ...k };
  for (const prop of Object.keys(vmax) as (keyof Keyframes)[]) {
    const list = k[prop];
    if (!list || list.length < 2) continue;
    // the PEAK speed counts, not the average: an ease-in move is 3x faster at its end than on average
    let worst = 0;
    for (let i = 1; i < list.length; i++) worst = Math.max(worst, (Math.abs(list[i].v - list[i - 1].v) / Math.max(0.05, (list[i].t - list[i - 1].t) * sec)) * (EASE_PEAK[list[i].ease ?? "linear"] ?? 1));
    const cap = vmax[prop] * (punch ? 1.25 : 1);
    if (worst <= cap) continue;
    const f = cap / worst, end = list[list.length - 1].v;
    out[prop] = list.map((p) => ({ ...p, v: Math.round((end + (p.v - end) * f) * 1000) / 1000 }));
  }
  return out;
}
