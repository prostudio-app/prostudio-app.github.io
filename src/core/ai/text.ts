/**
 * Rule-based text generation (runs instantly on the device, no download): titles, captions,
 * promotional lines and storytelling sequences built from what the media analysis found (people,
 * scenery, food, animals, vehicles, light and colour) and the template's category. Seeded, so
 * "new ideas" gives different but repeatable suggestions; everything stays editable.
 */
import type { MediaAnalysis } from "../analysis/analyze";

export interface MediaSummary {
  people: number; scenery: number; food: number; animals: number; vehicles: number; objects: number;
  /** average brightness 0..1 and warmth (-1 cool .. 1 warm) */
  brightness: number; warmth: number; count: number;
}

export function summarize(analyses: (MediaAnalysis | undefined)[]): MediaSummary {
  const s: MediaSummary = { people: 0, scenery: 0, food: 0, animals: 0, vehicles: 0, objects: 0, brightness: 0.5, warmth: 0, count: 0 };
  let b = 0, n = 0;
  for (const a of analyses) {
    if (!a) continue;
    s.count++;
    s[a.category === "people" ? "people" : a.category === "food" ? "food" : a.category === "animals" ? "animals" : a.category === "vehicles" ? "vehicles" : a.category === "objects" ? "objects" : "scenery"]++;
    b += a.brightness; n++;
  }
  if (n) s.brightness = b / n;
  return s;
}

export interface TextIdeas { titles: string[]; captions: string[]; promo: string[]; story: string[]; style: string }

const pick = <T,>(arr: T[], r: () => number): T => arr[Math.floor(r() * arr.length) % arr.length];
function rng(seed: number) { let a = seed >>> 0 || 1; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }

const MONTH = () => new Date().toLocaleDateString("en", { month: "long" });
const YEAR = () => String(new Date().getFullYear());

/** Suggestions for an edit. `category` is the template's first category. */
export function textIdeas(sum: MediaSummary, category: string, seed = 1): TextIdeas {
  const r = rng(seed * 7919 + sum.count);
  const main = sum.people >= Math.max(sum.scenery, sum.food, sum.animals, 1) ? "people"
    : sum.food > Math.max(sum.scenery, sum.animals) ? "food"
      : sum.animals > sum.scenery ? "animals"
        : sum.vehicles > sum.scenery ? "vehicles" : "scenery";
  const time = sum.brightness < 0.32 ? "night" : sum.brightness > 0.62 ? "bright" : "golden";
  const T: Record<string, string[]> = {
    people: ["Moments Together", "The Best Days", "With You", "Just Us", "Good Times Only", "Our Story"],
    scenery: ["Where the Road Leads", "Wide Open", "Lost in the View", "Chasing Horizons", "Somewhere Beautiful", "Out There"],
    food: ["Taste of the Day", "Made with Love", "Fresh & Bold", "Table for Two", "Flavour Stories"],
    animals: ["Little Paws, Big Love", "Best Friend", "Wild & Free", "Tiny Adventures"],
    vehicles: ["Ride On", "Full Throttle", "On the Move", "Miles & Memories"],
  };
  const byCat: Record<string, string[]> = {
    wedding: ["Forever Starts Today", "Two Hearts, One Story", "The Day We Said Yes"],
    family: ["Home Is Us", "Little Moments, Big Love", "Family Album"],
    celebration: ["Let's Celebrate", "Cheers to This", "Party Mode: On"],
    travel: ["Passport Diaries", "Postcards from " + MONTH(), "Wander More"],
    adventure: ["No Limits", "Into the Wild", "Go Further"],
    business: ["Built for What's Next", "Our Team, Our Work", "Meet the Makers"],
    marketing: ["Don't Miss This", "New Season, New You", "Now Available"],
    product: ["Designed to Impress", "Meet the New Favourite", "Every Detail Matters"],
    "real estate": ["Welcome Home", "Your Next Address", "Space to Live"],
    food: ["Taste the Season", "From Our Kitchen"],
    sports: ["Game On", "Every Second Counts", "Victory Mode"],
    fitness: ["Stronger Every Day", "No Days Off", "Beast Mode"],
    "social media": ["POV: Best Day Ever", "Wait for It…", "This Is Your Sign"],
    educational: ["Learn This in 30 Seconds", "Quick Tips", "Did You Know?"],
    documentary: ["The Untold Story", "Chapter One", "Field Notes"],
    cinematic: ["A Story in Motion", "Golden Hour", "The Journey"],
  };
  const titles = [...new Set([...(byCat[category] ?? []), ...T[main]])];
  const shuffled = titles.sort(() => r() - 0.5).slice(0, 5);
  const timeWord = time === "night" ? "after dark" : time === "bright" ? "under the sun" : "in golden light";
  const captions = [
    `${MONTH()} ${YEAR()}`, `${pick(["Every", "One", "This"], r)} moment ${timeWord}`, pick(["Made to remember", "Worth every second", "Still smiling", "More of this, please"], r),
    main === "people" ? pick(["Same faces, new memories", "Our favourite people", "Laughs included"], r) : main === "food" ? pick(["Second helpings recommended", "Plated with care"], r) : pick(["Views that stay with you", "The world, slowly", "Breathe it in"], r),
  ];
  const promo = [
    pick(["Limited time only", "Now available", "New collection out now", "Book your spot today"], r),
    pick(["Tap the link to learn more", "See it for yourself", "Your next favourite starts here"], r),
    pick(["Quality you can feel", "Made for every day", "Crafted with care"], r),
  ];
  const chapters = main === "people" ? ["The beginning", "Together", "The best part", "Until next time"] : main === "food" ? ["Fresh ingredients", "In the kitchen", "The first bite", "Seconds?"] : ["Arrival", "Exploring", "The view", "Heading home"];
  const story = chapters.map((c, i) => `Chapter ${i + 1} · ${c}`);
  const style = category === "wedding" || category === "family" ? "script" : category === "social media" || category === "sports" || category === "fitness" ? "impact"
    : category === "cinematic" || category === "documentary" ? "cinematic" : category === "business" || category === "product" ? "headline" : time === "night" ? "neonCity" : "bold";
  return { titles: shuffled, captions, promo, story, style };
}
