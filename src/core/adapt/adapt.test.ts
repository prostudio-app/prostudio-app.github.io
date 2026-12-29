import { FLAGSHIP_CATEGORIES } from "../templates/flagships";
import { describe, expect, it } from "vitest";
import { adaptTemplate, limitMotion, allocateBeats, averageSpeed, chooseWindow, type AdaptMedia } from "./adapt";
import { DEMO_TEMPLATES, TEMPLATES, templateById } from "../templates/library";
import { CATEGORIES } from "../templates/families";
import { validateTemplate } from "../templates/schema";
import { ASPECTS, validateTimeline, type OutputSpec } from "../schema/timeline";
import type { MediaAnalysis } from "../analysis/analyze";

const out: OutputSpec = { aspect: "9:16", ...ASPECTS["9:16"], fps: 30 };

const analysis = (o: Partial<MediaAnalysis> = {}): MediaAnalysis => ({
  version: 1, brightness: 0.5, contrast: 0.2, sharpness: 2, colorfulness: 40, motion: 0, quality: 70,
  focal: { x: 0.5, y: 0.5, source: "detail" }, thirds: 0.5, scenesMs: [], bestMoments: [], faces: { count: 0, boxes: [] },
  subjects: [], category: "scenery", vision: "CPU", ...o,
});
const photo = (i: number, o: Partial<MediaAnalysis> = {}): AdaptMedia => ({
  id: `p${i}`, kind: "image", name: `photo${i}.jpg`, width: 3024, height: 4032, durationMs: 0, hasAudio: false, analysis: analysis(o),
});
const video = (i: number, durationMs: number, o: Partial<MediaAnalysis> = {}): AdaptMedia => ({
  id: `v${i}`, kind: "video", name: `clip${i}.mov`, width: 1080, height: 1920, durationMs, hasAudio: true,
  analysis: analysis({ motion: 0.05, bestMoments: [{ startMs: Math.max(0, durationMs / 2 - 1250), endMs: Math.min(durationMs, durationMs / 2 + 1250), score: 80 }], ...o }),
});
/** the acceptance-test set: 10 photos + 5 videos */
const tenAndFive = (): AdaptMedia[] => [
  ...Array.from({ length: 10 }, (_, i) => photo(i + 1, { quality: 50 + i * 4 })),
  ...Array.from({ length: 5 }, (_, i) => video(i + 1, 6000 + i * 2000, { motion: 0.02 + i * 0.02 })),
];

/** Main track has no gap anywhere in [0, end]. */
function coverageGaps(r: ReturnType<typeof adaptTemplate>): number[] {
  const clips = [...r.timeline.tracks[0].clips].sort((a, b) => a.startMs - b.startMs);
  const gaps: number[] = [];
  let reach = 0;
  for (const c of clips) { if (c.startMs > reach) gaps.push(reach); reach = Math.max(reach, c.startMs + c.durationMs); }
  if (reach < r.durationMs) gaps.push(reach);
  return gaps;
}

