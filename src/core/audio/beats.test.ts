import { describe, expect, it } from "vitest";
import { beatGrid, detectBeats, detectDrops } from "./beats";

const SR = 22050;
/** A drum-like click track: decaying noise bursts on each beat, plus quiet background noise. */
function clickTrack(bpm: number, seconds: number, offsetMs = 0, swingMs = 0): { samples: Float32Array; beats: number[] } {
  const s = new Float32Array(SR * seconds);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  for (let i = 0; i < s.length; i++) s[i] = rnd() * 0.02;
  const beats: number[] = [];
  for (let k = 0, t = offsetMs; t < seconds * 1000 - 100; k++, t = offsetMs + (k * 60000) / bpm + (k % 2 ? swingMs : 0)) {
    beats.push(t);
    const start = Math.round((t / 1000) * SR);
    for (let i = 0; i < SR * 0.08 && start + i < s.length; i++) s[start + i] += rnd() * Math.exp(-i / (SR * 0.012)) * 1.6;
  }
  return { samples: s, beats };
}

describe("beat detection", () => {
  for (const bpm of [90, 120, 128]) {
    it(`finds ${bpm} bpm and the beat positions`, () => {
      const { samples, beats } = clickTrack(bpm, 20, 250);
      const r = detectBeats(samples, SR);
      expect(Math.abs(r.bpm - bpm)).toBeLessThan(2.5);
      // most detected beats sit within 40 ms of a true beat
      const near = r.beatsMs.filter((b) => beats.some((t) => Math.abs(t - b) <= 40)).length;
      expect(near / r.beatsMs.length).toBeGreaterThan(0.9);
      expect(r.beatsMs.length).toBeGreaterThan(beats.length * 0.85);
    });
  }

  it("is not fooled by slight timing wobble", () => {
    const { samples } = clickTrack(110, 20, 0, 18);
    const r = detectBeats(samples, SR);
    expect(Math.abs(r.bpm - 110)).toBeLessThan(3);
  });

  it("makes exact grids for generated music", () => {
    expect(beatGrid(120, 2000)).toEqual([0, 500, 1000, 1500, 2000, 2500]);
  });
});

describe("beat drops", () => {
  it("finds where a quiet intro turns loud", () => {
    const { samples, beats } = clickTrack(120, 20, 0);
    // first 8 s quiet (x0.2), then full level: the drop is at 8 s
    for (let i = 0; i < SR * 8; i++) samples[i] *= 0.2;
    const drops = detectDrops(samples, SR, beats);
    expect(drops.length).toBeGreaterThanOrEqual(1);
    expect(Math.abs(drops[0] - 8000)).toBeLessThanOrEqual(500);
  });
  it("finds no drop in a steady track", () => {
    const { samples, beats } = clickTrack(120, 20, 0);
    expect(detectDrops(samples, SR, beats)).toEqual([]);
  });
});
