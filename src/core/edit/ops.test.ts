import { describe, expect, it } from "vitest";
import { History, addAudio, addGenerator, addOverlay, addText, setBox, setTextStyle, moveClipStart, deleteClip, moveClip, removeKeyframe, replaceMedia, setFades, setKeyframe, setLook, setMotion, setSpeed, setText, setTransition, setVolume, splitClip, toggleEffect, trimClip } from "./ops";
import { adaptTemplate, type AdaptMedia } from "../adapt/adapt";
import { templateById } from "../templates/library";
import { ASPECTS, timelineDurationMs, validateTimeline, type Timeline } from "../schema/timeline";
import { poseAt, sourceTimeMs } from "../render/timeline-math";

const media: AdaptMedia[] = [
  ...Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, kind: "image" as const, name: `p${i}.jpg`, width: 1200, height: 1600, durationMs: 0, hasAudio: false })),
  { id: "v1", kind: "video", name: "v1.mov", width: 1080, height: 1920, durationMs: 10_000, hasAudio: true },
];
const base = (): Timeline => adaptTemplate(templateById("wanderlust")!, media, { output: { aspect: "9:16", ...ASPECTS["9:16"], fps: 30 }, title: "Trip" }).timeline;
const main = (tl: Timeline) => tl.tracks[0].clips;

/** valid, no gap, overlaps exactly equal to transitions */
function sound(tl: Timeline) {
  expect(validateTimeline(tl)).toEqual([]);
  const cs = main(tl);
  expect(cs[0].startMs).toBe(0);
  for (let i = 1; i < cs.length; i++) {
    const x = tl.transitions.find((t) => t.toClipId === cs[i].id);
    expect(cs[i - 1].startMs + cs[i - 1].durationMs - cs[i].startMs).toBe(x ? x.durationMs : 0);
    if (x) expect(x.fromClipId).toBe(cs[i - 1].id);
  }
}