describe("template library", () => {
  it("has 5 genuinely different demo templates", () => {
    expect(DEMO_TEMPLATES.length).toBe(5);
    expect(new Set(DEMO_TEMPLATES.map((t) => t.bpm)).size).toBe(5);
    expect(new Set(DEMO_TEMPLATES.map((t) => String(t.grade.params.look) + t.scenes.map((s) => s.transitionIn?.type).join())).size).toBe(5);
  });

  it("has one flagship per explorer category (13 + 4 eras) and 100 basic templates, all valid and unique", () => {
    const nFlag = FLAGSHIP_CATEGORIES.length;
    expect(nFlag).toBe(17);
    expect(TEMPLATES.length).toBe(100 + nFlag);
    for (const t of TEMPLATES) expect(validateTemplate(t), t.id).toEqual([]);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(100 + nFlag);
    expect(new Set(TEMPLATES.map((t) => t.name)).size).toBe(100 + nFlag);
    const flag = TEMPLATES.filter((t) => t.tier === "flagship");
    expect(flag).toHaveLength(nFlag);
    for (const c of FLAGSHIP_CATEGORIES) expect(flag.filter((t) => t.categories[0] === c), c).toHaveLength(1);
    // flagships each have a mixed palette (≥ 3 calm + ≥ 2 impact), overlays, captions and an ending text
    for (const t of flag) {
      expect(t.transitionPalette!.calm.length, t.id).toBeGreaterThanOrEqual(3);
      expect(t.transitionPalette!.impact.length, t.id).toBeGreaterThanOrEqual(2);
      expect(t.scenes.some((s) => s.text?.slot === "title"), t.id).toBe(true);
      expect(t.scenes.some((s) => s.text?.slot === "outro"), t.id).toBe(true);
      // atmosphere: an overlay, a light effect, or an era look (film / VHS / hologram)
      expect(t.scenes.some((s) => s.overlay) || t.scenes.some((s) => s.effects?.some((e) => ["lensFlare", "particles", "bokeh", "glow"].includes(e.type)))
        || (t.globalEffects ?? []).some((e) => ["film", "vhs", "holo"].includes(e.type)), t.id).toBe(true);
    }
    const basic = TEMPLATES.filter((t) => t.tier === "basic");
    expect(basic).toHaveLength(100);
    expect(CATEGORIES.length).toBe(20);
    for (const c of CATEGORIES) expect(basic.filter((t) => t.categories[0] === c).length, c).toBe(5);
    // the edit "signature": structure (roles and beats), transitions, motions, look and tempo
    const sig = (t: (typeof TEMPLATES)[number]) => [t.bpm, t.grade.params.look, ...t.scenes.map((s) => `${s.role}:${s.beats}:${s.transitionIn?.type ?? "-"}:${s.motion}`)].join("|");
    expect(new Set(TEMPLATES.map(sig)).size).toBe(100 + nFlag);
    // siblings in a category never share a structure
    for (const c of CATEGORIES) {
      const shapes = basic.filter((t) => t.categories[0] === c).map((t) => t.scenes.map((s) => s.role).join(","));
      expect(new Set(shapes).size, c).toBe(5);
    }
  });
});

