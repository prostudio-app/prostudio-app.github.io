/**
 * The template library. Five demo templates that differ in rhythm, motion, transitions, grade and
 * typography (phase 9 grows this to 50, then 100+). All names come from effects/catalog.ts and
 * templates/motion.ts.
 */
import type { TemplateDef } from "./schema";
import { buildFamilies } from "./families";
import { FLAGSHIPS } from "./flagships";

/** The 5 hand-made demo templates (shown first as "Featured"). */
export const DEMO_TEMPLATES: TemplateDef[] = [
  {
    id: "cinematic-rise", version: 1, name: "Cinematic Rise", accent: "#f2a65a",
    description: "Slow push-ins, whip pans and a slow-motion hero moment, in a teal-and-orange film look with cinema bars.",
    categories: ["cinematic", "travel", "adventure", "wedding"], bpm: 90,
    grade: { type: "grade", params: { look: "tealOrange", amount: 0.9 } },
    globalEffects: [{ type: "letterbox", params: { ratio: 2.39 } }, { type: "filmGrain", params: { amount: 0.18 } }],
    scenes: [
      { id: "open", role: "opener", beats: 8, want: { kind: "video", motion: "low", quality: "best" }, motion: "pushIn",
        text: { slot: "title", animation: "textRiseBlur", style: "serif" } },
      { id: "build", role: "build", beats: 4, repeat: [2, 5], want: { kind: "any", motion: "any" }, motion: "follow",
        transitionIn: { type: "whipPan", beats: 0.5, params: { direction: "left" } }, effects: [{ type: "motionBlur", params: { amount: 0.4 } }] },
      { id: "hero", role: "hero", beats: 8, want: { kind: "video", motion: "high", subject: "face", quality: "best" }, motion: "pushIn",
        speed: { ramp: [{ t: 0, v: 1 }, { t: 0.3, v: 0.4, ease: "easeInOut" }, { t: 0.8, v: 0.4 }, { t: 1, v: 1, ease: "easeIn" }] },
        transitionIn: { type: "flash", beats: 0.5 } },
      { id: "montage", role: "montage", beats: 2, repeat: [2, 8], want: { kind: "any" }, motion: "drift",
        transitionIn: { type: "crossDissolve", beats: 0.5 } },
      { id: "close", role: "closer", beats: 8, want: { kind: "any", quality: "best" }, motion: "pullOut",
        transitionIn: { type: "filmBurn", beats: 1 }, text: { slot: "outro", animation: "textTrackIn", style: "serif" } },
    ],
  },
  {
    id: "beat-rush", version: 1, name: "Beat Rush", accent: "#ff4d6d",
    description: "Fast cuts on every beat, punch zooms, flashes and glitches. High-energy and punchy.",
    categories: ["social media", "sports", "fitness", "celebration"], bpm: 128,
    grade: { type: "grade", params: { look: "vivid", amount: 1 } },
    scenes: [
      { id: "hook", role: "opener", beats: 2, want: { kind: "video", motion: "high", quality: "best" }, motion: "punchZoom",
        text: { slot: "title", animation: "textPop", style: "bold" }, effects: [{ type: "rgbSplit", params: { amount: 0.25 } }] },
      { id: "rush", role: "burst", beats: 1, repeat: [4, 14], want: { kind: "any", motion: "high" }, motion: "punchZoom",
        transitionIn: { type: "flash", beats: 0.25, params: { intensity: 0.8 } } },
      { id: "drop", role: "hero", beats: 4, want: { kind: "video", motion: "high" }, motion: "shakeHit",
        transitionIn: { type: "glitch", beats: 0.5 }, effects: [{ type: "rgbSplit", params: { amount: 0.4 } }] },
      { id: "rush2", role: "burst", beats: 1, repeat: [2, 10], want: { kind: "any" }, motion: "spinIn",
        transitionIn: { type: "zoomPunch", beats: 0.25 } },
      { id: "end", role: "closer", beats: 4, want: { kind: "any", quality: "best" }, motion: "pushInFast",
        transitionIn: { type: "glitch", beats: 0.5 }, text: { slot: "outro", animation: "textPop", style: "bold" } },
    ],
  },
  {
    id: "soft-memories", version: 1, name: "Soft Memories", accent: "#f4c4c4",
    description: "Gentle drifts and soft dissolves in a warm, faded film look. For family, babies and weddings.",
    categories: ["family", "baby", "wedding", "lifestyle"], bpm: 72,
    grade: { type: "grade", params: { look: "warmFilm", amount: 0.85 } },
    globalEffects: [{ type: "vignette", params: { amount: 0.35 } }, { type: "lightLeakOverlay", params: { hue: 25, amount: 0.25 } }],
    scenes: [
      { id: "open", role: "opener", beats: 8, want: { kind: "any", subject: "face", quality: "best" }, motion: "riseFade",
        text: { slot: "title", animation: "textSlideMask", style: "script" } },
      { id: "moments", role: "montage", beats: 4, repeat: [3, 12], want: { kind: "any" }, motion: "drift",
        transitionIn: { type: "blurDissolve", beats: 1 } },
      { id: "heart", role: "hero", beats: 8, want: { kind: "video", subject: "face" }, motion: "pushIn", speed: 0.6,
        transitionIn: { type: "lightLeak", beats: 1, params: { hue: 25 } } },
      { id: "close", role: "closer", beats: 8, want: { kind: "any", quality: "best" }, motion: "pullOut",
        transitionIn: { type: "dipToBlack", beats: 1 }, text: { slot: "outro", animation: "textSlideMask", style: "script" } },
    ],
  },
  {
    id: "wanderlust", version: 1, name: "Wanderlust", accent: "#3ec5b1",
    description: "Pans that follow each shot, parallax, light leaks and 3D turns, in a vivid travel look.",
    categories: ["travel", "adventure", "explore", "documentary"], bpm: 104,
    grade: { type: "grade", params: { look: "vivid", amount: 0.8 } },
    scenes: [
      { id: "open", role: "opener", beats: 4, want: { kind: "video", motion: "low", quality: "best" }, motion: "tiltUp",
        text: { slot: "title", animation: "textTrackIn", style: "bold" } },
      { id: "journey", role: "build", beats: 2, repeat: [3, 10], want: { kind: "any" }, motion: "follow",
        transitionIn: { type: "slide", beats: 0.5, params: { direction: "left" } }, effects: [{ type: "parallax", params: { depth: 0.4 } }] },
      { id: "wow", role: "hero", beats: 8, want: { kind: "video", motion: "any", quality: "best" }, motion: "swing3d",
        transitionIn: { type: "cube3d", beats: 1, params: { direction: "left" } } },
      { id: "more", role: "montage", beats: 2, repeat: [2, 8], want: { kind: "any" }, motion: "follow",
        transitionIn: { type: "lightLeak", beats: 0.5, params: { hue: 40 } } },
      { id: "close", role: "closer", beats: 4, want: { kind: "any", quality: "best" }, motion: "pullOut",
        transitionIn: { type: "circleReveal", beats: 1 }, text: { slot: "outro", animation: "textTrackIn", style: "bold" } },
    ],
  },
  {
    id: "showcase", version: 1, name: "Showcase", accent: "#7c9cff",
    description: "Clean mask wipes, split screens and bold type in a crisp look. For products, food, real estate and business.",
    categories: ["business", "product", "food", "real estate", "marketing"], bpm: 110,
    grade: { type: "grade", params: { look: "crisp", amount: 0.9 } },
    scenes: [
      { id: "open", role: "opener", beats: 4, want: { kind: "any", quality: "best" }, motion: "pullOut",
        text: { slot: "title", animation: "textSlideMask", style: "bold" } },
      { id: "feature", role: "build", beats: 4, repeat: [2, 8], want: { kind: "any" }, motion: "pushIn",
        transitionIn: { type: "maskWipe", beats: 0.5, params: { direction: "up" } } },
      { id: "split", role: "montage", beats: 4, want: { kind: "image" }, motion: "none",
        transitionIn: { type: "slide", beats: 0.5, params: { direction: "right" } }, effects: [{ type: "splitScreen", params: { panes: 2 } }] },
      { id: "detail", role: "build", beats: 2, repeat: [1, 6], want: { kind: "any" }, motion: "follow",
        transitionIn: { type: "maskWipe", beats: 0.5, params: { direction: "left" } } },
      { id: "close", role: "closer", beats: 6, want: { kind: "any", quality: "best" }, motion: "pushIn",
        transitionIn: { type: "zoomPunch", beats: 0.5 }, text: { slot: "outro", animation: "textTypewriter", style: "mono" } },
    ],
  },
];

/**
 * All templates: 13 flagships (hand-built to the v2 quality standard, one per explorer category)
 * first, then the 5 demos and 95 generated ones, labelled "basic".
 */
export const TEMPLATES: TemplateDef[] = [
  ...FLAGSHIPS,
  ...[...DEMO_TEMPLATES, ...buildFamilies(DEMO_TEMPLATES)].map((t) => ({ ...t, tier: "basic" as const })),
];

export const templateById = (id: string): TemplateDef | undefined => TEMPLATES.find((t) => t.id === id);
