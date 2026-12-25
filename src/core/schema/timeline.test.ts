import { describe, expect, it } from "vitest";
import { createEmptyTimeline, migrateTimeline, timelineDurationMs, validateTimeline, type Timeline } from "./timeline";

const withClips = (): Timeline => {
  const tl = createEmptyTimeline("9:16", 30);
  tl.assets.a1 = { id: "a1", kind: "video", name: "beach.mov", width: 1080, height: 1920, durationMs: 8000, hasAudio: true };
  tl.assets.a2 = { id: "a2", kind: "image", name: "sunset.jpg", width: 4032, height: 3024, durationMs: 0, hasAudio: false };
  const clip = (id: string, assetId: string, startMs: number, durationMs: number) => ({
    id, assetId, startMs, durationMs, source: { inMs: 0, speed: 1 }, fit: "cover" as const, focal: { x: 0.5, y: 0.5 },
    keyframes: { scale: [{ t: 0, v: 1 }, { t: 1, v: 1.15, ease: "easeOut" as const }] }, effects: [],
  });
  tl.tracks[0].clips.push(clip("c1", "a1", 0, 2000), clip("c2", "a2", 1600, 3000));
  tl.transitions.push({ id: "x1", trackId: "main", fromClipId: "c1", toClipId: "c2", type: "whipPan", durationMs: 400, params: {} });
  return tl;
};

describe("timeline schema v1", () => {
  it("creates a valid empty timeline with the 1080p size for the aspect", () => {
    const tl = createEmptyTimeline("4:5", 24);
    expect(validateTimeline(tl)).toEqual([]);
    expect(tl.output).toEqual({ aspect: "4:5", width: 1080, height: 1350, fps: 24 });
  });

  it("accepts clips, keyframes and a transition, and survives a JSON round-trip", () => {
    const tl = withClips();
    expect(validateTimeline(tl)).toEqual([]);
    expect(validateTimeline(JSON.parse(JSON.stringify(tl)))).toEqual([]);
    expect(timelineDurationMs(tl)).toBe(4600);
  });

  it("reports readable problems", () => {
    const tl = withClips();
    tl.tracks[0].clips[1].assetId = "missing";
    tl.tracks[0].clips[0].durationMs = 0;
    tl.tracks[0].clips[0].keyframes = { scale: [{ t: 1.5, v: 1 }] };
    tl.transitions[0].toClipId = "nope";
    const errs = validateTimeline(tl);
    expect(errs.some((e) => e.includes("unknown asset missing"))).toBe(true);
    expect(errs.some((e) => e.includes("durationMs must be > 0"))).toBe(true);
    expect(errs.some((e) => e.includes("keyframes for scale"))).toBe(true);
    expect(errs.some((e) => e.includes("transition x1"))).toBe(true);
  });

  it("rejects other schemas and future versions", () => {
    expect(validateTimeline(null)).toEqual(["timeline is not an object"]);
    const tl = { ...createEmptyTimeline(), version: 3 };
    expect(validateTimeline(tl)[0]).toContain("unsupported version 3");
  });

  it("migrates a v1 timeline to v2 and accepts the new optional fields", () => {
    const v1 = { ...withClips(), version: 1 } as unknown as Timeline;
    const v2 = migrateTimeline(v1);
    expect(v2.version).toBe(2);
    expect(validateTimeline(v2)).toEqual([]);
    v2.tracks.push({ id: "fx", kind: "overlay", clips: [{ id: "o1", startMs: 0, durationMs: 1000, source: { inMs: 0, speed: 1 }, fit: "contain", focal: { x: 0.5, y: 0.5 }, keyframes: {}, effects: [], generator: { type: "particles", params: {} } }] });
    v2.tracks[0].clips[0].volume = 0.5;
    expect(validateTimeline(v2)).toEqual([]);
    v2.tracks[0].clips[0].volume = 3;
    expect(validateTimeline(v2).some((e) => e.includes("volume"))).toBe(true);
  });

  it("rejects duplicate clip ids", () => {
    const tl = withClips();
    tl.tracks[0].clips[1].id = "c1";
    expect(validateTimeline(tl).some((e) => e.includes("duplicate clip id"))).toBe(true);
  });
});
