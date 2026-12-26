/**
 * Template definition: an edit without media. Scenes are measured in music beats so the whole
 * edit follows the song; the adaptation engine (adapt/adapt.ts) fills scenes with the user's media.
 * See docs/TEMPLATE_ENGINE.md.
 */
import type { EffectRef, GeneratorSpec, Speed, TextLayout } from "../schema/timeline";
import { checkEffect } from "../effects/catalog";
import { MOTIONS } from "./motion";
import { STYLES } from "../render/text";

export interface MediaWant {
  kind?: "video" | "image" | "any";
  motion?: "low" | "high" | "any";
  subject?: "face" | "any";
  /** "best" = pick the highest-quality media still available */
  quality?: "best" | "any";
}

export interface SceneDef {
  id: string;
  /** what the scene does in the story; used for ordering and labels */
  role: "opener" | "build" | "burst" | "hero" | "montage" | "closer";
  /** length in beats */
  beats: number;
  /** a repeating scene is used [min, max] times, more when there is more media */
  repeat?: [number, number];
  want: MediaWant;
  /** a MOTIONS name, or "follow" to pan/tilt along the media's shape */
  motion: string;
  speed?: Speed;
  /** how this scene comes in from the previous one */
  transitionIn?: { type: string; beats: number; params?: Record<string, number | string | boolean> };
  effects?: EffectRef[];
  /**
   * text over this scene: title/outro from the user's words, caption/chapter from the generated
   * ideas (editable). `style` is any text style (render/text.ts STYLES), `layout` its placement.
   */
  text?: { slot: "title" | "subtitle" | "outro" | "caption" | "chapter"; animation: string; style: string; layout?: TextLayout; sub?: string };
  /** a generated overlay (particles, bokeh, flare…) over this scene */
  overlay?: { type: GeneratorSpec["type"]; amount?: number };
}

export interface TemplateDef {
  id: string;
  version: number;
  name: string;
  description: string;
  categories: string[];
  /** tempo used before the music engine (phase 6) supplies real beats */
  bpm: number;
  grade: EffectRef;
  /** effects on every clip (grain, bars…) */
  globalEffects?: EffectRef[];
  scenes: SceneDef[];
  /** accent colour for previews */
  accent: string;
  /**
   * v2 mixed transitions: cuts draw from this palette (never the same twice in a row, every one
   * used before any repeats, impactful ones into hero moments). A scene's own transitionIn is
   * used only when the template has no palette.
   */
  transitionPalette?: { calm: string[]; impact: string[] };
  /** v2: "flagship" templates are hand-built to the full quality standard; "basic" ones are generated */
  tier?: "flagship" | "basic";
  /** camcorder on-screen text: "▶ PLAY" top-left at the start and a date stamp bottom-right throughout */
  osd?: boolean;
  /** v3: how strongly pictures are auto-enhanced and mood-filtered (0..1, default 1; era looks lower it) */
  enhanceStrength?: number;
  /** effects on photos only (2.5D depth, subject shadow…) */
  imageEffects?: EffectRef[];
  /** shapes the template is designed for (all four work; these are the recommended ones) */
  aspects?: string[];
  /** human labels for the template card */
  typography?: string;
  musicStyle?: string;
}

/** Problems in a template definition (empty = valid). */
export function validateTemplate(t: TemplateDef): string[] {
  const errs: string[] = [];
  if (!t.id || !t.name) errs.push("template needs an id and a name");
  if (!(t.bpm >= 50 && t.bpm <= 200)) errs.push(`${t.id}: bpm must be 50..200`);
  if (!t.scenes.length) errs.push(`${t.id}: no scenes`);
  errs.push(...checkEffect(t.grade.type, t.grade.params).map((e) => `${t.id}: ${e}`));
  for (const e of t.globalEffects ?? []) errs.push(...checkEffect(e.type, e.params).map((x) => `${t.id}: ${x}`));
  const ids = new Set<string>();
  for (const s of t.scenes) {
    const at = `${t.id}/${s.id}`;
    if (ids.has(s.id)) errs.push(`${at}: duplicate scene id`);
    ids.add(s.id);
    if (!(s.beats > 0)) errs.push(`${at}: beats must be > 0`);
    if (s.repeat && !(s.repeat[0] >= 1 && s.repeat[1] >= s.repeat[0])) errs.push(`${at}: bad repeat range`);
    if (s.motion !== "follow" && !(s.motion in MOTIONS)) errs.push(`${at}: unknown motion "${s.motion}"`);
    if (s.transitionIn) {
      errs.push(...checkEffect(s.transitionIn.type, s.transitionIn.params).map((e) => `${at}: ${e}`));
      if (!(s.transitionIn.beats > 0 && s.transitionIn.beats <= s.beats)) errs.push(`${at}: transition must be shorter than the scene`);
    }
    for (const e of s.effects ?? []) errs.push(...checkEffect(e.type, e.params).map((x) => `${at}: ${x}`));
    if (s.text && !(s.text.style in STYLES)) errs.push(`${at}: unknown text style "${s.text.style}"`);
  }
  for (const e of t.imageEffects ?? []) errs.push(...checkEffect(e.type, e.params).map((x) => `${t.id}: ${x}`));
  for (const tr of [...(t.transitionPalette?.calm ?? []), ...(t.transitionPalette?.impact ?? [])]) {
    errs.push(...checkEffect(tr).map((x) => `${t.id}: palette: ${x}`));
  }
  for (const s of t.scenes) {
    const at = `${t.id}/${s.id}`;
    if (s.text) errs.push(...checkEffect(s.text.animation).map((e) => `${at}: ${e}`));
  }
  return errs;
}
