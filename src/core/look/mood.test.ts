import { describe, expect, it } from "vitest";
import { toneStats } from "../analysis/stats";
import { enhanceFor, moodOf } from "./mood";

const px = (n: number, f: (i: number) => [number, number, number]) => { const a = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) { const [r, g, b] = f(i); a.set([r, g, b, 255], i * 4); } return a; };

describe("mood filters", () => {
  it("reads golden light, night, neon and airy pictures", () => {
    expect(moodOf(toneStats(px(1000, (i) => [200 + (i % 40), 140, 70])), "scenery", 0)).toBe("golden");
    expect(moodOf(toneStats(px(1000, (i) => [20 + (i % 20), 25, 40])), "scenery", 0)).toBe("night");
    expect(moodOf(toneStats(px(1000, (i) => (i % 2 ? [230, 20, 200] : [5, 5, 10]))), "scenery", 0)).toBe("neon");
    expect(moodOf(toneStats(px(1000, (i) => [215 + (i % 20), 220, 225])), "scenery", 0)).toBe("airy");
    expect(moodOf(toneStats(px(1000, (i) => [110 + (i % 60), 120, 115])), "people", 2)).toBe("portrait");
  });
  it("fixes a dark, blue-tinted, flat picture but keeps a golden one golden", () => {
    const dull = toneStats(px(1000, (i) => [52 + (i % 30), 56 + (i % 30), 66 + (i % 30)])); // dark, slightly blue, flat
    const e = enhanceFor(dull, moodOf(dull, "scenery", 0));
    expect(e.exp).toBeGreaterThan(0.3); // brighter
    expect(e.wbR).toBeGreaterThan(e.wbB); // less blue
    expect(e.vib).toBeGreaterThan(0); // more colour
    const gold = toneStats(px(1000, (i) => [200 + (i % 40), 140, 70]));
    const g = enhanceFor(gold, moodOf(gold, "scenery", 0));
    expect([g.wbR, g.wbG, g.wbB]).toEqual([1, 1, 1]); // the warm cast is the mood: no white balance
  });
  it("is neutral at strength 0", () => {
    const t = toneStats(px(100, (i) => [i, 100, 200]));
    const e = enhanceFor(t, "natural", 0);
    expect(e).toMatchObject({ exp: 0, black: 0, white: 1, wbR: 1, wbG: 1, wbB: 1, vib: 0, lift: 0, moodAmt: 0 });
  });
});
