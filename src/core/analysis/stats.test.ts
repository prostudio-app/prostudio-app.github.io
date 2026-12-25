import { describe, expect, it } from "vitest";
import { bestMoments, colorfulness, focalPoint, frameDiff, frameQuality, histDistance, histogram, meanStd, sceneChanges, sharpness, toGray } from "./stats";

const W = 64, H = 64;
/** RGBA image from a function (x, y) → [r, g, b]. */
const img = (f: (x: number, y: number) => [number, number, number]) => {
  const a = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [r, g, b] = f(x, y); const p = (y * W + x) * 4; a[p] = r; a[p + 1] = g; a[p + 2] = b; a[p + 3] = 255; }
  return a;
};
const checker = img((x, y) => (((x >> 2) + (y >> 2)) % 2 ? [255, 255, 255] : [0, 0, 0]));
const smooth = img((x) => { const v = Math.round((x / (W - 1)) * 255); return [v, v, v]; });

describe("analysis maths", () => {
  it("measures brightness and contrast", () => {
    const dark = meanStd(toGray(img(() => [20, 20, 20]), W, H));
    const bright = meanStd(toGray(img(() => [235, 235, 235]), W, H));
    expect(dark.mean).toBeLessThan(0.1);
    expect(bright.mean).toBeGreaterThan(0.9);
    expect(dark.std).toBeCloseTo(0, 5);
    expect(meanStd(toGray(checker, W, H)).std).toBeGreaterThan(0.45);
  });

  it("finds sharp detail sharper than a smooth gradient", () => {
    expect(sharpness(toGray(checker, W, H), W, H)).toBeGreaterThan(50);
    expect(sharpness(toGray(smooth, W, H), W, H)).toBeLessThan(0.01);
  });

  it("scores colourful pictures above grey ones", () => {
    const colours = img((x) => (x < W / 2 ? [255, 0, 0] : [0, 0, 255]));
    expect(colorfulness(colours)).toBeGreaterThan(100);
    expect(colorfulness(smooth)).toBeLessThan(1);
  });

  it("tells a hard cut from the same picture", () => {
    const red = histogram(img(() => [250, 10, 10])), blue = histogram(img(() => [10, 10, 250]));
    expect(histDistance(red, red)).toBe(0);
    expect(histDistance(red, blue)).toBeCloseTo(1, 5);
  });

  it("measures motion as frame difference", () => {
    const a = toGray(checker, W, H);
    expect(frameDiff(a, a)).toBe(0);
    const shifted = toGray(img((x, y) => ((((x + 4) >> 2) + (y >> 2)) % 2 ? [255, 255, 255] : [0, 0, 0])), W, H);
    expect(frameDiff(a, shifted)).toBeGreaterThan(0.9);
  });

  it("puts the focal point on the subject, and in the middle for a flat frame", () => {
    const subject = img((x, y) => (x > 40 && x < 56 && y > 8 && y < 24 ? [255, 255, 255] : [30, 30, 30]));
    const f = focalPoint(toGray(subject, W, H), W, H);
    expect(f.x).toBeGreaterThan(0.65);
    expect(f.y).toBeLessThan(0.35);
    const flat = focalPoint(toGray(img(() => [90, 90, 90]), W, H), W, H);
    expect(flat.x).toBeCloseTo(0.5, 1);
    expect(flat.y).toBeCloseTo(0.5, 1);
  });

  it("finds the cuts in a clip and ignores normal change", () => {
    const times = Array.from({ length: 40 }, (_, i) => i * 250);
    const dist = times.map((_, i) => (i === 0 ? 0 : i === 12 || i === 30 ? 0.9 : 0.03 + (i % 3) * 0.01));
    expect(sceneChanges(times, dist)).toEqual([3000, 7500]);
    expect(sceneChanges(times, times.map(() => 0.05))).toEqual([]);
  });

  it("still finds two cuts in a short clip sampled only 18 times", () => {
    const times = Array.from({ length: 18 }, (_, i) => i * 500);
    const dist = times.map((_, i) => (i === 0 ? 0 : i === 6 || i === 12 ? 0.85 : 0.04 + (i % 3) * 0.01));
    expect(sceneChanges(times, dist)).toEqual([3000, 6000]);
  });

  it("rates a good frame above a dark blurry one", () => {
    const good = frameQuality({ sharpness: 3, brightness: 0.5, contrast: 0.25, colorfulness: 50 });
    const bad = frameQuality({ sharpness: 0.05, brightness: 0.05, contrast: 0.02, colorfulness: 2 });
    expect(good).toBeGreaterThan(80);
    expect(bad).toBeLessThan(25);
  });

  it("picks best moments that avoid cuts and low quality", () => {
    const times = Array.from({ length: 40 }, (_, i) => i * 250); // 10 s
    const quality = times.map((t) => (t >= 6000 ? 90 : 40));
    const motion = times.map(() => 0.04);
    const m = bestMoments(times, quality, motion, [5000], 10000, 2000, 2);
    expect(m[0].startMs).toBeGreaterThanOrEqual(6000);
    for (const x of m) expect(x.startMs >= 5000 - 150 || x.endMs <= 5000 + 150).toBe(true);
    expect(m.length).toBe(2);
    expect(m[0].endMs <= m[1].startMs || m[0].startMs >= m[1].endMs).toBe(true);
  });
});