describe("adaptation engine", () => {
  for (const t of TEMPLATES) {
    it(`${t.name} (${t.categories[0]}): 10 photos + 5 videos → valid timeline, no gaps, real cuts and transitions`, () => {
      const r = adaptTemplate(t, tenAndFive(), { output: out, title: "Summer", outro: "2026" });
      expect(validateTimeline(r.timeline)).toEqual([]);
      expect(coverageGaps(r)).toEqual([]);
      expect(r.plan.length).toBeGreaterThanOrEqual(6);
      expect(r.timeline.transitions.length).toBeGreaterThanOrEqual(3);
      // every video window stays inside its source
      for (const c of r.timeline.tracks[0].clips) {
        const a = r.timeline.assets[c.assetId!];
        if (a.kind === "video") {
          const span = c.durationMs * averageSpeed(c.source.speed);
          expect(c.source.inMs).toBeGreaterThanOrEqual(0);
          expect(c.source.inMs + Math.min(span, a.durationMs)).toBeLessThanOrEqual(a.durationMs + 1);
        }
      }
      expect(r.timeline.tracks.find((tr) => tr.kind === "text")?.clips.length).toBeGreaterThanOrEqual(1);
    });
  }

  it("uses each item once before reusing any (when there is room)", () => {
    const r = adaptTemplate(templateById("beat-rush")!, tenAndFive(), { output: out });
    const ids = r.plan.map((p) => p.mediaId);
    expect(new Set(ids).size).toBe(Math.min(ids.length, 15));
  });

  it("puts the face clip in a face scene and the calmest video in a calm opener", () => {
    const media = [...tenAndFive(), video(9, 9000, { faces: { count: 1, boxes: [] }, quality: 90, motion: 0.06 })];
    const r = adaptTemplate(templateById("cinematic-rise")!, media, { output: out });
    expect(r.plan.find((p) => p.sceneId === "hero")!.mediaId).toBe("v9");
    const opener = r.plan.find((p) => p.sceneId === "open")!;
    expect(media.find((m) => m.id === opener.mediaId)!.kind).toBe("video");
  });

  it("times scene boundaries on the beat and centres transitions on them", () => {
    const t = templateById("beat-rush")!;
    const r = adaptTemplate(t, tenAndFive(), { output: out });
    const beat = 60000 / t.bpm;
    for (const x of r.timeline.transitions) {
      const to = r.timeline.tracks[0].clips.find((c) => c.id === x.toClipId)!;
      const from = r.timeline.tracks[0].clips.find((c) => c.id === x.fromClipId)!;
      const boundary = to.startMs + x.durationMs / 2;
      expect(Math.abs(boundary / beat - Math.round(boundary / beat))).toBeLessThan(0.02);
      expect(from.startMs + from.durationMs - to.startMs).toBe(x.durationMs); // overlap = transition length
    }
  });

  it("with too little media still fills every scene, without gaps or the same item twice in a row", () => {
    const r = adaptTemplate(templateById("cinematic-rise")!, [photo(1), video(1, 3000)], { output: out });
    expect(validateTimeline(r.timeline)).toEqual([]);
    expect(coverageGaps(r)).toEqual([]);
    for (let i = 1; i < r.plan.length; i++) expect(r.plan[i].mediaId).not.toBe(r.plan[i - 1].mediaId);
  });

  it("with one single photo still makes a full, valid edit", () => {
    const r = adaptTemplate(templateById("soft-memories")!, [photo(1)], { output: out });
    expect(validateTimeline(r.timeline)).toEqual([]);
    expect(coverageGaps(r)).toEqual([]);
  });

  it("with too much media keeps the best, or includes everything on request", () => {
    const many = Array.from({ length: 40 }, (_, i) => photo(i, { quality: i < 10 ? 95 : 30 }));
    const t = templateById("showcase")!;
    const best = adaptTemplate(t, many, { output: out });
    const maxScenes = t.scenes.reduce((a, s) => a + (s.repeat ? s.repeat[1] : 1), 0);
    expect(best.plan.length).toBe(maxScenes);
    const chosen = new Set(best.plan.map((p) => p.mediaId));
    for (let i = 0; i < 10; i++) expect(chosen.has(`p${i}`)).toBe(true); // all ten best are in
    const all = adaptTemplate(t, many, { output: out, includeAll: true });
    expect(new Set(all.plan.map((p) => p.mediaId)).size).toBe(40);
    expect(validateTimeline(all.timeline)).toEqual([]);
  });

  it("slows a too-short clip down to fit instead of leaving black", () => {
    const t = templateById("soft-memories")!;
    const r = adaptTemplate(t, [video(1, 2000), photo(2), photo(3)], { output: out, pins: { heart: "v1" } });
    const hero = r.plan.find((p) => p.sceneId === "heart")!;
    expect(hero.mediaId).toBe("v1");
    expect(averageSpeed(hero.speed)).toBeLessThan(0.6);
    expect(averageSpeed(hero.speed)).toBeGreaterThanOrEqual(0.4 * 0.6 - 1e-9);
  });

  it("replacing media keeps the scene's motion, timing and transition", () => {
    const t = templateById("wanderlust")!;
    const media = tenAndFive();
    const a = adaptTemplate(t, media, { output: out, seed: 3 });
    const target = a.plan.find((p) => p.sceneId === "wow")!;
    const other = media.find((m) => m.kind === "video" && m.id !== target.mediaId)!;
    const b = adaptTemplate(t, media, { output: out, seed: 3, pins: { wow: other.id } });
    const after = b.plan.find((p) => p.instanceId === target.instanceId)!;
    expect(after.mediaId).toBe(other.id);
    expect(after.pinned).toBe(true);
    expect([after.startMs, after.durationMs, after.motion, after.transitionIn?.type]).toEqual([target.startMs, target.durationMs, target.motion, target.transitionIn?.type]);
  });

  it("replacing one scene with the rest locked changes only that scene", () => {
    const t = templateById("cinematic-rise")!;
    const media = Array.from({ length: 12 }, (_, i) => photo(i, { quality: 40 + i * 5 }));
    const a = adaptTemplate(t, media, { output: out, seed: 4 });
    const hero = a.plan.find((p) => p.sceneId === "hero")!;
    const other = media.find((m) => !a.plan.some((p) => p.mediaId === m.id)) ?? media.find((m) => m.id !== hero.mediaId)!;
    const locked = Object.fromEntries(a.plan.filter((p) => p.instanceId !== hero.instanceId).map((p) => [p.instanceId, p.mediaId]));
    const b = adaptTemplate(t, media, { output: out, seed: 4, pins: { ...locked, [hero.instanceId]: other.id } });
    const changed = b.plan.filter((p, i) => p.mediaId !== a.plan[i].mediaId).map((p) => p.instanceId);
    expect(changed).toEqual([hero.instanceId]);
  });

  it("a pin alone does not shift the random choices of the other scenes", () => {
    const t = templateById("beat-rush")!;
    const media = tenAndFive();
    const a = adaptTemplate(t, media, { output: out, seed: 7 });
    const target = a.plan[3];
    const pick = media.find((m) => m.id !== target.mediaId && !a.plan.some((p) => p.mediaId === m.id)) ?? media.find((m) => m.id !== target.mediaId)!;
    const b = adaptTemplate(t, media, { output: out, seed: 7, pins: { [target.instanceId]: pick.id } });
    const same = b.plan.filter((p, i) => p.mediaId === a.plan[i].mediaId).length;
    expect(same / a.plan.length).toBeGreaterThan(0.6);
  });

  it("gives a different but valid edit for another seed", () => {
    const t = templateById("beat-rush")!;
    const a = adaptTemplate(t, tenAndFive(), { output: out, seed: 1 });
    const b = adaptTemplate(t, tenAndFive(), { output: out, seed: 99 });
    expect(a.plan.map((p) => p.mediaId)).not.toEqual(b.plan.map((p) => p.mediaId));
    expect(validateTimeline(b.timeline)).toEqual([]);
  });

  it("follows real music beats when given", () => {
    const beats = Array.from({ length: 200 }, (_, i) => Math.round(i * 470 + (i % 2) * 15)); // ~128 bpm, slightly swung
    const r = adaptTemplate(templateById("beat-rush")!, tenAndFive(), { output: out, beatsMs: beats });
    const boundaries = r.timeline.tracks[0].clips.slice(1).map((c) => c.startMs + (r.timeline.transitions.find((x) => x.toClipId === c.id)?.durationMs ?? 0) / 2);
    for (const b of boundaries) expect(beats.some((x) => Math.abs(x - b) <= 1)).toBe(true);
  });

  it("refuses an empty project with a clear message", () => {
    expect(() => adaptTemplate(TEMPLATES[0], [], { output: out })).toThrow("Add at least one photo or video");
  });
});