describe("editing operations", () => {
  it("moves a clip with its incoming transition and re-flows", () => {
    const tl = base();
    const ids = main(tl).map((c) => c.id);
    const target = ids[3];
    const xType = tl.transitions.find((x) => x.toClipId === target)?.type;
    const moved = moveClip(tl, target, 1);
    expect(main(moved).map((c) => c.id)[1]).toBe(target);
    expect(moved.transitions.find((x) => x.toClipId === target)?.type).toBe(xType);
    sound(moved);
    expect(main(tl).map((c) => c.id)).toEqual(ids); // original untouched
  });

  it("trims and the rest follows, without gaps", () => {
    const tl = base();
    const c = main(tl)[2];
    const before = timelineDurationMs(tl);
    const out = trimClip(tl, c.id, c.durationMs + 1000);
    expect(timelineDurationMs(out)).toBe(before + 1000);
    sound(out);
    expect(main(trimClip(tl, c.id, 10)).find((x) => x.id === c.id)!.durationMs).toBe(300); // minimum length
  });

  it("never trims a video past the end of its source", () => {
    const tl = base();
    const v = main(tl).find((c) => c.assetId === "v1")!;
    const out = trimClip(tl, v.id, 60_000);
    const after = main(out).find((c) => c.id === v.id)!;
    expect(after.source.inMs + after.durationMs * (after.source.speed as number)).toBeLessThanOrEqual(10_000);
  });

  it("splits a clip into two seamless halves", () => {
    const tl = base();
    const c = main(tl)[1];
    const out = splitClip(tl, c.id, c.startMs + c.durationMs / 2);
    expect(main(out).length).toBe(main(tl).length + 1);
    const [a, b] = [main(out)[1], main(out)[2]];
    expect(a.durationMs + b.durationMs).toBe(c.durationMs);
    expect(b.assetId).toBe(a.assetId);
    sound(out);
    expect(splitClip(tl, c.id, c.startMs + 50)).toBe(tl); // too close to the edge: nothing happens
  });

  it("deletes a clip and its transition, but never the last clip", () => {
    const tl = base();
    const c = main(tl)[2];
    const out = deleteClip(tl, c.id);
    expect(main(out).some((x) => x.id === c.id)).toBe(false);
    expect(out.transitions.some((x) => x.toClipId === c.id || x.fromClipId === c.id)).toBe(false);
    sound(out);
    let one = out;
    while (main(one).length > 1) one = deleteClip(one, main(one)[0].id);
    expect(deleteClip(one, main(one)[0].id)).toBe(one);
  });

  it("sets and removes transitions", () => {
    const tl = base();
    const c = main(tl)[2];
    const glitch = setTransition(tl, c.id, "glitch", 500);
    expect(glitch.transitions.find((x) => x.toClipId === c.id)?.type).toBe("glitch");
    sound(glitch);
    const cut = setTransition(glitch, c.id, null);
    expect(cut.transitions.some((x) => x.toClipId === c.id)).toBe(false);
    sound(cut);
    expect(setTransition(tl, main(tl)[0].id, "flash")).toBe(tl); // nothing before the first clip
  });

  it("changes motion, effects, look, speed and text", () => {
    let tl = base();
    const c = main(tl)[1].id;
    tl = setMotion(tl, c, "spinIn");
    expect(main(tl)[1].keyframes.rotation?.length).toBeGreaterThan(0);
    tl = toggleEffect(tl, c, "rgbSplit", true);
    expect(main(tl)[1].effects.find((e) => e.type === "rgbSplit")?.params.amount).toBe(0.3);
    tl = toggleEffect(tl, c, "rgbSplit", false);
    expect(main(tl)[1].effects.some((e) => e.type === "rgbSplit")).toBe(false);
    tl = setLook(tl, null, "mono");
    expect(main(tl).every((x) => x.effects.find((e) => e.type === "grade")?.params.look === "mono")).toBe(true);
    const v = main(tl).find((x) => x.assetId === "v1")!.id;
    tl = setSpeed(tl, v, 0.5);
    expect(main(tl).find((x) => x.id === v)!.source.speed).toBe(0.5);
    const text = tl.tracks.find((t) => t.kind === "text")!.clips[0].id;
    tl = setText(tl, text, { content: "Hello", animation: "textPop" });
    expect(tl.tracks.find((t) => t.kind === "text")!.clips[0].text).toMatchObject({ content: "Hello", animation: "textPop" });
    sound(tl);
  });

  it("replaces media keeping timing and motion", () => {
    const tl = base();
    const c = main(tl)[2];
    const out = replaceMedia(tl, c.id, { id: "new", kind: "image", name: "new.jpg", width: 800, height: 800, durationMs: 0, hasAudio: false });
    const after = main(out)[2];
    expect([after.assetId, after.startMs, after.durationMs]).toEqual(["new", c.startMs, c.durationMs]);
    expect(after.keyframes).toEqual(c.keyframes);
    sound(out);
  });

  it("splits seamlessly through a speed ramp and a camera move (no jump in source time or zoom)", () => {
    let tl = base();
    const v = main(tl).find((c) => c.assetId === "v1")!;
    tl = setSpeed(tl, v.id, { ramp: [{ t: 0, v: 1 }, { t: 0.5, v: 0.4 }, { t: 1, v: 1 }] });
    tl = setMotion(tl, v.id, "pushIn");
    const c = main(tl).find((x) => x.id === v.id)!;
    const at = c.startMs + Math.round(c.durationMs * 0.37);
    const local = (at - c.startMs) / c.durationMs; // the split lands on a whole millisecond
    const before = { src: sourceTimeMs(c, at, 10_000), scale: poseAt(c.keyframes, local).scale };
    const out = splitClip(tl, c.id, at);
    const i = main(out).findIndex((x) => x.id === c.id);
    const [a, b] = [main(out)[i], main(out)[i + 1]];
    expect(Math.abs(sourceTimeMs(a, a.startMs + a.durationMs, 10_000) - before.src)).toBeLessThanOrEqual(2);
    expect(Math.abs(sourceTimeMs(b, b.startMs, 10_000) - before.src)).toBeLessThanOrEqual(2);
    expect(poseAt(a.keyframes, 1).scale).toBeCloseTo(before.scale, 5);
    expect(poseAt(b.keyframes, 0).scale).toBeCloseTo(before.scale, 5);
    sound(out);
  });

  it("replacing with a short video keeps the clip's length (slows it down instead)", () => {
    const tl = base();
    const c = main(tl)[2];
    const out = replaceMedia(tl, c.id, { id: "short", kind: "video", name: "short.mov", width: 1080, height: 1920, durationMs: 800, hasAudio: false });
    const after = main(out)[2];
    expect(after.durationMs).toBe(c.durationMs);
    expect(timelineDurationMs(out)).toBe(timelineDurationMs(tl));
    expect((after.source.speed as number) * after.durationMs).toBeLessThanOrEqual(800 + 1);
    sound(out);
  });

  it("changing speed keeps the clip's length and stays inside the source", () => {
    const tl = base();
    const v = main(tl).find((c) => c.assetId === "v1")!;
    const out = setSpeed(tl, v.id, 2);
    const after = main(out).find((c) => c.id === v.id)!;
    expect(after.durationMs).toBe(v.durationMs);
    // the in-point moves as early as needed; if even the whole source is too short, the clip
    // starts at 0 and the renderer holds the last frame for the rest (the length stays on the beat)
    expect(after.source.inMs).toBe(Math.max(0, Math.min(v.source.inMs, Math.round(10_000 - 2 * v.durationMs))));
    sound(out);
  });

  it("undoes and redoes", () => {
    const tl = base();
    const h = new History(tl);
    const a = deleteClip(tl, main(tl)[1].id);
    h.push(a);
    const b = setLook(a, null, "vivid");
    h.push(b);
    expect(h.undo()).toBe(true);
    expect(h.current).toBe(a);
    expect(h.undo()).toBe(true);
    expect(h.current).toBe(tl);
    expect(h.undo()).toBe(false);
    expect(h.redo()).toBe(true);
    expect(h.current).toBe(a);
    h.push(setMotion(a, main(a)[0].id, "none"));
    expect(h.canRedo).toBe(false);
  });
});

