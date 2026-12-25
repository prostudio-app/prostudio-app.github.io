/**
 * Editing assistant: looks at the edit and the media analysis and suggests concrete improvements,
 * each with an "apply" that changes the timeline through the normal editing operations (so it can
 * be undone and edited like any manual change).
 */
import type { MediaAnalysis } from "../analysis/analyze";
import type { Timeline } from "../schema/timeline";
import { setLook, setTransition, toggleEffect } from "../edit/ops";

export interface Suggestion { id: string; title: string; why: string; apply: (tl: Timeline) => Timeline }

export function suggest(tl: Timeline, analysis: (assetId: string) => MediaAnalysis | undefined): Suggestion[] {
  const main = tl.tracks.find((t) => t.kind === "video")?.clips ?? [];
  const out: Suggestion[] = [];
  const photosWithSubject = main.filter((c) => c.assetId && tl.assets[c.assetId]?.kind === "image" && analysis(c.assetId)?.subjectMask && !c.effects.some((e) => e.type === "parallax3d"));
  if (photosWithSubject.length) out.push({
    id: "depth", title: `Add 2.5D depth to ${photosWithSubject.length} photo${photosWithSubject.length > 1 ? "s" : ""}`,
    why: "These photos have a clear subject: it can float in front of its background as the camera moves.",
    apply: (t) => photosWithSubject.reduce((acc, c) => toggleEffect(toggleEffect(acc, c.id, "parallax3d", true), c.id, "subjectShadow", true, { amount: 0.4 }), t),
  });
  const types = tl.transitions.map((x) => x.type);
  const repeats = types.filter((x, i) => i > 0 && x === types[i - 1]).length;
  if (repeats || new Set(types).size < Math.min(4, types.length)) out.push({
    id: "mix", title: "Mix up the transitions",
    why: `${new Set(types).size} kinds over ${types.length} cuts${repeats ? `, ${repeats} back-to-back repeats` : ""}: a varied set feels edited, not automatic.`,
    apply: (t) => {
      const pal = ["whipPan", "cinematicZoom", "swipe", "flash", "glitch", "crossDissolve", "velocity", "lightLeak"];
      let acc = t;
      (acc.tracks.find((x) => x.kind === "video")?.clips ?? []).slice(1).forEach((c, i) => { acc = setTransition(acc, c.id, pal[i % pal.length], 400); });
      return acc;
    },
  });
  const dark = main.filter((c) => c.assetId && (analysis(c.assetId)?.brightness ?? 0.5) < 0.3);
  if (dark.length >= Math.max(1, main.length / 3)) out.push({
    id: "bright", title: "Lift the dark shots", why: `${dark.length} clips are dark: a vivid look brings them up.`,
    apply: (t) => dark.reduce((acc, c) => setLook(acc, c.id, "vivid"), t),
  });
  const fast = main.filter((c) => c.assetId && (analysis(c.assetId)?.motion ?? 0) > 0.06);
  if (fast.length >= 2 && !main.some((c) => c.effects.some((e) => e.type === "motionBlur"))) out.push({
    id: "blur", title: "Add motion blur to fast shots", why: `${fast.length} clips move fast: motion blur makes the movement feel smooth and cinematic.`,
    apply: (t) => fast.reduce((acc, c) => toggleEffect(acc, c.id, "motionBlur", true), t),
  });
  if (!main.some((c) => c.effects.some((e) => ["particles", "bokeh", "lensFlare", "glow"].includes(e.type)))) out.push({
    id: "sparkle", title: "Add a light effect to the opening", why: "A lens flare and soft glow on the first shot make the intro feel premium.",
    apply: (t) => (main[0] ? toggleEffect(toggleEffect(t, main[0].id, "lensFlare", true, { amount: 0.5 }), main[0].id, "glow", true, { amount: 0.35 }) : t),
  });
  return out;
}
