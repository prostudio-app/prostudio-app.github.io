/**
 * The effect library's catalogue: every transition, clip effect and colour grade a template may
 * name, with its parameters and defaults. Templates reference these names only, never code, so the
 * web renderer (phase 5) and future mobile renderers implement the same list.
 */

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
  // colour grades
  { name: "grade", kind: "grade", label: "Colour grade", params: {
    look: { options: ["natural", "tealOrange", "warmFilm", "vivid", "crisp", "moody", "pastel", "mono"], default: "natural" },
    amount: { min: 0, max: 1, default: 1 },
  } },
  // text animations
  { name: "textRiseBlur", kind: "text", label: "Rise with blur", params: {} },
  { name: "textTypewriter", kind: "text", label: "Typewriter", params: {} },
  { name: "textTrackIn", kind: "text", label: "Letter-spacing track in", params: {} },
  { name: "textPop", kind: "text", label: "Pop", params: {} },
  { name: "textSlideMask", kind: "text", label: "Slide out of a mask", params: {} },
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
