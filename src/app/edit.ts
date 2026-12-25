import { summarize, textIdeas } from "../core/ai/text";
import type { EditSettings, MediaItem, Project } from "../core/storage/projects";
import type { AdaptMedia, AdaptResult } from "../core/adapt/adapt";
import { adaptTemplate } from "../core/adapt/adapt";
import { templateById } from "../core/templates/library";
import { beatGrid } from "../core/audio/beats";
import { generateMusic, styleFor, type MusicStyle } from "../core/audio/generate";
import type { SoundSources } from "../core/audio/mix";
import type { AssetBlob, SubjectMaskData } from "../core/render/media-source";
import type { TemplateDef } from "../core/templates/schema";
import { store } from "./store";

/** Media the engine can use: photos and videos this phone can decode. */
export const usableMedia = (media: MediaItem[]): AdaptMedia[] =>
  media.filter((m) => m.kind === "image" || (m.kind === "video" && m.decodable)).map((m) => ({
    id: m.id, kind: m.kind as "image" | "video", name: m.name, width: m.width, height: m.height, durationMs: m.durationMs, hasAudio: m.hasAudio, analysis: m.analysis,
  }));

export const defaultOutro = () => new Date().toLocaleDateString(undefined, { month: "long", year: "numeric" });

/** Run the adaptation engine with the project's settings, save the timeline, return the plan. */
export const musicStyle = (t: TemplateDef, edit: EditSettings): MusicStyle | null => {
  const m = edit.music ?? { kind: "auto" };
  return m.kind === "auto" ? styleFor(t.categories) : m.kind === "generated" ? m.style : null;
};

/** Caption and chapter lines: the user's own, or ideas generated from the media and the template. */
export function textFor(t: TemplateDef, media: MediaItem[], edit: EditSettings): { captions: string[]; chapters: string[] } {
  const ideas = textIdeas(summarize(usableMedia(media).map((m) => m.analysis)), t.categories[0], edit.seed);
  return { captions: edit.captions?.length ? edit.captions : ideas.captions, chapters: edit.chapters?.length ? edit.chapters : ideas.story };
}

export async function generateEdit(project: Project, media: MediaItem[], edit: EditSettings): Promise<{ project: Project; result: AdaptResult }> {
  const t = templateById(edit.templateId);
  if (!t) throw new Error(`Unknown template ${edit.templateId}`);
  const music = edit.music ?? { kind: "auto" };
  const song = music.kind === "upload" ? media.find((m) => m.id === music.mediaId) : undefined;
  // your own song: its detected beats and drops, nudged by the manual offset
  const off = music.kind === "upload" ? music.offsetMs ?? 0 : 0;
  const beatsMs = music.kind === "upload" && song && music.beatsMs.length > 8 ? music.beatsMs.map((b) => b + off).filter((b) => b >= 0) : undefined;
  const style0 = musicStyle(t, edit);
  const beat = 60000 / t.bpm;
  // built-in music: the drums come in after the first bar, then every 16 beats a new section starts
  const dropsMs = music.kind === "upload" ? (music.dropsMs ?? []).map((d) => d + off) : style0 ? Array.from({ length: 12 }, (_, i) => Math.round((4 + i * 16) * beat)) : [];
  const result = adaptTemplate(t, usableMedia(media), {
    output: project.timeline.output, seed: edit.seed, pins: { ...edit.locked, ...edit.pins }, includeAll: edit.includeAll, title: edit.title, outro: edit.outro, beatsMs,
    targetDurationMs: edit.durationMs ?? undefined, dropsMs, ...textFor(t, media, edit), keepOrder: edit.keepOrder,
  });
  const tl = result.timeline;
  const style = musicStyle(t, edit);
  if (style) {
    // generated music: its beats are exactly the template's beat grid the edit was cut to
    const id = `gen-${style}-${t.bpm}-${edit.seed}`;
    tl.assets[id] = { id, kind: "audio", name: `Built-in · ${style}`, width: 0, height: 0, durationMs: result.durationMs + 2000, hasAudio: true };
    tl.music = { assetId: id, inMs: 0, gainDb: -1, beatsMs: beatGrid(t.bpm, result.durationMs), dropsMs: dropsMs.filter((d) => d <= result.durationMs) };
  } else if (music.kind === "upload" && song) {
    tl.assets[song.id] = { id: song.id, kind: "audio", name: song.name, width: 0, height: 0, durationMs: song.durationMs, hasAudio: true };
    tl.music = { assetId: song.id, inMs: 0, gainDb: -1, beatsMs: (beatsMs ?? []).filter((b) => b <= result.durationMs), dropsMs: dropsMs.filter((d) => d <= result.durationMs), beatOffsetMs: off };
  }
  const next: Project = { ...project, timeline: result.timeline, edit };
  await store.saveProject(next);
  return { project: next, result };
}

