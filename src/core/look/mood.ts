/**
 * Mood-based photo filtering. Two layers, applied per clip before the template's own grade:
 *  1. auto-enhance, in the order good auto-enhance pipelines use (exposure → white balance →
 *     levels → vibrance → shadow lift), so every picture starts well exposed and neutral;
 *  2. a mood look chosen from what the picture is (golden light, night, neon, airy, moody, lush,
 *     cool, food, portrait, natural) that deepens its own atmosphere instead of fighting it.
 * Golden-hour and night pictures keep their colour cast (white balance would kill the mood), and
 * skin is protected from over-saturation in the shader.
 */
import type { Tone } from "../analysis/stats";

export type Mood = "golden" | "night" | "neon" | "airy" | "moody" | "lush" | "cool" | "food" | "portrait" | "natural";

export const MOOD_LABELS: Record<Mood, string> = {
  golden: "Golden light", night: "Night", neon: "Neon night", airy: "Bright & airy", moody: "Moody", lush: "Lush green",
  cool: "Cool blue", food: "Food", portrait: "Portrait", natural: "Natural",
};

export function moodOf(t: Tone, category: string, faces: number): Mood {
  const warmth = t.r - t.b, green = t.g - (t.r + t.b) / 2;
  if (t.mid < 0.22) return t.sat > 0.45 ? "neon" : "night";
  if (category === "food") return "food";
  // people first (skin is protected); a portrait counts as golden only in strongly warm light
  if (faces > 0) return warmth > 0.15 && t.mid < 0.62 ? "golden" : "portrait";
  if (warmth > 0.08 && t.mid < 0.62) return "golden";
  if (green > 0.04 && t.sat > 0.25) return "lush";
  if (t.mid > 0.62 && t.hi - t.lo < 0.75) return "airy";
  if (warmth < -0.05) return "cool";
  if (t.sat < 0.18 && t.mid < 0.45) return "moody";
  return "natural";
}

/** Parameters of the "enhance" effect (all neutral = no change). */
export interface Enhance {
  /** exposure in stops */
  exp: number;
  /** levels: input black and white points (0..1) */
  black: number; white: number;
  /** white-balance gains */
  wbR: number; wbG: number; wbB: number;
  /** vibrance (skin-protected in the shader), -1..1 */
  vib: number;
  /** shadow lift 0..0.3 */
  lift: number;
  /** mood look strength 0..1 */
  moodAmt: number;
}

export const NEUTRAL: Enhance = { exp: 0, black: 0, white: 1, wbR: 1, wbG: 1, wbB: 1, vib: 0, lift: 0, moodAmt: 0 };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function enhanceFor(t: Tone, mood: Mood, strength = 1): Enhance {
  const s = clamp(strength, 0, 1);
  // 1. exposure toward a mid-grey of ~0.46 (gentle, at most ±0.8 stop); night and moody stay darker
  const target = mood === "night" || mood === "neon" ? 0.3 : mood === "moody" ? 0.38 : mood === "airy" ? 0.58 : 0.46;
  const exp = clamp(Math.log2(target / Math.max(0.04, t.mid)) * 0.6, -0.8, 0.8) * s;
  // 2. white balance: partial grey-world, skipped where the colour cast IS the mood
  const keepCast = mood === "golden" || mood === "night" || mood === "neon";
  const avg = (t.r + t.g + t.b) / 3 || 0.5;
  const gain = (c: number) => (keepCast ? 1 : 1 + clamp(avg / Math.max(0.05, c) - 1, -0.15, 0.15) * 0.6 * s);
  // 3. levels: stretch the tonal range a little (never clip more than the 2 % / 98 % points)
  const black = clamp(t.lo * 0.6, 0, 0.12) * s, white = 1 - clamp((1 - t.hi) * 0.6, 0, 0.15) * s;
  // 4. vibrance: dull pictures get more, already-colourful ones none
  const vib = clamp((0.42 - t.sat) * 1.2, -0.2, 0.45) * s;
  // 5. shadow lift for deep, crushed shadows (not for night shots)
  const lift = mood === "night" || mood === "neon" || mood === "moody" ? 0 : clamp((0.06 - t.lo) * 1.5, 0, 0.08) * s;
  const z = (v: number) => (v === 0 ? 0 : v); // no negative zeros
  return { exp: z(exp), black: z(black), white: z(white), wbR: z(gain(t.r)), wbG: z(gain(t.g)), wbB: z(gain(t.b)), vib: z(vib), lift: z(lift), moodAmt: z(0.7 * s) };
}

/** The mood looks: shadow tint, highlight tint (split toning), saturation and contrast. */
export const MOOD_LOOKS: Record<Mood, { shadow: [number, number, number]; high: [number, number, number]; sat: number; contrast: number }> = {
  golden: { shadow: [0.06, 0.02, -0.03], high: [0.08, 0.04, -0.04], sat: 1.08, contrast: 1.06 },
  night: { shadow: [-0.02, 0.01, 0.06], high: [0.02, 0.02, 0.05], sat: 0.95, contrast: 1.1 },
  neon: { shadow: [0.03, -0.02, 0.07], high: [0.04, 0.0, 0.06], sat: 1.15, contrast: 1.12 },
  airy: { shadow: [0.03, 0.03, 0.04], high: [0.02, 0.02, 0.0], sat: 0.95, contrast: 0.94 },
  moody: { shadow: [-0.02, 0.0, 0.03], high: [0.02, 0.01, -0.01], sat: 0.85, contrast: 1.12 },
  lush: { shadow: [-0.01, 0.03, 0.0], high: [0.02, 0.03, -0.02], sat: 1.1, contrast: 1.05 },
  cool: { shadow: [-0.02, 0.01, 0.05], high: [0.0, 0.01, 0.03], sat: 1.0, contrast: 1.05 },
  food: { shadow: [0.03, 0.01, -0.02], high: [0.05, 0.03, -0.02], sat: 1.12, contrast: 1.06 },
  portrait: { shadow: [0.02, 0.0, 0.01], high: [0.03, 0.02, 0.0], sat: 0.98, contrast: 1.02 },
  natural: { shadow: [0.0, 0.0, 0.01], high: [0.01, 0.01, 0.0], sat: 1.03, contrast: 1.04 },
};

export const MOODS = Object.keys(MOOD_LOOKS) as Mood[];
