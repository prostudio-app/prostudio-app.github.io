/**
 * Typography engine: animated text drawn with Canvas 2D on a transparent layer above the video.
 *
 * - FONTS: free-licence families bundled with the app.
 * - STYLES: named looks a template picks ("bold", "serif", "neonCity"…), each a full TextStyle.
 * - ANIMATIONS: ~40 presets. Most are data: what animates (line, word or letter), from where
 *   (offset, scale, rotation, blur, opacity), easing and stagger. A few draw specially
 *   (typewriter, handwritten, neon flicker, glitch, block reveal, kinetic).
 * - LAYOUTS: title, subtitle, lower third, callout, social sticker, caption.
 * Every style field can be overridden per clip (font, size, colour, gradient, position,
 * alignment, background, shadow, outline, effect).
 */
import type { Clip, TextLayout, TextStyle } from "../schema/timeline";
import { EASE } from "./timeline-math";

export const FONTS: Record<string, { family: string; weight: number }> = {
  Manrope: { family: "Manrope", weight: 800 },
  "Bebas Neue": { family: "Bebas Neue", weight: 400 },
  Anton: { family: "Anton", weight: 400 },
  "Playfair Display": { family: "Playfair Display", weight: 700 },
  Pacifico: { family: "Pacifico", weight: 400 },
  Caveat: { family: "Caveat", weight: 700 },
  Orbitron: { family: "Orbitron", weight: 700 },
  "Space Mono": { family: "Space Mono", weight: 700 },
};

/** Named looks. The v1 names (bold/serif/mono/script) stay valid. */
export const STYLES: Record<string, TextStyle> = {
  bold: { font: "Manrope", size: 0.085, color: "#ffffff", shadow: true },
  serif: { font: "Playfair Display", size: 0.08, color: "#ffffff", shadow: true },
  mono: { font: "Space Mono", size: 0.06, color: "#ffffff", shadow: true },
  script: { font: "Pacifico", size: 0.085, color: "#ffffff", shadow: true },
  headline: { font: "Bebas Neue", size: 0.13, color: "#ffffff", shadow: true, letterSpacing: 0.04 },
  impact: { font: "Anton", size: 0.11, color: "#ffffff", uppercase: true, outline: "#000000" },
  cinematic: { font: "Playfair Display", size: 0.085, color: "#fff4dc", letterSpacing: 0.1, uppercase: true, shadow: true },
  neonCity: { font: "Orbitron", size: 0.075, color: "#7df9ff", effect: "neon" },
  neonPink: { font: "Pacifico", size: 0.09, color: "#ff5cd6", effect: "neon" },
  glowSoft: { font: "Manrope", size: 0.075, color: "#ffffff", effect: "glow" },
  sunset: { font: "Bebas Neue", size: 0.14, gradient: ["#ffcf6b", "#ff5f8f"], effect: "gradient" },
  ocean: { font: "Manrope", size: 0.085, gradient: ["#7ef0ff", "#5b8cff"], effect: "gradient" },
  retro3d: { font: "Anton", size: 0.11, color: "#ffd166", effect: "3d", uppercase: true },
  handwritten: { font: "Caveat", size: 0.1, color: "#ffffff", shadow: true },
  techMono: { font: "Space Mono", size: 0.05, color: "#9dffb0", background: "rgba(0,0,0,0.55)" },
  caption: { font: "Manrope", size: 0.045, color: "#ffffff", background: "rgba(0,0,0,0.6)" },
  sticker: { font: "Manrope", size: 0.06, color: "#111111", background: "#ffd166", uppercase: true },
  // camcorder on-screen display: blocky mono capitals with a hard shadow, like a VCR's PLAY / date stamp
  osd: { font: "Space Mono", size: 0.055, color: "#f4f4f4", uppercase: true, letterSpacing: 0.06, shadow: true },
};

type Unit = "line" | "word" | "letter";
interface Anim { unit: Unit; from: { dx?: number; dy?: number; scale?: number; rot?: number; blur?: number; alpha?: number }; ease: keyof typeof EASE; stagger: number; enter: number; special?: string }

