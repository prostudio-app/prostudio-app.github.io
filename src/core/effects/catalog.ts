/**
 * The effect library's catalogue: every transition, clip effect and colour grade a template may
 * name, with its parameters and defaults. Templates reference these names only, never code, so the
 * web renderer (phase 5) and future mobile renderers implement the same list.
 */

import { ANIMATION_NAMES } from "../render/text";

const TEXT_LABELS: Record<string, string> = { textRiseBlur: "Rise with blur", textTypewriter: "Typewriter", textTrackIn: "Letter-spacing track in", textPop: "Pop", textSlideMask: "Slide out of a mask" };

export type ParamSpec = { min: number; max: number; default: number } | { options: string[]; default: string };

export interface EffectSpec {
  name: string;
  kind: "transition" | "effect" | "grade" | "text";
  label: string;
  params: Record<string, ParamSpec>;
}

const dir = { options: ["left", "right", "up", "down"], default: "left" } as const;

export const EFFECTS: Record<string, EffectSpec> = Object.fromEntries(([
  // transitions (between two clips)
  { name: "cut", kind: "transition", label: "Hard cut", params: {} },
  { name: "crossDissolve", kind: "transition", label: "Cross-dissolve", params: {} },
  { name: "blurDissolve", kind: "transition", label: "Blur dissolve", params: { blur: { min: 0, max: 1, default: 0.6 } } },
  { name: "whipPan", kind: "transition", label: "Whip pan", params: { direction: dir, blur: { min: 0, max: 1, default: 0.8 } } },
  { name: "zoomPunch", kind: "transition", label: "Zoom punch", params: { amount: { min: 0, max: 1, default: 0.5 } } },
  { name: "flash", kind: "transition", label: "Flash", params: { intensity: { min: 0, max: 1, default: 0.9 } } },
  { name: "glitch", kind: "transition", label: "Glitch / RGB split", params: { amount: { min: 0, max: 1, default: 0.7 } } },
  { name: "lightLeak", kind: "transition", label: "Light leak", params: { hue: { min: 0, max: 360, default: 30 } } },
  { name: "filmBurn", kind: "transition", label: "Film burn", params: { amount: { min: 0, max: 1, default: 0.8 } } },
  { name: "spin", kind: "transition", label: "Spin", params: { turns: { min: 0.25, max: 2, default: 0.5 } } },
  { name: "cube3d", kind: "transition", label: "3D cube rotation", params: { direction: dir } },
  { name: "maskWipe", kind: "transition", label: "Mask wipe", params: { direction: dir, softness: { min: 0, max: 1, default: 0.15 } } },
  { name: "circleReveal", kind: "transition", label: "Circle reveal", params: { softness: { min: 0, max: 1, default: 0.1 } } },
  { name: "slide", kind: "transition", label: "Slide / push", params: { direction: dir } },
  { name: "dipToBlack", kind: "transition", label: "Dip to black", params: {} },
  { name: "cinematicZoom", kind: "transition", label: "Cinematic zoom-through", params: { amount: { min: 0, max: 1, default: 0.8 } } },
  { name: "swipe", kind: "transition", label: "Swipe", params: { direction: dir, amount: { min: 0, max: 1, default: 0.7 } } },
  { name: "matchCut", kind: "transition", label: "Match cut", params: { amount: { min: 0, max: 1, default: 0.6 } } },
  { name: "splitReveal", kind: "transition", label: "Split-screen reveal", params: { panes: { min: 2, max: 5, default: 3 } } },
  { name: "velocity", kind: "transition", label: "Speed-ramp (velocity)", params: { direction: dir, amount: { min: 0, max: 1, default: 0.9 } } },
  // clip effects
  { name: "motionBlur", kind: "effect", label: "Motion blur", params: { amount: { min: 0, max: 1, default: 0.5 } } },
  { name: "directionalBlur", kind: "effect", label: "Directional blur", params: { angle: { min: 0, max: 180, default: 0 }, amount: { min: 0, max: 1, default: 0.4 } } },
  { name: "rgbSplit", kind: "effect", label: "RGB split", params: { amount: { min: 0, max: 1, default: 0.3 } } },
  { name: "filmGrain", kind: "effect", label: "Film grain", params: { amount: { min: 0, max: 1, default: 0.25 } } },
  { name: "vignette", kind: "effect", label: "Vignette", params: { amount: { min: 0, max: 1, default: 0.4 } } },
  { name: "letterbox", kind: "effect", label: "Cinema bars", params: { ratio: { min: 1.5, max: 2.76, default: 2.39 } } },
  { name: "lightLeakOverlay", kind: "effect", label: "Light leak overlay", params: { hue: { min: 0, max: 360, default: 30 }, amount: { min: 0, max: 1, default: 0.35 } } },
  { name: "splitScreen", kind: "effect", label: "Split screen", params: { panes: { min: 2, max: 3, default: 2 } } },
  { name: "parallax", kind: "effect", label: "Parallax layers", params: { depth: { min: 0, max: 1, default: 0.5 } } },
  { name: "parallax3d", kind: "effect", label: "2.5D depth parallax", params: { depth: { min: 0, max: 1, default: 0.6 } } },
  { name: "bgBlur", kind: "effect", label: "Background blur", params: { amount: { min: 0, max: 1, default: 0.6 } } },
  { name: "depthFog", kind: "effect", label: "Depth (background fades)", params: { amount: { min: 0, max: 1, default: 0.5 } } },
  { name: "subjectShadow", kind: "effect", label: "Dynamic shadow", params: { amount: { min: 0, max: 1, default: 0.6 } } },
  { name: "glow", kind: "effect", label: "Cinematic glow", params: { amount: { min: 0, max: 1, default: 0.5 } } },
  { name: "lensFlare", kind: "effect", label: "Lens flare", params: { amount: { min: 0, max: 1, default: 0.6 }, hue: { min: 0, max: 360, default: 35 } } },
  { name: "particles", kind: "effect", label: "Particles", params: { amount: { min: 0, max: 1, default: 0.5 }, hue: { min: 0, max: 360, default: 45 } } },
  { name: "bokeh", kind: "effect", label: "Bokeh lights", params: { amount: { min: 0, max: 1, default: 0.5 }, hue: { min: 0, max: 360, default: 30 } } },
  { name: "dust", kind: "effect", label: "Film dust & scratches", params: { amount: { min: 0, max: 1, default: 0.5 } } },
  { name: "vintage", kind: "effect", label: "Vintage film", params: { amount: { min: 0, max: 1, default: 0.7 } } },
  { name: "freeze", kind: "effect", label: "Freeze frame", params: { at: { min: 0.1, max: 0.9, default: 0.55 } } },
  // colour grades
  { name: "grade", kind: "grade", label: "Colour grade", params: {
    look: { options: ["natural", "tealOrange", "warmFilm", "vivid", "crisp", "moody", "pastel", "mono"], default: "natural" },
    amount: { min: 0, max: 1, default: 1 },
  } },
  // v3 motion feel and era looks
  { name: "handheld", kind: "effect", label: "Handheld camera", params: { amount: { min: 0, max: 1, default: 0.5 } } },
  { name: "beatPulse", kind: "effect", label: "Beat pulse", params: { amount: { min: 0, max: 1, default: 0.6 } } },
  { name: "film", kind: "effect", label: "Film (Super 8 / 35 mm)", params: { amount: { min: 0, max: 1, default: 0.8 } } },
  { name: "vhs", kind: "effect", label: "VHS / camcorder", params: { amount: { min: 0, max: 1, default: 0.8 } } },
  { name: "holo", kind: "effect", label: "Hologram (future)", params: { amount: { min: 0, max: 1, default: 0.7 } } },
  // per-picture auto-enhance + mood filter (added by the engine from each picture's analysis)
  { name: "enhance", kind: "effect", label: "Auto enhance + mood filter", params: {
    exp: { min: -1, max: 1, default: 0 }, black: { min: 0, max: 0.3, default: 0 }, white: { min: 0.7, max: 1, default: 1 },
    wbR: { min: 0.7, max: 1.3, default: 1 }, wbG: { min: 0.7, max: 1.3, default: 1 }, wbB: { min: 0.7, max: 1.3, default: 1 },
    vib: { min: -0.5, max: 0.6, default: 0 }, lift: { min: 0, max: 0.3, default: 0 }, moodAmt: { min: 0, max: 1, default: 0.7 },
    mood: { options: ["golden", "night", "neon", "airy", "moody", "lush", "cool", "food", "portrait", "natural"], default: "natural" },
  } },
  // text animations
  ...ANIMATION_NAMES.map((name) => ({ name, kind: "text" as const, label: TEXT_LABELS[name] ?? name.replace(/^text/, "").replace(/([A-Z])/g, " $1").trim().replace(/^./, (c) => c.toUpperCase()), params: {} })),
] as EffectSpec[]).map((e) => [e.name, e]));

/** Fill in defaults and check names/values. Returns the problems found (empty = valid). */
export function checkEffect(name: string, params: Record<string, unknown> = {}): string[] {
  const spec = EFFECTS[name];
  if (!spec) return [`unknown effect "${name}"`];
  const errs: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    const p = spec.params[k];
    if (!p) { errs.push(`${name}: unknown parameter "${k}"`); continue; }
    if ("options" in p ? !p.options.includes(String(v)) : typeof v !== "number" || v < p.min || v > p.max) errs.push(`${name}: bad value for "${k}"`);
  }
  return errs;
}

export function withDefaults(name: string, params: Record<string, number | string | boolean> = {}): Record<string, number | string | boolean> {
  const spec = EFFECTS[name];
  const out: Record<string, number | string | boolean> = {};
  if (spec) for (const [k, p] of Object.entries(spec.params)) out[k] = p.default;
  return { ...out, ...params };
}
