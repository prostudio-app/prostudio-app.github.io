import { describe, expect, it } from "vitest";
import { activeAt, cropWindow, poseAt, sourceTimeMs, speedIntegral, valueAt } from "./timeline-math";
import { adaptTemplate } from "../adapt/adapt";
import { templateById } from "../templates/library";
import { ASPECTS } from "../schema/timeline";

describe("timeline maths", () => {
  it("interpolates keyframes with easing", () => {
    const k = [{ t: 0, v: 1 }, { t: 1, v: 2, ease: "linear" as const }];
    expect(valueAt(k, 0.5, 0)).toBeCloseTo(1.5);
    expect(valueAt([{ t: 0, v: 0 }, { t: 1, v: 1, ease: "easeIn" as const }], 0.5, 0)).toBeCloseTo(0.125);
    expect(valueAt(undefined, 0.3, 7)).toBe(7);
    expect(valueAt(k, 2, 0)).toBe(2);
    expect(poseAt({}, 0.5)).toEqual({ x: 0, y: 0, scale: 1, rotation: 0, rotationY: 0, opacity: 1, blur: 0 });
  });

  it("integrates constant speeds and ramps", () => {
    expect(speedIntegral(1, 0.5)).toBe(0.5);
    expect(speedIntegral(0.5, 1)).toBe(0.5);
    const ramp = { ramp: [{ t: 0, v: 1 }, { t: 0.5, v: 0.5 }, { t: 1, v: 1 }] };
    expect(speedIntegral(ramp, 0.5)).toBeCloseTo(0.375);
    expect(speedIntegral(ramp, 1)).toBeCloseTo(0.75);
    // monotonic: time never runs backwards
    let prev = -1;
    for (let t = 0; t <= 1.0001; t += 0.05) { const v = speedIntegral(ramp, t); expect(v).toBeGreaterThanOrEqual(prev); prev = v; }
  });

  it("maps timeline time to source time and holds the last frame", () => {
    const c = { id: "c", assetId: "a", startMs: 1000, durationMs: 2000, source: { inMs: 500, speed: 1 }, fit: "cover" as const, focal: { x: 0.5, y: 0.5 }, keyframes: {}, effects: [] };
    expect(sourceTimeMs(c, 1000, 10_000)).toBe(500);
    expect(sourceTimeMs(c, 2000, 10_000)).toBe(1500);
    expect(sourceTimeMs(c, 3000, 1200)).toBe(1166); // source ends: hold
  });

  it("finds transitions and progress in a real adapted timeline", () => {
    const media = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, kind: "image" as const, name: `${i}.jpg`, width: 1000, height: 1500, durationMs: 0, hasAudio: false }));
    const r = adaptTemplate(templateById("beat-rush")!, media, { output: { aspect: "9:16", ...ASPECTS["9:16"], fps: 30 }, title: "Hi" });
    const x = r.timeline.transitions[0];
    const to = r.timeline.tracks[0].clips.find((c) => c.id === x.toClipId)!;
    const mid = activeAt(r.timeline, to.startMs + x.durationMs / 2);
    expect(mid.transition?.id).toBe(x.id);
    expect(mid.progress).toBeCloseTo(0.5, 1);
    expect(mid.a?.clip.id).toBe(x.fromClipId);
    expect(mid.b?.clip.id).toBe(x.toClipId);
    expect(activeAt(r.timeline, 0).a?.clip.id).toBe("c1");
    expect(activeAt(r.timeline, r.durationMs + 5000).a).not.toBeNull(); // never black after the end
    expect(activeAt(r.timeline, 400).texts.length).toBe(1);
  });

  it("crops to fill the frame around the focal point without showing edges", () => {
    // landscape photo in a portrait frame: a narrow window
    const w = cropWindow(4 / 3, 9 / 16, { x: 0.9, y: 0.5 }, poseAt({}, 0));
    expect(w.w).toBeCloseTo((9 / 16) / (4 / 3));
    expect(w.h).toBe(1);
    expect(w.cx + w.w / 2).toBeLessThanOrEqual(1);
    expect(w.cx).toBeGreaterThan(0.7);
    const zoomed = cropWindow(9 / 16, 9 / 16, { x: 0.5, y: 0.5 }, { ...poseAt({}, 0), scale: 2, x: 0.5 });
    expect(zoomed.w).toBeCloseTo(0.5);
    expect(zoomed.cx - zoomed.w / 2).toBeGreaterThanOrEqual(0);
  });
});