/** The animation library (name → recipe). `enter` = share of the clip spent entering. */
export const ANIMATIONS: Record<string, Anim> = {
  // v1 names
  textRiseBlur: { unit: "line", from: { dy: 0.8, blur: 10, alpha: 0 }, ease: "easeOut", stagger: 0.08, enter: 0.25 },
  textTypewriter: { unit: "letter", from: { alpha: 0 }, ease: "step", stagger: 1, enter: 0.45, special: "typewriter" },
  textTrackIn: { unit: "line", from: { alpha: 0 }, ease: "easeOut", stagger: 0, enter: 0.3, special: "track" },
  textPop: { unit: "line", from: { scale: 0.2, alpha: 0 }, ease: "easeOutBack", stagger: 0.08, enter: 0.22 },
  textSlideMask: { unit: "line", from: { dy: 1 }, ease: "easeOut", stagger: 0.1, enter: 0.25, special: "mask" },
  // basic
  fade: { unit: "line", from: { alpha: 0 }, ease: "easeInOut", stagger: 0.05, enter: 0.2 },
  rise: { unit: "line", from: { dy: 0.6, alpha: 0 }, ease: "easeOut", stagger: 0.1, enter: 0.22 },
  pan: { unit: "line", from: { dx: -0.6, alpha: 0 }, ease: "easeOut", stagger: 0.08, enter: 0.22 },
  drift: { unit: "line", from: { dx: 0.25, alpha: 0 }, ease: "easeInOut", stagger: 0.1, enter: 0.45 },
  breathe: { unit: "line", from: { scale: 0.92, alpha: 0 }, ease: "easeInOut", stagger: 0, enter: 0.35, special: "breathe" },
  // word by word
  ascend: { unit: "word", from: { dy: 0.7, alpha: 0 }, ease: "easeOut", stagger: 0.12, enter: 0.4 },
  wordPop: { unit: "word", from: { scale: 0, alpha: 0 }, ease: "easeOutBack", stagger: 0.14, enter: 0.45 },
  wordFade: { unit: "word", from: { alpha: 0, blur: 6 }, ease: "easeOut", stagger: 0.12, enter: 0.45 },
  skate: { unit: "word", from: { dx: 0.8, alpha: 0, rot: 6 }, ease: "easeOutExpo", stagger: 0.12, enter: 0.4 },
  stomp: { unit: "word", from: { scale: 3.2, alpha: 0 }, ease: "easeOutExpo", stagger: 0.18, enter: 0.45 },
  tumble: { unit: "word", from: { rot: -180, dy: -0.6, alpha: 0 }, ease: "easeOutBack", stagger: 0.12, enter: 0.45 },
  kinetic: { unit: "word", from: { scale: 1.8, alpha: 0 }, ease: "easeOutExpo", stagger: 1, enter: 0.9, special: "kinetic" },
  baseline: { unit: "word", from: { dy: 1 }, ease: "easeOut", stagger: 0.1, enter: 0.4, special: "mask" },
  scrapbook: { unit: "word", from: { scale: 0.4, rot: 12, alpha: 0 }, ease: "easeOutBack", stagger: 0.15, enter: 0.45, special: "scrapbook" },
  // letter by letter
  letterRise: { unit: "letter", from: { dy: 0.6, alpha: 0 }, ease: "easeOut", stagger: 0.035, enter: 0.45 },
  letterPop: { unit: "letter", from: { scale: 0, alpha: 0 }, ease: "easeOutBack", stagger: 0.03, enter: 0.45 },
  letterBlur: { unit: "letter", from: { blur: 12, alpha: 0, scale: 1.4 }, ease: "easeOut", stagger: 0.03, enter: 0.45 },
  bounce: { unit: "letter", from: { dy: -1.2, alpha: 0 }, ease: "easeOutBack", stagger: 0.04, enter: 0.5 },
  burst: { unit: "letter", from: { scale: 2.5, rot: 40, alpha: 0 }, ease: "easeOutExpo", stagger: 0.02, enter: 0.4 },
  roll: { unit: "letter", from: { rot: 90, dy: 0.4, alpha: 0 }, ease: "easeOut", stagger: 0.035, enter: 0.45 },
  shift: { unit: "letter", from: { dx: 0.3, alpha: 0 }, ease: "easeOut", stagger: 0.025, enter: 0.4 },
  wave: { unit: "letter", from: { dy: 0.4, alpha: 0 }, ease: "easeOut", stagger: 0.03, enter: 0.4, special: "wave" },
  // special looks
  handwritten: { unit: "line", from: {}, ease: "easeInOut", stagger: 0.15, enter: 0.6, special: "handwritten" },
  neonFlicker: { unit: "line", from: { alpha: 0 }, ease: "easeOut", stagger: 0, enter: 0.35, special: "neon" },
  glitchText: { unit: "line", from: {}, ease: "linear", stagger: 0, enter: 0.3, special: "glitch" },
  blockReveal: { unit: "line", from: {}, ease: "easeInOut", stagger: 0.12, enter: 0.4, special: "block" },
  cinematicTitle: { unit: "line", from: { scale: 1.12, blur: 8, alpha: 0 }, ease: "easeOut", stagger: 0.2, enter: 0.45, special: "track" },
  zoomIn: { unit: "line", from: { scale: 0.5, alpha: 0, blur: 4 }, ease: "easeOut", stagger: 0.08, enter: 0.3 },
  zoomOut: { unit: "line", from: { scale: 1.7, alpha: 0, blur: 6 }, ease: "easeOut", stagger: 0.08, enter: 0.3 },
  spinIn: { unit: "line", from: { rot: -25, scale: 0.6, alpha: 0 }, ease: "easeOutBack", stagger: 0.08, enter: 0.3 },
  swing: { unit: "letter", from: { rot: -60, alpha: 0 }, ease: "easeOutBack", stagger: 0.04, enter: 0.45 },
  pulse: { unit: "line", from: { scale: 1.3, alpha: 0 }, ease: "easeOut", stagger: 0, enter: 0.2, special: "breathe" },
};

