/**
 * Picture maths for media analysis. Pure functions on RGBA pixel arrays, so they run anywhere
 * (main thread, worker, unit tests) and on any content: nothing here assumes people are present.
 */

/** Luma (0..1) per pixel, Rec. 709 weights. */
export function toGray(rgba: ArrayLike<number>, w: number, h: number): Float32Array {
  const g = new Float32Array(w * h);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = (0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2]) / 255;
  return g;
}

export function meanStd(a: ArrayLike<number>): { mean: number; std: number } {
  let s = 0, s2 = 0;
  for (let i = 0; i < a.length; i++) { s += a[i]; s2 += a[i] * a[i]; }
  const mean = s / a.length;
  return { mean, std: Math.sqrt(Math.max(0, s2 / a.length - mean * mean)) };
}

/**
 * Sharpness: variance of the Laplacian, scaled so a crisp phone photo at ~200 px lands around
 * 1..5 and a blurry one well under 0.3. Size-dependent: compare frames analysed at the same size.
 */
export function sharpness(gray: Float32Array, w: number, h: number): number {
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = gray[i - w] + gray[i + w] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
      s += l; s2 += l * l; n++;
    }
  }
  if (!n) return 0;
  const m = s / n;
  return (s2 / n - m * m) * 1000;
}

/** Colourfulness (Hasler & Süsstrunk 2003), roughly 0 (grey) .. 100+ (very colourful). */
export function colorfulness(rgba: ArrayLike<number>): number {
  let srg = 0, srg2 = 0, syb = 0, syb2 = 0;
  const n = rgba.length / 4;
  for (let p = 0; p < rgba.length; p += 4) {
    const rg = rgba[p] - rgba[p + 1];
    const yb = 0.5 * (rgba[p] + rgba[p + 1]) - rgba[p + 2];
    srg += rg; srg2 += rg * rg; syb += yb; syb2 += yb * yb;
  }
  const mrg = srg / n, myb = syb / n;
  const sdrg = Math.sqrt(Math.max(0, srg2 / n - mrg * mrg)), sdyb = Math.sqrt(Math.max(0, syb2 / n - myb * myb));
  return Math.sqrt(sdrg * sdrg + sdyb * sdyb) + 0.3 * Math.sqrt(mrg * mrg + myb * myb);
}

/** 64-bin colour histogram (4 levels per channel), normalised to sum 1. */
export function histogram(rgba: ArrayLike<number>): Float32Array {
  const h = new Float32Array(64);
  for (let p = 0; p < rgba.length; p += 4) h[((rgba[p] >> 6) << 4) | ((rgba[p + 1] >> 6) << 2) | (rgba[p + 2] >> 6)]++;
  const n = rgba.length / 4;
  for (let i = 0; i < 64; i++) h[i] /= n;
  return h;
}

/** Histogram distance 0 (same colours) .. 1 (no colours in common). */
export function histDistance(a: Float32Array, b: Float32Array): number {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]);
  return d / 2;
}

/** Motion between two frames of the same size: mean absolute luma difference, 0..1. */
export function frameDiff(a: Float32Array, b: Float32Array): number {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]);
  return d / a.length;
}

/**
 * Where the eye goes: centroid of edge energy, gently pulled to the centre so flat frames give
 * the middle. Returns 0..1 coordinates and a rule-of-thirds score (1 = on a thirds point).
 */
export function focalPoint(gray: Float32Array, w: number, h: number): { x: number; y: number; thirds: number } {
  let sx = 0, sy = 0, sw = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = gray[i + 1] - gray[i - 1], gy = gray[i + w] - gray[i - w];
      const e = gx * gx + gy * gy;
      sx += e * x; sy += e * y; sw += e;
    }
  }
  // centre pull: 10 % of the picture's own edge energy, so a real subject wins and a flat frame gives the middle
  const prior = 0.1 * sw + 1e-6 * w * h;
  const fx = (sx + prior * (w / 2)) / (sw + prior) / w;
  const fy = (sy + prior * (h / 2)) / (sw + prior) / h;
  const d = Math.min(...[1 / 3, 2 / 3].flatMap((tx) => [1 / 3, 2 / 3].map((ty) => Math.hypot(fx - tx, fy - ty))));
  return { x: clamp01(fx), y: clamp01(fy), thirds: clamp01(1 - d / 0.33) };
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * Scene changes from the histogram distance between neighbouring samples: a cut is a local peak
 * well above the clip's normal frame-to-frame change. `dist[i]` is the distance between sample
 * i-1 and i (dist[0] = 0). Returns the times (ms) of the samples where a new scene starts.
 */