/** Stored files, read once per app session and shared by every screen. */
const blobCache = new Map<string, Promise<Blob | null>>();
export const getMediaBlob = (mediaId: string): Promise<Blob | null> => {
  if (!blobCache.has(mediaId)) blobCache.set(mediaId, store.getFile(mediaId));
  return blobCache.get(mediaId)!;
};
/** A photo's stored subject cut-out, decoded once (base64 → bytes). */
const masks = new Map<string, SubjectMaskData | null>();
function maskOf(m: MediaItem): SubjectMaskData | null {
  const sm = m.analysis?.subjectMask;
  const key = `${m.id}|${sm ? sm.data.length : 0}`; // re-decode once analysis adds a mask
  if (!masks.has(key)) masks.set(key, sm ? { w: sm.w, h: sm.h, data: Uint8Array.from(atob(sm.data), (ch) => ch.charCodeAt(0)) } : null);
  return masks.get(key)!;
}

/** The compositor's view of a project's media: kind + file for an asset id. */
export const assetBlobFor = (media: MediaItem[]) => {
  const byId = new Map(media.map((m) => [m.id, m]));
  return async (assetId: string): Promise<AssetBlob | null> => {
    const m = byId.get(assetId);
    const blob = m ? await getMediaBlob(assetId) : null;
    return m && blob ? { kind: m.kind === "video" ? "video" : "image", blob, mask: maskOf(m) } : null;
  };
};

/**
 * Decoded sound for the mixer: generated music, uploaded songs and the clips' own sound. A small
 * least-recently-used cache: every regenerate can make a new track (~14 MB for 40 s), so old
 * ones are dropped instead of piling up in memory.
 */
const decoded = new Map<string, Promise<AudioBuffer | null>>();
const MAX_DECODED = 6;
function remember(key: string, make: () => Promise<AudioBuffer | null>): Promise<AudioBuffer | null> {
  const hit = decoded.get(key);
  if (hit) { decoded.delete(key); decoded.set(key, hit); return hit; }
  while (decoded.size >= MAX_DECODED) decoded.delete(decoded.keys().next().value!);
  const p = make();
  decoded.set(key, p);
  return p;
}
let decoderCtx: OfflineAudioContext | null = null;
async function decodeBlob(blob: Blob): Promise<AudioBuffer | null> {
  decoderCtx ??= new OfflineAudioContext(2, 48000, 48000);
  try { return await decoderCtx.decodeAudioData(await blob.arrayBuffer()); } catch { return null; }
}
export const soundSources: SoundSources = {
  music(assetId, durationMs) {
    const m = /^gen-(\w+)-(\d+(?:\.\d+)?)-(\d+)$/.exec(assetId);
    // generated music is composed only as long as the edit needs (rounded up to 5 s for reuse)
    const len = Math.ceil((durationMs + 1000) / 5000) * 5000;
    const key = m ? `${assetId}@${len}` : assetId;
    return remember(key, () => (m ? generateMusic(m[1] as MusicStyle, +m[2], len, +m[3]) : getMediaBlob(assetId).then((b) => (b ? decodeBlob(b) : null))));
  },
  clipSound(assetId) {
    return remember("clip:" + assetId, () => getMediaBlob(assetId).then((b) => (b ? decodeBlob(b) : null)));
  },
};

/** Mono samples of a song for beat detection (22 kHz is plenty). */
export async function songSamples(blob: Blob): Promise<{ samples: Float32Array; sampleRate: number } | null> {
  const buf = await decodeBlob(blob);
  if (!buf) return null;
  const rate = 22050, len = Math.floor(buf.duration * rate);
  const ctx = new OfflineAudioContext(1, Math.max(1, len), rate);
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.connect(ctx.destination);
  s.start();
  const r = await ctx.startRendering();
  return { samples: r.getChannelData(0), sampleRate: rate };
}
