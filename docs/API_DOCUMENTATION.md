# Engine API (src/core)

There is no network API: the engine is a set of TypeScript modules that run on the device.

## schema/timeline.ts
- `createEmptyTimeline(aspect = "9:16", fps = 30): Timeline`
- `validateTimeline(value: unknown): string[]` — readable problems; empty = valid.
- `timelineDurationMs(tl): number`
- `ASPECTS`, `TIMELINE_SCHEMA`, `TIMELINE_VERSION`, and all types (`Timeline`, `Clip`, `Track`,
  `Transition`, `Keyframe`, `EffectRef`, …).

## media/probe.ts
- `probeFile(file: File): Promise<ProbedMedia>` — kind, size after rotation, duration, fps,
  rotation, sound, codecs, `decodable`, and a JPEG thumbnail (320 px long edge). Throws a
  readable `Error` for unsupported or unreadable files.

## storage/projects.ts
`ProjectStore` (implemented by `IndexedDBProjectStore`):
- `listProjects()`, `getProject(id)`, `createProject(name, aspect?)`, `saveProject(p)`,
  `deleteProject(id)` — saving refuses invalid timelines.
- `listMedia(projectId)`, `addMedia(projectId, file, probed)`, `removeMedia(mediaId)`,
  `getFile(mediaId)`, `getThumbnail(mediaId)`.

## render/grader.ts
- `createGrader(canvas, prefer = "auto"): Promise<Grader>` — `grader.render(source, settings)`,
  `grader.name` (`WebGPU`, `WebGPU (copy)` or `WebGL2`), `grader.destroy()`.
- `DEFAULTS`, `PRESETS`, `RANGES`.

## export/gradeExport.ts
- `exportGraded(file, settings, { seconds, maxEdge, prefer, onProgress })` →
  `{ file, frames, seconds, elapsed, width, height, backend, audio }`.

## device/caps.ts
- `detectCaps(): Promise<CapRow[]>`, `capsReport(rows, extra): string`.