export const ANIMATION_NAMES = Object.keys(ANIMATIONS);
type G = OffscreenCanvasRenderingContext2D;

/** Resolve a clip's full style: preset ← per-clip overrides. */
export function resolveStyle(spec: NonNullable<Clip["text"]>): Required<Pick<TextStyle, "font" | "size" | "color">> & TextStyle {
  const base = STYLES[spec.style] ?? STYLES.bold;
  const s = { ...base, ...spec.styleDef };
  // text without its own background gets a soft dark shadow unless the user turned it off: it has to
  // read over any photo, bright or busy
  return { ...s, font: s.font ?? "Manrope", size: s.size ?? 0.08, color: s.color ?? "#ffffff", shadow: s.shadow ?? !s.background };
}

const fontString = (s: TextStyle, px: number) => {
  const f = FONTS[s.font ?? "Manrope"] ?? FONTS.Manrope;
  return `${s.weight ?? f.weight} ${Math.round(px)}px "${f.family}", -apple-system, Arial, sans-serif`;
};

/** Make sure the fonts a text clip uses are loaded before drawing it (canvas doesn't wait). */
const loaded = new Set<string>();
export async function ensureFont(spec: NonNullable<Clip["text"]>): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  const s = resolveStyle(spec);
  const key = fontString(s, 40);
  if (loaded.has(key)) return;
  try { await document.fonts.load(key, spec.content || "A"); } catch { /* fall back to system fonts */ }
  loaded.add(key);
}

