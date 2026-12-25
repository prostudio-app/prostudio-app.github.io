import type { EditSettings, MediaItem, Project } from "../core/storage/projects";
import type { AdaptMedia, AdaptResult } from "../core/adapt/adapt";
import { adaptTemplate } from "../core/adapt/adapt";
import { templateById } from "../core/templates/library";
import { store } from "./store";

/** Media the engine can use: photos and videos this phone can decode. */
export const usableMedia = (media: MediaItem[]): AdaptMedia[] =>
  media.filter((m) => m.kind === "image" || (m.kind === "video" && m.decodable)).map((m) => ({
    id: m.id, kind: m.kind as "image" | "video", name: m.name, width: m.width, height: m.height, durationMs: m.durationMs, hasAudio: m.hasAudio, analysis: m.analysis,
  }));

export const defaultOutro = () => new Date().toLocaleDateString(undefined, { month: "long", year: "numeric" });

/** Run the adaptation engine with the project's settings, save the timeline, return the plan. */
export async function generateEdit(project: Project, media: MediaItem[], edit: EditSettings): Promise<{ project: Project; result: AdaptResult }> {
  const t = templateById(edit.templateId);
  if (!t) throw new Error(`Unknown template ${edit.templateId}`);
  const result = adaptTemplate(t, usableMedia(media), {
    output: project.timeline.output, seed: edit.seed, pins: edit.pins, includeAll: edit.includeAll, title: edit.title, outro: edit.outro,
  });
  const next: Project = { ...project, timeline: result.timeline, edit };
  await store.saveProject(next);
  return { project: next, result };
}
