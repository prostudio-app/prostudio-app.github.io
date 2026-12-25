import { IndexedDBProjectStore, type ProjectStore } from "../core/storage/projects";

/** The one project store the app uses (on-device IndexedDB). */
export const store: ProjectStore = new IndexedDBProjectStore();