function wrap(g: G, text: string, maxW: number, spacing: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  const width = (t: string) => g.measureText(t).width + spacing * t.length;
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (width(t) > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

/** Where a layout puts the text block (centre y, alignment, width) unless the clip overrides it. */
function layoutBox(layout: TextLayout | undefined, W: number, H: number, bars: number): { x: number; y: number; align: CanvasTextAlign; maxW: number } {
  const safeBottom = H * (1 - bars) - H * 0.06;
  switch (layout) {
    case "subtitle": case "caption": return { x: W / 2, y: safeBottom - H * 0.06, align: "center", maxW: W * 0.86 };
    case "lowerThird": return { x: W * 0.08, y: safeBottom - H * 0.08, align: "left", maxW: W * 0.8 };
    case "callout": return { x: W * 0.62, y: H * 0.3, align: "center", maxW: W * 0.55 };
    case "social": return { x: W / 2, y: H * Math.max(0.14, bars + 0.08), align: "center", maxW: W * 0.8 };
    default: return { x: W / 2, y: safeBottom - H * 0.14, align: "center", maxW: W * 0.84 };
  }
}

function roundRect(g: G, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/** Fill one piece of text with the style's colour / gradient / effect. */
function paint(g: G, text: string, x: number, y: number, s: TextStyle, px: number, flicker = 1) {
  const effect = s.effect ?? "none";
  if (effect === "3d") {
    for (let i = 6; i >= 1; i--) { g.fillStyle = `rgba(0,0,0,${0.12 + i * 0.05})`; g.fillText(text, x + i * px * 0.012, y + i * px * 0.012); }
  }
  if (s.outline) { g.lineWidth = Math.max(2, px * 0.06); g.strokeStyle = s.outline; g.lineJoin = "round"; g.strokeText(text, x, y); }
  let fill: string | CanvasGradient = s.color ?? "#ffffff";
  if (s.gradient) { const gr = g.createLinearGradient(x - px * 3, y - px / 2, x + px * 3, y + px / 2); gr.addColorStop(0, s.gradient[0]); gr.addColorStop(1, s.gradient[1]); fill = gr; }
  if (effect === "neon" || effect === "glow") {
    const c = effect === "neon" ? s.color ?? "#7df9ff" : "rgba(255,255,255,0.9)";
    g.save();
    g.shadowColor = c;
    for (const blur of effect === "neon" ? [px * 0.6, px * 0.3, px * 0.12] : [px * 0.45]) { g.shadowBlur = blur * flicker; g.fillStyle = fill; g.fillText(text, x, y); }
    g.restore();
    if (effect === "neon") { g.fillStyle = "rgba(255,255,255,0.85)"; g.fillText(text, x, y); return; }
  }
  g.fillStyle = fill;
  g.fillText(text, x, y);
}

/** Draw one text clip at clip time `local` (0..1). `bars` keeps text clear of cinema bars. */
export function drawText(g: G, clip: Clip, local: number, W: number, H: number, bars = 0) {
  const spec = clip.text;
  if (!spec?.content) return;
  const s = resolveStyle(spec);
  const anim = ANIMATIONS[spec.animation ?? "textRiseBlur"] ?? ANIMATIONS.textRiseBlur;
  const px = Math.max(10, Math.min(W, H) * s.size);
  const content = s.uppercase ? spec.content.toUpperCase() : spec.content;
  g.save();
  g.font = fontString(s, px);
  g.textBaseline = "middle";
  const spacing = (s.letterSpacing ?? 0) * px;
  const box = layoutBox(spec.layout, W, H, bars);
  const align: CanvasTextAlign = s.align ?? box.align;
  const lines = wrap(g, content, box.maxW, spacing);
  const lh = px * 1.15;
  const blockH = lines.length * lh;
  const cx = s.x !== undefined ? s.x * W : box.x;
  const cy = (s.y !== undefined ? s.y * H : box.y) - blockH / 2 + lh / 2;
  const enter = Math.min(1, local / Math.max(0.01, anim.enter));
  // fade out over at least ~0.25 s, eased, so short captions don't vanish in one frame
  const exitSpan = Math.min(0.4, Math.max(0.12, 250 / Math.max(1, clip.durationMs)));
  const exitRaw = Math.min(1, Math.max(0, (1 - local) / exitSpan));
  const exit = exitRaw * exitRaw * (3 - 2 * exitRaw);
  const lineW = (t: string) => g.measureText(t).width + spacing * Math.max(0, t.length - 1);
  const startX = (w: number) => (align === "center" ? cx - w / 2 : align === "right" ? cx - w : cx);

  // layout furniture: lower-third bar, callout bubble, sticker / caption background
  const widest = Math.max(...lines.map(lineW));
  if (spec.layout === "lowerThird") {
    const e = EASE.easeOut(Math.min(1, local / 0.18)) * exit;
    g.fillStyle = s.background ?? "rgba(10,12,30,0.72)";
    roundRect(g, cx - px * 0.4, cy - lh * 0.7, (widest + px * 0.9) * e, blockH + lh * 0.4 + (spec.sub ? px * 0.8 : 0), px * 0.15); g.fill();
    g.fillStyle = s.gradient?.[0] ?? "#ffd166";
    g.fillRect(cx - px * 0.4, cy - lh * 0.7, px * 0.12, (blockH + lh * 0.4 + (spec.sub ? px * 0.8 : 0)) * e);
  } else if (spec.layout === "callout") {
    // the bubble grows and fades in smoothly (a full-size spring-in in a few frames reads as a pop)
    const grow = EASE.easeOut(Math.min(1, local / 0.3));
    const e = (0.85 + 0.15 * grow) * exit;
    g.save(); g.globalAlpha = grow * exit; g.translate(cx, cy + blockH / 2 - lh / 2); g.scale(e, e);
    g.fillStyle = s.background ?? "#ffffff";
    roundRect(g, -widest / 2 - px * 0.5, -blockH / 2 - px * 0.4, widest + px, blockH + px * 0.8, px * 0.4); g.fill();
    g.beginPath(); g.moveTo(-px * 0.4, blockH / 2 + px * 0.35); g.lineTo(-px * 1.2, blockH / 2 + px * 1.3); g.lineTo(px * 0.3, blockH / 2 + px * 0.35); g.closePath(); g.fill();
    g.restore();
    if (!spec.styleDef?.color) s.color = "#111111";
  } else if (!s.background && anim.special !== "block") {
    // a soft, feathered shadow just behind the words (not a full-width band): keeps free-standing text
    // readable on bright or busy pictures without looking pasted on
    const e = Math.min(1, local / 0.2) * exit;
    const mid = cy + blockH / 2 - lh / 2;
    const tx = align === "center" ? cx : align === "right" ? cx - widest / 2 : cx + widest / 2;
    const rx = widest / 2 + px * 1.2, ry = blockH / 2 + px * 0.9;
    g.save();
    g.translate(tx, mid); g.scale(1, ry / rx);
    const pad = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    pad.addColorStop(0, `rgba(0,0,0,${0.34 * e})`); pad.addColorStop(0.6, `rgba(0,0,0,${0.2 * e})`); pad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = pad;
    g.fillRect(-rx, -rx, rx * 2, rx * 2);
    g.restore();
  } else if (s.background && anim.special !== "block") {
    const e = Math.min(1, local / 0.15) * exit;
    g.globalAlpha = e;
    g.fillStyle = s.background;
    for (let i = 0; i < lines.length; i++) { const w = lineW(lines[i]); roundRect(g, startX(w) - px * 0.35, cy + i * lh - lh * 0.55, w + px * 0.7, lh * 1.1, px * 0.22); g.fill(); }
    g.globalAlpha = 1;
  }
  if (s.shadow && s.effect !== "neon" && s.effect !== "glow") { g.shadowColor = "rgba(0,0,0,0.65)"; g.shadowBlur = px * 0.28; g.shadowOffsetY = px * 0.05; }

  // split into animated units
  let unitIndex = 0;
  const totalUnits = anim.unit === "line" ? lines.length : anim.unit === "word" ? content.split(/\s+/).filter(Boolean).length : content.replace(/\s/g, "").length;
  const span = anim.special === "kinetic" ? 1 : Math.max(0.0001, 1 - anim.stagger * Math.max(0, totalUnits - 1) / Math.max(1, totalUnits));
  const progressOf = (i: number) => {
    if (anim.special === "typewriter") return enter * totalUnits > i ? 1 : 0;
    if (anim.special === "kinetic") { const per = 1 / totalUnits; return Math.min(1, Math.max(0, (enter - i * per) / (per * 0.5))); }
    const startAt = (i / Math.max(1, totalUnits)) * (1 - span);
    return Math.min(1, Math.max(0, (enter - startAt) / span));
  };
  // neon warming up: a gentle flutter that settles (a hard on/off reads as a glitch)
  const flicker = anim.special === "neon" ? (enter < 1 ? 0.55 + 0.45 * enter + 0.12 * Math.sin(local * 60) * (1 - enter) : 1) : 1;

  lines.forEach((ln, li) => {
    const y = cy + li * lh;
    const lw = lineW(ln);
    const x0 = startX(lw);
    if (anim.special === "block") {
      // a colour block sweeps across, then reveals the line
      const p = progressOf(li);
      const cover = p < 0.5 ? p * 2 : 1, reveal = p < 0.5 ? 0 : (p - 0.5) * 2;
      g.save(); g.globalAlpha = exit;
      if (reveal > 0) { g.save(); g.beginPath(); g.rect(x0 - px * 0.2, y - lh / 2, (lw + px * 0.4) * reveal, lh); g.clip(); g.textAlign = "left"; drawPieces(g, ln, x0, y, spacing, s, px, flicker); g.restore(); }
      g.fillStyle = s.gradient?.[0] ?? s.background ?? "#ffd166";
      const a = reveal > 0 ? (lw + px * 0.4) * reveal : 0;
      g.fillRect(x0 - px * 0.2 + a, y - lh * 0.45, Math.max(0, (lw + px * 0.4) * cover - a), lh * 0.9);
      g.restore();
      return;
    }
    if (anim.special === "handwritten") {
      // written left to right with a soft pen edge
      const p = EASE.easeInOut(progressOf(li));
      g.save(); g.globalAlpha = exit;
      const grad = g.createLinearGradient(x0, 0, x0 + lw, 0);
      grad.addColorStop(Math.max(0, p - 0.06), "rgba(0,0,0,1)"); grad.addColorStop(Math.min(1, p + 0.0001), "rgba(0,0,0,0)");
      g.beginPath(); g.rect(x0 - px * 0.3, y - lh, (lw + px * 0.6) * Math.min(1, p + 0.08), lh * 2); g.clip();
      g.textAlign = "left"; drawPieces(g, ln, x0, y, spacing, s, px, flicker);
      g.restore();
      return;
    }
    const units = anim.unit === "line" ? [ln] : anim.unit === "word" ? ln.split(" ") : [...ln];
    let x = x0;
    for (const u of units) {
      const w = anim.unit === "line" ? lw : g.measureText(u).width + spacing * (anim.unit === "letter" ? 1 : u.length);
      if (u.trim() === "") { x += w; continue; }
      const p = progressOf(unitIndex++);
      const e = EASE[anim.ease](p);
      const f = anim.from;
      let alpha = (f.alpha !== undefined ? f.alpha + (1 - f.alpha) * e : 1) * exit;
      const dx = (f.dx ?? 0) * (1 - e) * px * 1.5, dy = (f.dy ?? 0) * (1 - e) * px;
      let sc = f.scale !== undefined ? f.scale + (1 - f.scale) * e : 1;
      const rot = ((f.rot ?? 0) * (1 - e) * Math.PI) / 180;
      const blur = (f.blur ?? 0) * (1 - e);
      if (anim.special === "breathe") sc *= 1 + 0.03 * Math.sin(local * Math.PI * 4);
      let wy = 0;
      if (anim.special === "wave") wy = Math.sin(local * 10 + unitIndex * 0.6) * px * 0.06;
      if (anim.special === "kinetic") { const per = 1 / totalUnits; const i = unitIndex - 1; alpha *= enter >= 1 || enter < (i + 1) * per + 0.0001 ? 1 : 0.35; }
      if (alpha <= 0.001) { x += anim.unit === "word" ? w + g.measureText(" ").width : w; continue; }
      g.save();
      g.globalAlpha = Math.max(0, Math.min(1, alpha));
      if (blur > 0.3) g.filter = `blur(${blur.toFixed(1)}px)`;
      const cxu = x + w / 2, cyu = y + wy;
      if (anim.special === "mask") { g.beginPath(); g.rect(x - px * 0.1, y - lh / 2, w + px * 0.2, lh); g.clip(); }
      g.translate(cxu + dx, cyu + dy);
      g.rotate(rot);
      g.scale(sc, sc);
      if (anim.special === "scrapbook") { g.rotate(((unitIndex % 2 ? 1 : -1) * 3 * Math.PI) / 180); g.fillStyle = "rgba(255,255,255,0.92)"; g.fillRect(-w / 2 - px * 0.15, -lh * 0.45, w + px * 0.3, lh * 0.9); s.color = spec.styleDef?.color ?? "#111"; }
      g.textAlign = "left";
      if (anim.special === "glitch" && enter < 1) {
        const j = (Math.sin(local * 300 + unitIndex) * 0.5) * px * 0.08 * (1 - enter);
        g.globalAlpha *= 0.8;
        paint(g, u, -w / 2 + j, 0, { ...s, color: "#ff2a6d", gradient: undefined }, px);
        paint(g, u, -w / 2 - j, 0, { ...s, color: "#05d9e8", gradient: undefined }, px);
        g.globalAlpha /= 0.8;
      }
      if (anim.special === "track") drawPieces(g, u, -w / 2 - spacing * 0.5, 0, spacing + (1 - e) * px * 0.5, s, px, flicker, true, w);
      else if (anim.unit === "line") drawPieces(g, u, -w / 2, 0, spacing, s, px, flicker);
      else paint(g, u, -w / 2, 0, s, px, flicker);
      g.restore();
      x += anim.unit === "word" ? w + g.measureText(" ").width : w;
    }
    // typewriter cursor
    if (anim.special === "typewriter" && enter < 1 && Math.floor(local * 20) % 2 === 0) {
      const shown = Math.floor(enter * totalUnits);
      if (li === lines.length - 1 || shown < unitIndex) { g.fillStyle = s.color; g.fillRect(x0 + Math.min(lw, (lw * Math.min(1, shown / Math.max(1, ln.length)))) + px * 0.06, y - px * 0.45, px * 0.07, px * 0.9); }
    }
  });
  if (spec.sub && (spec.layout === "lowerThird" || spec.layout === "callout")) {
    g.globalAlpha = Math.min(1, Math.max(0, (local - 0.12) / 0.15)) * exit;
    g.font = fontString({ font: "Manrope", weight: 600 }, px * 0.55);
    g.fillStyle = spec.layout === "callout" ? "#333" : "rgba(255,255,255,0.85)";
    g.textAlign = align;
    g.fillText(spec.sub, spec.layout === "callout" ? cx : cx, cy + blockH + px * 0.15 - lh / 2 + px * 0.3);
  }
  g.restore();
}

/** Draw a run of text letter by letter (for letter spacing) or in one go. */
function drawPieces(g: G, text: string, x: number, y: number, spacing: number, s: TextStyle, px: number, flicker: number, centre = false, w0 = 0) {
  if (spacing < 0.5) { paint(g, text, x, y, s, px, flicker); return; }
  const widths = [...text].map((ch) => g.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (widths.length - 1);
  let cx = centre ? x + (w0 - total) / 2 + spacing * 0.5 : x;
  [...text].forEach((ch, i) => { paint(g, ch, cx, y, s, px, flicker); cx += widths[i] + spacing; });
}
