/**
 * Pro Studio timeline schema, version 1.
 *
 * The timeline is THE contract of the product: the template engine writes it, the preview and the
 * exporter read it, and the future Android/iOS apps will read the same JSON with their own
 * renderers. It is plain data (no classes, no functions) so it survives JSON round-trips and can be
 * stored, diffed and versioned. Times are integer milliseconds on the output timeline.
 * See docs/TIMELINE_SCHEMA.md for the full description.
 */

export const TIMELINE_SCHEMA = "prostudio.timeline" as const;
export const TIMELINE_VERSION = 2 as const;
/** versions this app can read (older ones are migrated on load) */
export const READABLE_VERSIONS = [1, 2] as const;

export type Id = string;
export type AspectRatio = "9:16" | "16:9" | "1:1" | "4:5";
export type FrameRate = 24 | 30 | 60;
export type MediaKind = "image" | "video" | "audio";

/** Output sizes per aspect ratio at the "1080p" quality step (short edge 1080). */
export const ASPECTS: Record<AspectRatio, { width: number; height: number }> = {
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1920, height: 1080 },
  "1:1": { width: 1080, height: 1080 },
  "4:5": { width: 1080, height: 1350 },
};

export interface OutputSpec {
  aspect: AspectRatio;
  width: number;
  height: number;
  fps: FrameRate;
}

/** A source file used by the timeline. Analysis results (phase 2) are attached here. */
export interface AssetRef {
  id: Id;
  kind: MediaKind;
  name: string;
  /** natural size after rotation, in pixels (0 for audio) */
  width: number;
  height: number;
  /** 0 for images */
  durationMs: number;
  hasAudio: boolean;
}

export type Easing = "linear" | "easeIn" | "easeOut" | "easeInOut" | "easeOutBack" | "easeInExpo" | "easeOutExpo" | "step" | "glide";

/** One animated value: keyframe times are 0..1 of the clip's duration, so animations survive retiming. */
export interface Keyframe {
  t: number;
  v: number;
  ease?: Easing;
}
export type AnimatableProp = "x" | "y" | "scale" | "rotation" | "rotationY" | "opacity" | "blur";
export type Keyframes = Partial<Record<AnimatableProp, Keyframe[]>>;

/** A reference to an effect in the effect library (phase 5) with its settings. */
export interface EffectRef {
  type: string;
  params: Record<string, number | string | boolean>;
}

/** Playback speed: a constant, or a ramp over the clip's own 0..1 time. */
export type Speed = number | { ramp: Keyframe[] };

/** Full text styling (v2). Every field is optional; the style preset fills the rest. */
export interface TextStyle {
  font?: string;
  /** size as a fraction of the frame's short edge (0.02 .. 0.25) */
  size?: number;
  color?: string;
  /** two colours for a gradient fill */
  gradient?: [string, string];
  /** centre of the text block, 0..1 of the frame */
  x?: number;
  y?: number;
  align?: "left" | "center" | "right";
  background?: string | null;
  shadow?: boolean;
  outline?: string | null;
  /** look of the letters */
  effect?: "none" | "neon" | "glow" | "3d" | "gradient";
  weight?: number;
  uppercase?: boolean;
  letterSpacing?: number;
}

export type TextLayout = "title" | "subtitle" | "lowerThird" | "callout" | "social" | "caption";

export interface TextSpec {
  content: string;
  style: string;
  /** reference into the typography/animation library */
  animation?: string;
  /** v2: detailed styling and layout */
  styleDef?: TextStyle;
  layout?: TextLayout;
  /** second line (lower thirds, callouts) */
  sub?: string;
}

/** v2: overlays drawn by the engine itself (no media file) */
export interface GeneratorSpec {
  type: "particles" | "bokeh" | "lensFlare" | "lightSweep" | "dust" | "confetti";
  params: Record<string, number | string | boolean>;
}

export interface Clip {
  id: Id;
  /** media clips point at an asset; text and generated clips don't */
  assetId?: Id;
  startMs: number;
  durationMs: number;
  /** where in the source the clip starts (video only) and how fast it plays */
  source: { inMs: number; speed: Speed };
  /** how the media fills the frame; focal point 0..1 keeps the subject in view when cropping */
  fit: "cover" | "contain";
  focal: { x: number; y: number };
  keyframes: Keyframes;
  effects: EffectRef[];
  text?: TextSpec;
  /** the template scene this clip fills; lets "replace media" keep the scene's animation */
  sceneId?: string;
  /** v2: sound level of this clip (0..2, 1 = as recorded) and fades */
  volume?: number;
  fadeInMs?: number;
  fadeOutMs?: number;
  /** v2: overlay clips: generated element, placement box (0..1) and blend mode */
  generator?: GeneratorSpec;
  box?: { x: number; y: number; w: number; h: number };
  blend?: "normal" | "screen" | "add" | "multiply";
}

export type TrackKind = "video" | "overlay" | "text" | "audio";
export interface Track {
  id: Id;
  kind: TrackKind;
  clips: Clip[];
}

/** A transition joins the end of one clip to the start of the next one on the same track. */
export interface Transition {
  id: Id;
  trackId: Id;
  fromClipId: Id;
  toClipId: Id;
  type: string;
  durationMs: number;
  params: Record<string, number | string | boolean>;
}

