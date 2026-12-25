import type { EditSettings, MediaItem, Project } from "../core/storage/projects";
import type { AdaptMedia, AdaptResult } from "../core/adapt/adapt";
import { adaptTemplate } from "../core/adapt/adapt";
import { templateById } from "../core/templates/library";
import { beatGrid } from "../core/audio/beats";
import { generateMusic, styleFor, type MusicStyle } from "../core/audio/generate";
import type { SoundSources } from "../core/audio/mix";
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

export async function generateEdit(project: Project, media: MediaItem[], edit: EditSettings): Promise<{ project: Project; result: AdaptResult }> {
  const t = templateById(edit.templateId);
  if (!t) throw new Error(`Unknown template ${edit.templateId}`);
  const music = edit.music ?? { kind: "auto" };
  const song = music.kind === "upload" ? media.find((m) => m.id === music.mediaId) : undefined;
  const beatsMs = music.kind === "upload" && song && music.beatsMs.length > 8 ? music.beatsMs : undefined;
  const result = adaptTemplate(t, usableMedia(media), {
    output: project.timeline.output, seed: edit.seed, pins: edit.pins, includeAll: edit.includeAll, title: edit.title, outro: edit.outro, beatsMs,
  });
  const tl = result.timeline;
  const style = musicStyle(t, edit);
  if (style) {
    // generated music: its beats are exactly the template's beat grid the edit was cut to
    const id = `gen-${style}-${t.bpm}-${edit.seed}`;
    tl.assets[id] = { id, kind: "audio", name: `Built-in · ${style}`, width: 0, height: 0, durationMs: result.durationMs + 2000, hasAudio: true };
    tl.music = { assetId: id, inMs: 0, gainDb: -1, beatsMs: beatGrid(t.bpm, result.durationMs) };
  } else if (music.kind === "upload" && song) {
    tl.assets[song.id] = { id: song.id, kind: "audio", name: song.name, width: 0, height: 0, durationMs: song.durationMs, hasAudio: true };
    tl.music = { assetId: song.id, inMs: 0, gainDb: -1, beatsMs: music.beatsMs.filter((b) => b <= result.durationMs) };
  }
  const next: Project = { ...project, timeline: result.timeline, edit };
  await store.saveProject(next);
  return { project: next, result };
}

/** Decoded sound for the mixer: generated music, uploaded songs and the clips' own sound (cached). */
const decoded = new Map<string, Promise<AudioBuffer | null>>();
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
    if (!decoded.has(key)) {
      decoded.set(key, m
        ? generateMusic(m[1] as MusicStyle, +m[2], len, +m[3])
        : store.getFile(assetId).then((b) => (b ? decodeBlob(b) : null)));
    }
    return decoded.get(key)!;
  },
  clipSound(assetId) {
    const key = "clip:" + assetId;
    if (!decoded.has(key)) decoded.set(key, store.getFile(assetId).then((b) => (b ? decodeBlob(b) : null)));
    return decoded.get(key)!;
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