export function sceneChanges(timesMs: number[], dist: number[], minGapMs = 600): number[] {
  if (dist.length < 3) return [];
  // median-based threshold: with few samples, the cuts themselves would inflate a mean + 3σ rule
  // above their own size (two cuts in 18 samples did exactly that)
  const sorted = dist.slice(1).sort((x, y) => x - y);
  const median = sorted[Math.floor(sorted.length / 2)];
  const mad = sorted.map((x) => Math.abs(x - median)).sort((x, y) => x - y)[Math.floor(sorted.length / 2)];
  const thr = Math.max(0.3, median + 8 * mad + 0.05);
  const cuts: number[] = [];
  for (let i = 1; i < dist.length; i++) {
    const peak = dist[i] >= (dist[i - 1] ?? 0) && dist[i] >= (dist[i + 1] ?? 0);
    if (dist[i] > thr && peak && (!cuts.length || timesMs[i] - cuts[cuts.length - 1] >= minGapMs)) cuts.push(timesMs[i]);
  }
  return cuts;
}

/**
 * Quality 0..100 of one frame from sharpness, exposure, contrast and colour. Exposure is best
 * around mid-grey; very dark or blown-out frames score low.
 */
export function frameQuality(f: { sharpness: number; brightness: number; contrast: number; colorfulness: number }): number {
  const sharp = clamp01(Math.log10(1 + f.sharpness * 10) / Math.log10(31)); // ~3 → 1
  const exposure = clamp01(1 - Math.abs(f.brightness - 0.47) / 0.3);
  const contrast = clamp01(f.contrast / 0.22);
  const colour = clamp01(f.colorfulness / 60);
  const base = 0.4 * sharp + 0.3 * exposure + 0.15 * contrast + 0.15 * colour;
  // a badly exposed frame is a bad frame however sharp it is: exposure also scales the total
  return Math.round(100 * base * (0.55 + 0.45 * exposure));
}

export interface Moment { startMs: number; endMs: number; score: number }

/**
 * Best moments of a clip: windows of `windowMs` scored by picture quality and lively-but-not-shaky
 * motion, not crossing a scene change, best first and not overlapping.
 */
export function bestMoments(
  timesMs: number[], quality: number[], motion: number[], cutsMs: number[], durationMs: number, windowMs = 2500, count = 3,
): Moment[] {
  if (!timesMs.length || durationMs <= 0) return [];
  const win = Math.min(windowMs, durationMs);
  const step = Math.max(250, win / 4);
  const scored: Moment[] = [];
  for (let start = 0; start + win <= durationMs + 1; start += step) {
    const end = start + win;
    if (cutsMs.some((c) => c > start + 150 && c < end - 150)) continue; // a cut inside: not one moment
    let q = 0, m = 0, n = 0;
    for (let i = 0; i < timesMs.length; i++) if (timesMs[i] >= start && timesMs[i] <= end) { q += quality[i]; m += motion[i] ?? 0; n++; }
    if (!n) continue;
    q /= n; m /= n;
    const lively = Math.exp(-Math.pow((m - 0.04) / 0.05, 2)); // some motion is good, chaos is not
    scored.push({ startMs: Math.round(start), endMs: Math.round(end), score: Math.round(q * (0.7 + 0.3 * lively)) });
  }
  scored.sort((a, b) => b.score - a.score);
  const out: Moment[] = [];
  for (const s of scored) {
    if (out.every((o) => s.endMs <= o.startMs || s.startMs >= o.endMs)) out.push(s);
    if (out.length === count) break;
  }
  return out;
}

/** Tonal facts of a picture for auto-enhance and mood: luma percentiles, mean colour, saturation. */
export interface Tone { lo: number; mid: number; hi: number; r: number; g: number; b: number; sat: number }

export function toneStats(rgba: ArrayLike<number>): Tone {
  const hist = new Uint32Array(256);
  let r = 0, g = 0, b = 0, sat = 0, n = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const R = rgba[i], G = rgba[i + 1], B = rgba[i + 2];
    hist[Math.round(0.299 * R + 0.587 * G + 0.114 * B)]++;
    r += R; g += G; b += B;
    const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
    sat += mx ? (mx - mn) / mx : 0;
    n++;
  }
  const pct = (p: number) => { let acc = 0; const want = p * n; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= want) return v / 255; } return 1; };
  const k = n ? 1 / (n * 255) : 0;
  return { lo: pct(0.02), mid: pct(0.5), hi: pct(0.98), r: r * k, g: g * k, b: b * k, sat: n ? sat / n : 0 };
}