describe("multitrack operations", () => {
  it("adds overlay, generator and audio clips on their own tracks, kept within the edit", () => {
    let tl = base();
    const total = timelineDurationMs(tl);
    tl = addOverlay(tl, { id: "pip", kind: "image", name: "pip.jpg", width: 800, height: 800, durationMs: 0, hasAudio: false }, 1000, 2500);
    tl = addGenerator(tl, "particles", 0, 3000);
    tl = addAudio(tl, { id: "vo", kind: "audio", name: "voice.m4a", width: 0, height: 0, durationMs: 999_000, hasAudio: true }, 500);
    expect(validateTimeline(tl)).toEqual([]);
    expect(tl.tracks.map((t) => t.kind)).toEqual(expect.arrayContaining(["overlay", "audio"]));
    const audio = tl.tracks.find((t) => t.kind === "audio")!.clips[0];
    expect(audio.startMs + audio.durationMs).toBeLessThanOrEqual(total);
    expect(timelineDurationMs({ ...tl, tracks: [tl.tracks[0]] })).toBe(total); // overlays never lengthen the edit
    tl = setVolume(tl, audio.id, 0.4);
    tl = setFades(tl, audio.id, 500, 99_999);
    const a2 = tl.tracks.find((t) => t.kind === "audio")!.clips[0];
    expect(a2.volume).toBe(0.4);
    expect(a2.fadeOutMs).toBe(Math.floor(a2.durationMs / 2));
    expect(validateTimeline(tl)).toEqual([]);
  });

  it("adds, replaces and removes keyframes", () => {
    let tl = base();
    const id = main(tl)[1].id;
    tl = setKeyframe(tl, id, "rotation", 0.5, 12);
    tl = setKeyframe(tl, id, "rotation", 0.5, 20);
    tl = setKeyframe(tl, id, "rotation", 0, 0);
    expect(main(tl)[1].keyframes.rotation).toEqual([{ t: 0, v: 0, ease: "easeInOut" }, { t: 0.5, v: 20, ease: "easeInOut" }]);
    tl = removeKeyframe(tl, id, "rotation", 0.5);
    tl = removeKeyframe(tl, id, "rotation", 0);
    expect(main(tl)[1].keyframes.rotation).toBeUndefined();
    expect(validateTimeline(tl)).toEqual([]);
  });
});

describe("text, layer box and slide", () => {
  it("adds a styled text clip, moves a layer box, slides a non-main clip", () => {
    let tl = base();
    const total = timelineDurationMs(tl);
    tl = addText(tl, total - 500, 3000, { content: "Hello", style: "neonCity", animation: "fade", layout: "lowerThird" });
    const t = tl.tracks.find((x) => x.kind === "text")!.clips.at(-1)!;
    expect(t.startMs + t.durationMs).toBeLessThanOrEqual(total);
    tl = setTextStyle(tl, t.id, { font: "Anton", size: 0.1, color: "#ff0", align: "left", outline: "#000", shadow: true, effect: "neon" });
    expect(tl.tracks.find((x) => x.kind === "text")!.clips.at(-1)!.text!.styleDef).toMatchObject({ font: "Anton", effect: "neon" });
    tl = addOverlay(tl, { id: "pip", kind: "image", name: "pip.jpg", width: 800, height: 800, durationMs: 0, hasAudio: false }, 0, 1500);
    const o = tl.tracks.find((x) => x.kind === "overlay")!.clips[0];
    tl = setBox(tl, o.id, { x: 0.9, y: -1, w: 0.5, h: 0.5 });
    expect(tl.tracks.find((x) => x.kind === "overlay")!.clips[0].box).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.5 });
    tl = moveClipStart(tl, o.id, 99_999);
    const o2 = tl.tracks.find((x) => x.kind === "overlay")!.clips[0];
    expect(o2.startMs + o2.durationMs).toBe(total);
    expect(moveClipStart(tl, main(tl)[0].id, 500)).toBe(tl); // main clips are reordered, not slid
    expect(validateTimeline(tl)).toEqual([]);
  });
});
