/**
 * The full template library: 20 categories × 5 templates. Each category has a character (tempo,
 * colour look, transition and motion palettes, effects, typography); the 5 templates in a category
 * use 5 different scene structures, so every template differs in rhythm and structure from its
 * siblings and in look and feel from other categories. The 5 hand-made demo templates fill one slot
 * in their categories.
 */
import type { EffectRef } from "../schema/timeline";
import type { SceneDef, TemplateDef } from "./schema";

interface Character {
  category: string;
  bpm: number;
  look: string;
  accent: string;
  transitions: string[];
  motions: string[];
  effects: EffectRef[];
  text: { style: NonNullable<SceneDef["text"]>["style"]; animation: string };
  names: string[];
  blurb: string;
}

const fx = (type: string, params: Record<string, number | string> = {}): EffectRef => ({ type, params });

const CHARACTERS: Character[] = [
  { category: "cinematic", bpm: 86, look: "tealOrange", accent: "#f2a65a", transitions: ["whipPan", "flash", "crossDissolve", "filmBurn"], motions: ["pushIn", "pullOut", "drift", "follow"], effects: [fx("letterbox", { ratio: 2.39 }), fx("filmGrain", { amount: 0.18 })], text: { style: "serif", animation: "textRiseBlur" }, names: ["Silver Screen", "Epic Horizon", "Night Drive", "Monologue"], blurb: "film-look grade, cinema bars and grain" },
  { category: "travel", bpm: 104, look: "vivid", accent: "#3ec5b1", transitions: ["slide", "lightLeak", "cube3d", "circleReveal"], motions: ["follow", "panLeft", "tiltUp", "swing3d"], effects: [fx("parallax", { depth: 0.35 })], text: { style: "bold", animation: "textTrackIn" }, names: ["Passport", "Postcards", "Road Trip", "Island Hop"], blurb: "vivid colour, pans across the view and light leaks" },
  { category: "adventure", bpm: 118, look: "moody", accent: "#e76f51", transitions: ["whipPan", "zoomPunch", "glitch", "slide"], motions: ["pushInFast", "shakeHit", "follow", "punchZoom"], effects: [fx("motionBlur", { amount: 0.45 }), fx("vignette", { amount: 0.35 })], text: { style: "bold", animation: "textPop" }, names: ["Summit", "Wild Trail", "Free Fall", "Basecamp", "Rapids"], blurb: "moody grade, fast pushes and motion blur" },
  { category: "lifestyle", bpm: 100, look: "pastel", accent: "#f7b2bd", transitions: ["crossDissolve", "slide", "maskWipe", "blurDissolve"], motions: ["drift", "pushIn", "follow", "riseFade"], effects: [fx("lightLeakOverlay", { hue: 20, amount: 0.2 })], text: { style: "script", animation: "textSlideMask" }, names: ["Slow Sunday", "Daily Ritual", "Coffee & Co", "Weekend Mood", "Soft Glow"], blurb: "pastel colour, gentle drifts and soft wipes" },
  { category: "fashion", bpm: 124, look: "crisp", accent: "#c77dff", transitions: ["flash", "glitch", "maskWipe", "zoomPunch"], motions: ["punchZoom", "spinIn", "swing3d", "pushInFast"], effects: [fx("rgbSplit", { amount: 0.2 })], text: { style: "bold", animation: "textTrackIn" }, names: ["Runway", "Lookbook", "Editorial", "Street Style", "Vogue Cut"], blurb: "crisp contrast, flashes and RGB-split hits" },
  { category: "family", bpm: 76, look: "warmFilm", accent: "#f4c4c4", transitions: ["blurDissolve", "lightLeak", "crossDissolve", "dipToBlack"], motions: ["drift", "riseFade", "pushIn", "pullOut"], effects: [fx("vignette", { amount: 0.3 }), fx("lightLeakOverlay", { hue: 30, amount: 0.22 })], text: { style: "script", animation: "textSlideMask" }, names: ["Home Movies", "Little Ones", "Together", "Sunday Lunch"], blurb: "warm film look and soft dissolves" },
  { category: "wedding", bpm: 70, look: "warmFilm", accent: "#e9c46a", transitions: ["crossDissolve", "lightLeak", "blurDissolve", "dipToBlack"], motions: ["pushIn", "drift", "pullOut", "riseFade"], effects: [fx("letterbox", { ratio: 2 }), fx("filmGrain", { amount: 0.12 }), fx("lightLeakOverlay", { hue: 40, amount: 0.2 })], text: { style: "script", animation: "textRiseBlur" }, names: ["Ever After", "First Dance", "Vows", "Golden Ring", "Confetti"], blurb: "romantic warm grade, slow motion and light leaks" },
  { category: "celebration", bpm: 126, look: "vivid", accent: "#ff4d6d", transitions: ["flash", "zoomPunch", "spin", "glitch"], motions: ["punchZoom", "spinIn", "shakeHit", "pushInFast"], effects: [fx("rgbSplit", { amount: 0.15 })], text: { style: "bold", animation: "textPop" }, names: ["Party Mode", "Birthday Bash", "Countdown", "Confetti Pop", "Cheers"], blurb: "bright colour, spins and punch zooms" },
  { category: "business", bpm: 108, look: "crisp", accent: "#7c9cff", transitions: ["maskWipe", "slide", "zoomPunch", "crossDissolve"], motions: ["pushIn", "follow", "pullOut", "none"], effects: [], text: { style: "bold", animation: "textSlideMask" }, names: ["Pitch Deck", "Quarterly", "Our Team", "Clean Corporate"], blurb: "clean wipes and bold type" },
  { category: "marketing", bpm: 120, look: "vivid", accent: "#00b4d8", transitions: ["zoomPunch", "maskWipe", "flash", "slide"], motions: ["punchZoom", "pushInFast", "follow", "spinIn"], effects: [fx("vignette", { amount: 0.2 })], text: { style: "bold", animation: "textPop" }, names: ["Launch Day", "Big Sale", "Promo Blast", "Brand Story", "Call to Action"], blurb: "punchy zooms and bold calls to action" },
  { category: "product", bpm: 112, look: "crisp", accent: "#90e0ef", transitions: ["maskWipe", "circleReveal", "slide", "zoomPunch"], motions: ["pushIn", "swing3d", "pullOut", "drift"], effects: [fx("splitScreen", { panes: 2 })], text: { style: "mono", animation: "textTypewriter" }, names: ["Unboxing", "Spec Sheet", "Hero Shot", "Feature Tour", "Minimal"], blurb: "crisp detail, reveals and split screens" },
  { category: "real estate", bpm: 92, look: "natural", accent: "#a7c957", transitions: ["crossDissolve", "slide", "maskWipe", "lightLeak"], motions: ["panLeft", "panRight", "tiltUp", "pushIn"], effects: [fx("vignette", { amount: 0.15 })], text: { style: "serif", animation: "textTrackIn" }, names: ["Open House", "Walkthrough", "Dream Home", "Skyline", "Luxury Listing"], blurb: "smooth pans, natural colour, elegant type" },
  { category: "food", bpm: 102, look: "vivid", accent: "#f4a261", transitions: ["slide", "zoomPunch", "circleReveal", "crossDissolve"], motions: ["pushIn", "drift", "spinIn", "pullOut"], effects: [fx("vignette", { amount: 0.25 })], text: { style: "script", animation: "textPop" }, names: ["Fresh Plate", "Recipe Time", "Street Food", "Sweet Tooth", "Chef's Table"], blurb: "rich colour, close-up pushes and reveals" },
  { category: "sports", bpm: 132, look: "moody", accent: "#ef233c", transitions: ["glitch", "zoomPunch", "whipPan", "flash"], motions: ["shakeHit", "punchZoom", "pushInFast", "follow"], effects: [fx("motionBlur", { amount: 0.5 }), fx("rgbSplit", { amount: 0.18 })], text: { style: "bold", animation: "textPop" }, names: ["Game Day", "Highlight Reel", "Victory", "Overtime", "Final Whistle"], blurb: "hard-hitting cuts, shake hits and glitches" },
  { category: "fitness", bpm: 128, look: "crisp", accent: "#06d6a0", transitions: ["flash", "zoomPunch", "glitch", "slide"], motions: ["punchZoom", "shakeHit", "pushInFast", "spinIn"], effects: [fx("motionBlur", { amount: 0.35 })], text: { style: "bold", animation: "textTrackIn" }, names: ["Beast Mode", "Morning Run", "Gym Session", "Personal Best", "HIIT"], blurb: "energetic cuts on every beat" },
  { category: "photography", bpm: 84, look: "natural", accent: "#adb5bd", transitions: ["crossDissolve", "maskWipe", "dipToBlack", "blurDissolve"], motions: ["drift", "pushIn", "pullOut", "none"], effects: [fx("filmGrain", { amount: 0.1 })], text: { style: "serif", animation: "textTrackIn" }, names: ["Portfolio", "Contact Sheet", "Gallery Wall", "Exposure", "Black Room"], blurb: "calm pacing that lets each photo breathe" },
  { category: "educational", bpm: 96, look: "natural", accent: "#4cc9f0", transitions: ["slide", "maskWipe", "crossDissolve", "circleReveal"], motions: ["pushIn", "follow", "none", "drift"], effects: [], text: { style: "mono", animation: "textTypewriter" }, names: ["Explainer", "Step by Step", "Quick Tips", "Lesson One", "Did You Know"], blurb: "clear slides and typewriter titles" },
  { category: "documentary", bpm: 80, look: "moody", accent: "#8d99ae", transitions: ["dipToBlack", "crossDissolve", "filmBurn", "blurDissolve"], motions: ["pushIn", "drift", "follow", "pullOut"], effects: [fx("letterbox", { ratio: 1.85 }), fx("filmGrain", { amount: 0.2 })], text: { style: "serif", animation: "textTypewriter" }, names: ["Field Notes", "Chapter One", "True Story", "Archive", "The Interview"], blurb: "measured pacing, grain and film burns" },
  { category: "social media", bpm: 128, look: "vivid", accent: "#ff4d6d", transitions: ["flash", "glitch", "zoomPunch", "spin"], motions: ["punchZoom", "spinIn", "shakeHit", "pushInFast"], effects: [fx("rgbSplit", { amount: 0.22 })], text: { style: "bold", animation: "textPop" }, names: ["Trend Cut", "Story Time", "Daily Vlog", "Glow Up"], blurb: "trend-style fast cuts and glitches" },
  { category: "creative motion", bpm: 116, look: "pastel", accent: "#b5179e", transitions: ["cube3d", "spin", "circleReveal", "glitch"], motions: ["swing3d", "spinIn", "follow", "punchZoom"], effects: [fx("parallax", { depth: 0.5 }), fx("rgbSplit", { amount: 0.12 })], text: { style: "bold", animation: "textTrackIn" }, names: ["Kaleido", "Dimension", "Morph", "Neon Dream", "Orbit"], blurb: "3D turns, parallax and playful motion" },
];