export interface MusicSpec {
  assetId: Id;
  /** where in the song the video starts */
  inMs: number;
  gainDb: number;
  /** beat times in ms on the output timeline (phase 6) */
  beatsMs: number[];
  /** v2: big moments in the music (energy rises after quieter parts) */
  dropsMs?: number[];
  /** v2: manual nudge of the beat grid, ms */
  beatOffsetMs?: number;
}

export interface Timeline {
  schema: typeof TIMELINE_SCHEMA;
  version: typeof TIMELINE_VERSION;
  output: OutputSpec;
  assets: Record<Id, AssetRef>;
  tracks: Track[];
  transitions: Transition[];
  music?: MusicSpec;
  /** which template (and template version) produced this timeline, if any */
  template?: { id: string; version: number };
  /** v2: the length the user asked for, if any */
  targetDurationMs?: number;
}

/** Bring an older timeline up to the current version (v1 → v2 adds only optional fields). */
export function migrateTimeline(tl: Timeline | (Omit<Timeline, "version"> & { version: number })): Timeline {
  if (tl.version === TIMELINE_VERSION) return tl as Timeline;
  if (tl.version === 1) return { ...(tl as Omit<Timeline, "version">), version: TIMELINE_VERSION } as Timeline;
  return tl as Timeline;
}

export function createEmptyTimeline(aspect: AspectRatio = "9:16", fps: FrameRate = 30): Timeline {
  return {
    schema: TIMELINE_SCHEMA,
    version: TIMELINE_VERSION,
    output: { aspect, ...ASPECTS[aspect], fps },
    assets: {},
    tracks: [{ id: "main", kind: "video", clips: [] }],
    transitions: [],
  };
}

/** Total length: the end of the last clip on any track. */
export function timelineDurationMs(tl: Timeline): number {
  let end = 0;
  for (const tr of tl.tracks) for (const c of tr.clips) end = Math.max(end, c.startMs + c.durationMs);
  return end;
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Check a timeline (for example one loaded from storage or written by another app version).
 * Returns a list of readable problems; an empty list means valid.
 */
export function validateTimeline(tl: unknown): string[] {
  const errs: string[] = [];
  const t = tl as Partial<Timeline> | null;
  if (!t || typeof t !== "object") return ["timeline is not an object"];
  if (t.schema !== TIMELINE_SCHEMA) errs.push(`schema must be "${TIMELINE_SCHEMA}"`);
  if (t.version !== TIMELINE_VERSION) errs.push(`unsupported version ${String(t.version)} (this app reads ${TIMELINE_VERSION}; migrate older ones with migrateTimeline)`);
  const o = t.output;
  if (!o || !(o.aspect in ASPECTS) || !isNum(o.width) || !isNum(o.height) || ![24, 30, 60].includes(o.fps as number)) errs.push("output must have a valid aspect, size and fps (24/30/60)");
  if (!t.assets || typeof t.assets !== "object") errs.push("assets must be an object");
  if (!Array.isArray(t.tracks)) return errs.concat("tracks must be an array");
  const clipIds = new Map<string, string>();
  for (const tr of t.tracks) {
    if (!tr || !tr.id || !["video", "overlay", "text", "audio"].includes(tr.kind)) { errs.push("every track needs an id and a valid kind"); continue; }
    if (!Array.isArray(tr.clips)) { errs.push(`track ${tr.id}: clips must be an array`); continue; }
    for (const c of tr.clips) {
      const where = `track ${tr.id}, clip ${c?.id ?? "?"}`;
      if (!c?.id) errs.push(`${where}: missing id`);
      else if (clipIds.has(c.id)) errs.push(`${where}: duplicate clip id`);
      else clipIds.set(c.id, tr.id);
      if (!isNum(c.startMs) || c.startMs < 0) errs.push(`${where}: startMs must be ≥ 0`);
      if (!isNum(c.durationMs) || c.durationMs <= 0) errs.push(`${where}: durationMs must be > 0`);
      if (c.assetId && t.assets && !(c.assetId in t.assets)) errs.push(`${where}: unknown asset ${c.assetId}`);
      if (!c.assetId && !c.text && !c.generator) errs.push(`${where}: needs an asset, text or a generator`);
      if (c.volume !== undefined && (!isNum(c.volume) || c.volume < 0 || c.volume > 2)) errs.push(`${where}: volume must be 0..2`);
      for (const [prop, kfs] of Object.entries(c.keyframes ?? {})) {
        if (!Array.isArray(kfs) || kfs.some((k) => !isNum(k.t) || k.t < 0 || k.t > 1 || !isNum(k.v))) errs.push(`${where}: keyframes for ${prop} need t in 0..1 and a number v`);
      }
    }
  }
  for (const x of t.transitions ?? []) {
    if (clipIds.get(x.fromClipId) !== x.trackId || clipIds.get(x.toClipId) !== x.trackId) errs.push(`transition ${x.id}: both clips must exist on track ${x.trackId}`);
    if (!isNum(x.durationMs) || x.durationMs <= 0) errs.push(`transition ${x.id}: durationMs must be > 0`);
  }
  if (t.music && !(t.music.assetId in (t.assets ?? {}))) errs.push("music points at an unknown asset");
  return errs;
}
