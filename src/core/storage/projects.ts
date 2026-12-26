/**
 * Projects and their media, stored on the device in IndexedDB (no server, nothing uploaded).
 * The ProjectStore interface is what the app uses; an S3/cloud implementation can be added later
 * without changing the screens.
 */
import { createEmptyTimeline, migrateTimeline, validateTimeline, type AspectRatio, type Timeline } from "../schema/timeline";
import type { ProbedMedia } from "../media/probe";
import type { MediaAnalysis } from "../analysis/analyze";
import { newId } from "../util/id";

export interface MediaItem extends Omit<ProbedMedia, "thumbnail"> {
  id: string;
  projectId: string;
  addedAt: number;
  /** order in the project's media list */
  order: number;
  /** filled in by the analysis engine after import (phase 2) */
  analysis?: MediaAnalysis;
}

/** The choices that produced the project's timeline, so it can be regenerated or tweaked. */
export interface EditSettings {
  templateId: string;
  seed: number;
  /** scene instance id → media id chosen by the user ("your pick") */
  pins: Record<string, string>;
  /** the other scenes' media, frozen when the user replaced one scene so only that scene changes */
  locked?: Record<string, string>;
  includeAll: boolean;
  title: string;
  outro: string;
  /** soundtrack: built-in generated style, the user's own song (with its detected beats), or none */
  music?: MusicChoice;
  /** true once the user changed the timeline in the advanced editor: no automatic regeneration */
  manual?: boolean;
  /** the total length the user chose (ms), or null/absent for "the template decides" */
  durationMs?: number | null;
  /** caption and chapter lines; absent = generated from the media and the template */
  captions?: string[];
  chapters?: string[];
  /** keep the media list order through the middle of the edit */
  keepOrder?: boolean;
  /** v3 era look over the whole edit (absent = the template's own look) */
  era?: "vintage" | "retro" | "modern" | "futuristic";
}

export type MusicChoice =
  | { kind: "auto" }
  | { kind: "generated"; style: "cinematic" | "energetic" | "soft" | "travel" | "corporate" }
  | { kind: "upload"; mediaId: string; bpm: number; beatsMs: number[]; dropsMs?: number[]; offsetMs?: number }
  | { kind: "none" };

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  timeline: Timeline;
  edit?: EditSettings;
}

export interface ProjectStore {
  listProjects(): Promise<Project[]>;
  getProject(id: string): Promise<Project | null>;
  createProject(name: string, aspect?: AspectRatio): Promise<Project>;
  saveProject(p: Project): Promise<void>;
  deleteProject(id: string): Promise<void>;
  listMedia(projectId: string): Promise<MediaItem[]>;
  addMedia(projectId: string, file: File, probed: ProbedMedia): Promise<MediaItem>;
  removeMedia(mediaId: string): Promise<void>;
  /** save changed facts about a media item (for example its analysis) */
  updateMedia(item: MediaItem): Promise<void>;
  getFile(mediaId: string): Promise<Blob | null>;
  getThumbnail(mediaId: string): Promise<Blob | null>;
}