describe("window choice", () => {
  it("picks the best moment and never crosses a scene cut", () => {
    const v = video(1, 12000, { scenesMs: [6000], bestMoments: [{ startMs: 7000, endMs: 9500, score: 90 }] });
    const w = chooseWindow(v, 2000);
    expect(w).toBeGreaterThanOrEqual(6000);
    expect(w + 2000).toBeLessThanOrEqual(12000);
  });
});

describe("duration engine", () => {
  // the brief's example: 10 photos and 3 videos, arranged within the chosen length
  const tenAndThree = (): AdaptMedia[] => [
    ...Array.from({ length: 10 }, (_, i) => photo(i + 1, { quality: 50 + i * 4 })),
    ...Array.from({ length: 3 }, (_, i) => video(i + 1, 5000 + i * 3000, { motion: 0.03 + i * 0.02 })),
  ];
  const lengths = [15, 30, 45, 60, 90, 120].map((s) => s * 1000);
  for (const id of ["cinematic-rise", "beat-rush", "soft-memories", "wanderlust", "showcase"]) {
    for (const target of lengths) {
      it(`${id}: ${target / 1000} s is hit exactly, on the beat, without gaps`, () => {
        const t = templateById(id)!;
        const r = adaptTemplate(t, tenAndThree(), { output: out, targetDurationMs: target, title: "Hi" });
        expect(r.durationMs).toBe(target);
        expect(validateTimeline(r.timeline)).toEqual([]);
        expect(coverageGaps(r)).toEqual([]);
        expect(r.timeline.targetDurationMs).toBe(target);
        // every cut except the final end sits on the beat grid
        const beat = 60000 / t.bpm;
        for (const x of r.timeline.transitions) {
          const to = r.timeline.tracks[0].clips.find((c) => c.id === x.toClipId)!;
          const b = (to.startMs + x.durationMs / 2) / beat;
          expect(Math.abs(b * 2 - Math.round(b * 2))).toBeLessThan(0.05); // whole or half beats
        }
        // clips are not all the same length
        expect(new Set(r.plan.map((p) => Math.round(p.durationMs / 50))).size).toBeGreaterThan(1);
        // all 13 items are arranged within the length (each gets at least ~0.6 s)
        expect(new Set(r.plan.map((p) => p.mediaId)).size).toBe(13);
      });
    }
  }

  it("a custom length and changing it after generating both work", () => {
    const t = templateById("wanderlust")!;
    const a = adaptTemplate(t, tenAndThree(), { output: out, targetDurationMs: 37_500 });
    const b = adaptTemplate(t, tenAndThree(), { output: out, targetDurationMs: 22_000 });
    expect([a.durationMs, b.durationMs]).toEqual([37_500, 22_000]);
    expect(b.plan.length).toBeLessThan(a.plan.length);
  });

  it("gives important scenes more time", () => {
    const t = templateById("cinematic-rise")!;
    const beats = allocateBeats(t.scenes, 40);
    expect(beats.reduce((x, y) => x + y, 0)).toBe(40);
    const hero = beats[t.scenes.findIndex((s) => s.role === "hero")];
    const montage = beats[t.scenes.findIndex((s) => s.role === "montage")];
    expect(hero).toBeGreaterThan(montage);
  });
});