type Structure = "story" | "pulse" | "mosaic" | "journey" | "spotlight";
const STRUCTURES: Structure[] = ["story", "pulse", "mosaic", "journey", "spotlight"];
const STRUCTURE_LABEL: Record<Structure, string> = { story: "a story arc", pulse: "fast beat-cut bursts", mosaic: "a montage with split screens", journey: "a journey that builds to a hero shot", spotlight: "features and details in turn" };

/** Scene skeleton for a structure, filled from a character's palettes. */
function scenes(s: Structure, c: Character): SceneDef[] {
  const tr = (i: number, beats: number) => ({ type: c.transitions[i % c.transitions.length], beats });
  const mo = (i: number) => c.motions[i % c.motions.length];
  const title = { slot: "title" as const, style: c.text.style, animation: c.text.animation };
  const outro = { slot: "outro" as const, style: c.text.style, animation: c.text.animation };
  const fast = c.bpm >= 120;
  switch (s) {
    case "story": return [
      { id: "open", role: "opener", beats: 8, want: { kind: "video", motion: "low", quality: "best" }, motion: mo(0), text: title },
      { id: "build", role: "build", beats: 4, repeat: [2, 6], want: { kind: "any" }, motion: mo(1), transitionIn: tr(0, 0.5) },
      { id: "hero", role: "hero", beats: 8, want: { kind: "video", motion: "high", subject: "face", quality: "best" }, motion: mo(2), speed: { ramp: [{ t: 0, v: 1 }, { t: 0.35, v: 0.45, ease: "easeInOut" }, { t: 0.8, v: 0.45 }, { t: 1, v: 1 }] }, transitionIn: tr(1, 0.5) },
      { id: "close", role: "closer", beats: 8, want: { kind: "any", quality: "best" }, motion: "pullOut", transitionIn: tr(3, 1), text: outro },
    ];
    case "pulse": return [
      { id: "hook", role: "opener", beats: 2, want: { kind: "video", motion: "high", quality: "best" }, motion: "punchZoom", text: title },
      { id: "burst", role: "burst", beats: 1, repeat: [4, fast ? 14 : 10], want: { kind: "any", motion: "high" }, motion: mo(0), transitionIn: tr(0, 0.25) },
      { id: "drop", role: "hero", beats: 4, want: { kind: "video", motion: "high" }, motion: "shakeHit", transitionIn: tr(1, 0.5) },
      { id: "burst2", role: "burst", beats: 1, repeat: [2, 8], want: { kind: "any" }, motion: mo(1), transitionIn: tr(2, 0.25) },
      { id: "end", role: "closer", beats: 4, want: { kind: "any", quality: "best" }, motion: "pushInFast", transitionIn: tr(3, 0.5), text: outro },
    ];
    case "mosaic": return [
      { id: "open", role: "opener", beats: 4, want: { kind: "any", quality: "best" }, motion: mo(0), text: title },
      { id: "tiles", role: "montage", beats: 2, repeat: [2, 6], want: { kind: "any" }, motion: mo(1), transitionIn: tr(0, 0.5) },
      { id: "split", role: "montage", beats: 4, want: { kind: "image" }, motion: "none", transitionIn: tr(1, 0.5), effects: [fx("splitScreen", { panes: 2 })] },
      { id: "tiles2", role: "montage", beats: 2, repeat: [1, 6], want: { kind: "any" }, motion: mo(2), transitionIn: tr(2, 0.5) },
      { id: "close", role: "closer", beats: 4, want: { kind: "any", quality: "best" }, motion: "pullOut", transitionIn: tr(3, 0.5), text: outro },
    ];
    case "journey": return [
      { id: "open", role: "opener", beats: 4, want: { kind: "video", motion: "low" }, motion: "tiltUp", text: title },
      { id: "way", role: "build", beats: 2, repeat: [3, 8], want: { kind: "any" }, motion: "follow", transitionIn: tr(0, 0.5) },
      { id: "hero", role: "hero", beats: 8, want: { kind: "video", quality: "best" }, motion: mo(3), transitionIn: tr(1, 1) },
      { id: "more", role: "montage", beats: 2, repeat: [2, 6], want: { kind: "any" }, motion: mo(0), transitionIn: tr(2, 0.5) },
      { id: "close", role: "closer", beats: 4, want: { kind: "any", quality: "best" }, motion: "pullOut", transitionIn: tr(3, 1), text: outro },
    ];
    case "spotlight": return [
      { id: "open", role: "opener", beats: 4, want: { kind: "any", quality: "best" }, motion: "pullOut", text: title },
      { id: "feature", role: "build", beats: 4, repeat: [2, 6], want: { kind: "any" }, motion: mo(0), transitionIn: tr(0, 0.5) },
      { id: "detail", role: "build", beats: 2, repeat: [2, 6], want: { kind: "any" }, motion: mo(1), transitionIn: tr(1, 0.5) },
      { id: "close", role: "closer", beats: 6, want: { kind: "any", quality: "best" }, motion: mo(2), transitionIn: tr(2, 0.5), text: outro },
    ];
  }
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

/** Build the generated templates; `taken` = categories already holding a hand-made template. */
export function buildFamilies(handmade: TemplateDef[]): TemplateDef[] {
  const out: TemplateDef[] = [];
  for (const c of CHARACTERS) {
    const mine = handmade.filter((t) => t.categories[0] === c.category);
    const need = 5 - mine.length;
    // structures a hand-made sibling already uses are skipped, so no two siblings share a shape
    const taken = new Set(mine.map((t) => t.scenes.map((x) => x.role).join(",")));
    const free = STRUCTURES.filter((st) => !taken.has(scenes(st, c).map((x) => x.role).join(",")));
    for (let i = 0; i < need; i++) {
      const s = free[(i + CHARACTERS.indexOf(c)) % free.length];
      const name = c.names[i] ?? `${c.category} ${i + 1}`;
      // tempo varies a little inside a category so siblings differ in rhythm too
      const bpm = c.bpm + [0, 6, -6, 10, -10][i];
      out.push({
        id: `${slug(c.category)}-${slug(name)}`, version: 1, name, accent: c.accent,
        description: `${name[0].toUpperCase()}${name.slice(1)}: ${c.blurb}, told as ${STRUCTURE_LABEL[s]}.`,
        categories: [c.category], bpm,
        grade: { type: "grade", params: { look: c.look, amount: 0.9 } },
        globalEffects: c.effects, scenes: scenes(s, c),
      });
    }
  }
  return out;
}

export const CATEGORIES = CHARACTERS.map((c) => c.category);