const DB_NAME = "prostudio";
const DB_VERSION = 1;
type StoreName = "projects" | "media" | "files" | "thumbs";

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((ok, bad) => { r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
}
function done(tx: IDBTransaction): Promise<void> {
  return new Promise((ok, bad) => { tx.oncomplete = () => ok(); tx.onerror = () => bad(tx.error); tx.onabort = () => bad(tx.error ?? new Error("transaction aborted")); });
}

export class IndexedDBProjectStore implements ProjectStore {
  private dbp: Promise<IDBDatabase> | null = null;
  constructor(private readonly dbName = DB_NAME) {}

  private db(): Promise<IDBDatabase> {
    if (!this.dbp) {
      this.dbp = new Promise((ok, bad) => {
        const r = indexedDB.open(this.dbName, DB_VERSION);
        r.onupgradeneeded = () => {
          const db = r.result;
          db.createObjectStore("projects", { keyPath: "id" });
          db.createObjectStore("media", { keyPath: "id" }).createIndex("byProject", "projectId");
          db.createObjectStore("files"); // key = media id, value = Blob
          db.createObjectStore("thumbs"); // key = media id, value = Blob
        };
        r.onsuccess = () => ok(r.result);
        r.onerror = () => bad(r.error);
      });
    }
    return this.dbp;
  }

  private async tx(stores: StoreName[], mode: IDBTransactionMode) {
    return (await this.db()).transaction(stores, mode);
  }

  async listProjects(): Promise<Project[]> {
    const t = await this.tx(["projects"], "readonly");
    const all = await req(t.objectStore("projects").getAll() as IDBRequest<Project[]>);
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getProject(id: string): Promise<Project | null> {
    const t = await this.tx(["projects"], "readonly");
    const p = (await req(t.objectStore("projects").get(id))) as Project | undefined;
    if (!p) return null;
    p.timeline = migrateTimeline(p.timeline); // projects saved by older versions keep working
    const errs = validateTimeline(p.timeline);
    if (errs.length) throw new Error(`Project "${p.name}" has an invalid timeline: ${errs[0]}`);
    return p;
  }

  async createProject(name: string, aspect: AspectRatio = "9:16"): Promise<Project> {
    const now = Date.now();
    const p: Project = { id: newId(), name, createdAt: now, updatedAt: now, timeline: createEmptyTimeline(aspect) };
    await this.saveProject(p, false);
    return p;
  }

  async saveProject(p: Project, touch = true): Promise<void> {
    const errs = validateTimeline(p.timeline);
    if (errs.length) throw new Error(`Refusing to save an invalid timeline: ${errs[0]}`);
    if (touch) p.updatedAt = Date.now();
    const t = await this.tx(["projects"], "readwrite");
    t.objectStore("projects").put(p);
    await done(t);
  }

  async deleteProject(id: string): Promise<void> {
    const media = await this.listMedia(id);
    const t = await this.tx(["projects", "media", "files", "thumbs"], "readwrite");
    t.objectStore("projects").delete(id);
    for (const m of media) for (const s of ["media", "files", "thumbs"] as const) t.objectStore(s).delete(m.id);
    await done(t);
  }

  async listMedia(projectId: string): Promise<MediaItem[]> {
    const t = await this.tx(["media"], "readonly");
    const all = await req(t.objectStore("media").index("byProject").getAll(projectId) as IDBRequest<MediaItem[]>);
    return all.sort((a, b) => a.order - b.order);
  }

  async addMedia(projectId: string, file: File, probed: ProbedMedia): Promise<MediaItem> {
    const existing = await this.listMedia(projectId);
    const { thumbnail, ...facts } = probed;
    const item: MediaItem = { ...facts, id: newId(), projectId, addedAt: Date.now(), order: existing.length ? existing[existing.length - 1].order + 1 : 0 };
    const t = await this.tx(["media", "files", "thumbs"], "readwrite");
    t.objectStore("media").put(item);
    // store the bytes as a plain Blob: some Safari versions can't keep File objects in IndexedDB
    t.objectStore("files").put(new Blob([file], { type: file.type }), item.id);
    if (thumbnail) t.objectStore("thumbs").put(thumbnail, item.id);
    await done(t);
    return item;
  }

  async removeMedia(mediaId: string): Promise<void> {
    const t = await this.tx(["media", "files", "thumbs"], "readwrite");
    for (const s of ["media", "files", "thumbs"] as const) t.objectStore(s).delete(mediaId);
    await done(t);
  }

  async updateMedia(item: MediaItem): Promise<void> {
    const t = await this.tx(["media"], "readwrite");
    const exists = await req(t.objectStore("media").getKey(item.id));
    if (exists === undefined) return; // removed meanwhile: don't bring it back
    t.objectStore("media").put(item);
    await done(t);
  }

  async getFile(mediaId: string): Promise<Blob | null> {
    const t = await this.tx(["files"], "readonly");
    return ((await req(t.objectStore("files").get(mediaId))) as Blob | undefined) ?? null;
  }

  async getThumbnail(mediaId: string): Promise<Blob | null> {
    const t = await this.tx(["thumbs"], "readonly");
    return ((await req(t.objectStore("thumbs").get(mediaId))) as Blob | undefined) ?? null;
  }
}
