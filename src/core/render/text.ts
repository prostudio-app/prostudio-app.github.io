/**
 * Animated typography, drawn with Canvas 2D onto a transparent layer above the video.
 * Animations (from the effect catalogue): textRiseBlur, textTypewriter, textTrackIn, textPop,
 * textSlideMask. Each enters over the first part of the clip and fades out at the end.
 */
import type { Clip } from "../schema/timeline";
import { EASE } from "./timeline-math";

const FONTS: Record<string, string> = {
  bold: "800 {s}px -apple-system, 'Helvetica Neue', Arial, sans-serif",
  serif: "600 {s}px Georgia, 'Times New Roman', serif",
  mono: "600 {s}px ui-monospace, Menlo, Consolas, monospace",
  script: "italic 600 {s}px 'Snell Roundhand', 'Apple Chancery', 'Brush Script MT', cursive",
};

type G = OffscreenCanvasRenderingContext2D;

function wrap(g: G, text: string, maxW: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

/** Draw one text clip at clip time `local` (0..1). `bars` keeps text clear of cinema bars. */
export function drawText(g: G, clip: Clip, local: number, W: number, H: number, bars = 0) {
  const spec = clip.text;
  if (!spec?.content) return;
  const enter = Math.min(1, local / 0.25), exit = Math.min(1, (1 - local) / 0.12);
  const fade = Math.min(1, exit);
  const size = Math.round(Math.min(W, H) * (spec.style === "script" ? 0.095 : 0.082));
  const font = (FONTS[spec.style] ?? FONTS.bold).replace("{s}", String(size));
  g.save();
  g.font = font;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const lines = wrap(g, spec.content, W * 0.84);
  const lh = size * 1.18;
  const cy = H * (1 - Math.max(bars, 0) ) - H * 0.2 - ((lines.length - 1) * lh) / 2;
  const anim = spec.animation ?? "textRiseBlur";
  let alpha = fade, dy = 0, scale = 1, track = 0, blur = 0, chars = Infinity, mask = 1;
  if (anim === "textRiseBlur") { const e = EASE.easeOut(enter); dy = (1 - e) * size * 0.8; blur = (1 - e) * 10; alpha *= e; }
  else if (anim === "textTypewriter") { chars = Math.floor(EASE.linear(enter) * spec.content.length + 0.001); }
  else if (anim === "textTrackIn") { const e = EASE.easeOut(enter); track = (1 - e) * size * 0.5; alpha *= e; }
  else if (anim === "textPop") { scale = enter < 1 ? EASE.easeOutBack(enter) : 1; alpha *= Math.min(1, enter * 3); }
  else if (anim === "textSlideMask") { const e = EASE.easeOut(enter); mask = e; dy = (1 - e) * lh; }
  g.globalAlpha = Math.max(0, Math.min(1, alpha));
  if (blur > 0.3) g.filter = `blur(${blur.toFixed(1)}px)`;
  g.shadowColor = "rgba(0,0,0,0.55)";
  g.shadowBlur = size * 0.25;
  let shown = 0;
  lines.forEach((ln, i) => {
    const y = cy + i * lh;
    g.save();
    if (mask < 1) { g.beginPath(); g.rect(0, y - lh / 2, W, lh); g.clip(); }
    g.translate(W / 2, y + dy);
    g.scale(scale, scale);
    g.fillStyle = "#ffffff";
    const visible = chars === Infinity ? ln : ln.slice(0, Math.max(0, chars - shown));
    shown += ln.length + 1;
    if (track > 0.5) {
      // letter-spaced: draw characters one by one, spread around the centre
      const widths = [...visible].map((ch) => g.measureText(ch).width);
      const total = widths.reduce((a, b) => a + b, 0) + track * (widths.length - 1);
      let x = -total / 2;
      g.textAlign = "left";
      [...visible].forEach((ch, k) => { g.fillText(ch, x, 0); x += widths[k] + track; });
    } else {
      g.fillText(visible, 0, 0);
    }
    if (anim === "textTypewriter" && enter < 1 && Math.floor(local * 20) % 2 === 0 && visible.length < ln.length + 1 && chars - (shown - ln.length - 1) <= ln.length) {
      const w = g.measureText(visible).width;
      g.fillRect(w / 2 + size * 0.06, -size * 0.45, size * 0.07, size * 0.9);
    }
    g.restore();
  });
  g.restore();
}