describe("beat drops in the edit", () => {
  it("gives the cut on a drop an impactful transition", () => {
    const t = templateById("soft-memories")!; // calm template: its normal cuts are dissolves
    const base = adaptTemplate(t, tenAndFive(), { output: out });
    const cut = base.timeline.tracks[0].clips[3];
    const x0 = base.timeline.transitions.find((x) => x.toClipId === cut.id)!;
    const boundary = cut.startMs + x0.durationMs / 2;
    const r = adaptTemplate(t, tenAndFive(), { output: out, dropsMs: [boundary + 40] });
    const x = r.timeline.transitions.find((y) => y.toClipId === cut.id)!;
    expect(["velocity", "flash", "cinematicZoom", "zoomPunch"]).toContain(x.type);
  });
});

describe("keep my order", () => {
  it("middle scenes follow the media list order", () => {
    const media = tenAndFive();
    const r = adaptTemplate(templateById("fx-wanderlust")!, media, { output: out, keepOrder: true, seed: 3 });
    const rank = new Map(media.map((m, i) => [m.id, i]));
    const mid = r.plan.filter((p) => !["opener", "hero", "closer"].includes(p.role)).map((p) => rank.get(p.mediaId)!);
    expect(mid).toEqual([...mid].sort((a, b) => a - b));
    expect(validateTimeline(r.timeline)).toEqual([]);
  });
});

