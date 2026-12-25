import { describe, expect, it } from "vitest";
import { summarize, textIdeas } from "./text";
import { suggest } from "./assistant";
import { adaptTemplate, type AdaptMedia } from "../adapt/adapt";
import { templateById } from "../templates/library";
import { ASPECTS } from "../schema/timeline";
import type { MediaAnalysis } from "../analysis/analyze";

const an = (o: Partial<MediaAnalysis>): MediaAnalysis => ({ version: 2, brightness: 0.5, contrast: 0.2, sharpness: 2, colorfulness: 40, motion: 0, quality: 70, focal: { x: 0.5, y: 0.5, source: "detail" }, thirds: 0.5, scenesMs: [], bestMoments: [], faces: { count: 0, boxes: [] }, subjects: [], category: "scenery", vision: "CPU", ...o });

describe("rule-based text ideas", () => {
  it("fits the content and the template, and varies with the seed", () => {
    const people = summarize([an({ category: "people" }), an({ category: "people" }), an({ category: "scenery" })]);
    const a = textIdeas(people, "wedding", 1), b = textIdeas(people, "wedding", 2);
    expect(a.titles.length).toBeGreaterThanOrEqual(3);
    expect(a.titles.some((t) => /Forever|Hearts|Yes|Together|With You|Story|Days|Us|Times/.test(t))).toBe(true);
    expect(a.story).toHaveLength(4);
    expect(a.style).toBe("script");
    expect(a.titles.join()).not.toBe(b.titles.join());
    const food = textIdeas(summarize([an({ category: "food" }), an({ category: "food" })]), "food", 3);
    expect(food.story[0]).toContain("Fresh ingredients");
  });
});

describe("assistant", () => {
  it("suggests depth for photos with a subject and mixing repeated transitions, and applying works", () => {
    const media: AdaptMedia[] = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, kind: "image", name: `${i}.jpg`, width: 1000, height: 1500, durationMs: 0, hasAudio: false }));
    const r = adaptTemplate(templateById("showcase")!, media, { output: { aspect: "9:16", ...ASPECTS["9:16"], fps: 30 } });
    const analysis = (id: string) => an({ subjectMask: id === "p1" || id === "p2" ? { w: 2, h: 2, data: "AAAA", coverage: 0.3 } : undefined, brightness: 0.2 });
    const s = suggest(r.timeline, analysis);
    const depth = s.find((x) => x.id === "depth")!;
    expect(depth.title).toMatch(/photo/);
    const after = depth.apply(r.timeline);
    const withDepth = after.tracks[0].clips.filter((c) => c.effects.some((e) => e.type === "parallax3d"));
    expect(withDepth.every((c) => c.assetId === "p1" || c.assetId === "p2")).toBe(true);
    expect(withDepth.length).toBeGreaterThan(0);
    expect(s.some((x) => x.id === "bright")).toBe(true);
    const mixed = s.find((x) => x.id === "mix")?.apply(r.timeline) ?? r.timeline;
    const types = mixed.transitions.map((x) => x.type);
    expect(types.filter((x, i) => i > 0 && x === types[i - 1]).length).toBe(0);
  });
});