describe("mood filters in the edit", () => {
  it("adds an enhance step matched to each picture's mood, scaled by the template", () => {
    const tone = { lo: 0.1, mid: 0.4, hi: 0.9, r: 0.62, g: 0.45, b: 0.3, sat: 0.5 }; // warm: golden light
    const media = tenAndFive().map((m, i) => (i % 2 ? { ...m, analysis: { ...(m.analysis ?? {}), tone, mood: "golden" } } as typeof m : m));
    const r = adaptTemplate(templateById("fx-golden-hour")!, media, { output: out });
    const withEnh = r.timeline.tracks[0].clips.filter((c) => c.effects.some((e) => e.type === "enhance"));
    expect(withEnh.length).toBeGreaterThan(0);
    for (const c of withEnh) {
      const e = c.effects.find((x) => x.type === "enhance")!;
      expect(e.params.mood).toBe("golden");
      expect([e.params.wbR, e.params.wbG, e.params.wbB]).toEqual([1, 1, 1]); // golden keeps its warmth
      expect(media.find((m) => m.id === c.assetId)!.analysis?.tone).toBeTruthy();
    }
    expect(validateTimeline(r.timeline)).toEqual([]);
  });
});

describe("era looks", () => {
  it("replaces the template's era effects and keeps the same shots", () => {
    const t = templateById("fx-super8")!;
    const base = adaptTemplate(t, tenAndFive(), { output: out, seed: 4 });
    const retro = adaptTemplate(t, tenAndFive(), { output: out, seed: 4, era: "retro" });
    const types = (r: typeof base) => new Set(r.timeline.tracks[0].clips.flatMap((c) => c.effects.map((e) => e.type)));
    expect(types(base).has("film")).toBe(true);
    expect(types(retro).has("film")).toBe(false);
    expect(types(retro).has("vhs")).toBe(true);
    expect(retro.plan.map((p) => p.mediaId)).toEqual(base.plan.map((p) => p.mediaId));
    expect(validateTimeline(retro.timeline)).toEqual([]);
  });
});

describe("camcorder on-screen text", () => {
  it("Tape Days (and the retro era) add PLAY and a date stamp on their own text track", () => {
    const today = new Date(2026, 11, 26);
    const r = adaptTemplate(templateById("fx-tape-days")!, tenAndFive(), { output: out, today, title: "Summer", outro: "Bye" });
    const osd = r.timeline.tracks.find((t) => t.id === "osd")!;
    expect(osd.clips.map((c) => c.text!.content)).toEqual(["▶ PLAY", "DEC 26 2026"]);
    expect(osd.clips[1].durationMs).toBe(r.durationMs);
    const viaEra = adaptTemplate(templateById("fx-golden-hour")!, tenAndFive(), { output: out, today, era: "retro" });
    expect(viaEra.timeline.tracks.some((t) => t.id === "osd")).toBe(true);
    expect(validateTimeline(r.timeline)).toEqual([]);
  });
});

describe("camera speed limit", () => {
  it("slows a preset move on a short clip, keeping where it ends; punches may be faster", () => {
    const push = { scale: [{ t: 0, v: 1.02 }, { t: 1, v: 1.26 }] };
    const short = limitMotion(push, 600, false).scale!;
    expect(short[1].v).toBe(1.26); // the final framing is kept
    expect((short[1].v - short[0].v) / 0.6).toBeLessThanOrEqual(0.2201); // ≤ 0.22 zoom per second
    expect(limitMotion(push, 4000, false)).toEqual(push); // long clip: untouched
    const punch = limitMotion(push, 600, true).scale!;
    expect(punch[1].v - punch[0].v).toBeGreaterThan(short[1].v - short[0].v);
  });
  it("leaves no clip moving faster than the limit in a fast template", () => {
    const r = adaptTemplate(templateById("fx-hype-reel")!, tenAndFive(), { output: out });
    for (const c of r.timeline.tracks[0].clips) {
      const s = c.keyframes.scale ?? [];
      for (let i = 1; i < s.length; i++) expect(Math.abs(s[i].v - s[i - 1].v) / Math.max(0.05, (s[i].t - s[i - 1].t) * c.durationMs / 1000)).toBeLessThanOrEqual(0.4401);
    }
  });
});
