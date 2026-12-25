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
  `getFile(mediaId)`, `getThumbnail(mediaId)`, `updateMedia(item)`.

## analysis/analyze.ts (phase 2)
- `analyzeMedia(blob, kind, onProgress?): Promise<MediaAnalysis>`. It returns brightness, contrast,
  sharpness, colourfulness, motion, quality (0–100), focal point (from a face, a detected subject
  or picture detail), thirds score, scene changes, best moments, faces, subjects, a category
  (people/animals/food/vehicles/objects/scenery), per-sample curves and audio loudness.
- `ANALYSIS_VERSION`: results with an older version are recomputed.

## analysis/stats.ts
Pure picture maths: `toGray`, `meanStd`, `sharpness`, `colorfulness`, `histogram`,
`histDistance`, `frameDiff`, `focalPoint`, `sceneChanges`, `frameQuality`, `bestMoments`.

## analysis/vision.ts
- `detect(canvas)`: faces and objects (MediaPipe face detector + EfficientDet-Lite0, on the device).

## effects/catalog.ts (phase 3)
- `EFFECTS`: every transition, clip effect, grade and text animation a template may name, with its
  parameter ranges and defaults. `checkEffect(name, params)`, `withDefaults(name, params)`.

## templates/ (phase 3)
- `schema.ts`: `TemplateDef`, `SceneDef`, `validateTemplate(t)`.
- `motion.ts`: `MOTIONS` (camera-move keyframes), `followMotion(mediaAspect, outputAspect, flip)`.
- `library.ts`: `TEMPLATES` (5 demo templates), `templateById(id)`.

## adapt/adapt.ts (phase 3–4)
- `adaptTemplate(template, media, { output, seed, pins, includeAll, title, outro, beatsMs })` →
  `{ timeline, plan, durationMs }`. It sizes the edit to the media, scores and assigns media to
  scenes, puts cuts on beats, centres transitions on beats, trims videos to their best window,
  slows short clips to fit, crops with the focal point, and adds title and outro text.
- `scoreFor`, `chooseWindow`, `averageSpeed` (used by tests and the storyboard).

## render/ (phase 5)
- `compositor.ts`: `new Compositor(canvas, width, height)`, `render(timeline, ms, media)`,
  `readPixels()`, `destroy()`; `TRANSITION_IDS`.
- `timeline-math.ts`: `valueAt`, `poseAt`, `speedIntegral`, `sourceTimeMs`, `activeAt`, `cropWindow`, `EASE`.
- `media-source.ts`: `BlobMediaSource(assets, maxEdge)`: `frame(assetId, sourceMs, key)`.
- `looks.ts`: `LOOKS`. `text.ts`: `drawText(ctx, clip, local, W, H, bars)`.

## audio/ (phase 6)
- `beats.ts`: `detectBeats(samples, sampleRate)` → `{ bpm, beatsMs, confidence }`; `onsetEnvelope`,
  `estimateTempo`, `trackBeats`, `beatGrid(bpm, durationMs)`.
- `generate.ts`: `generateMusic(style, bpm, durationMs, seed)` → AudioBuffer; `STYLES`, `styleFor(categories)`.
- `mix.ts`: `mixSoundtrack(timeline, sources)` → AudioBuffer; `SoundtrackPlayer` (preview sync).

## export/exportTimeline.ts (phase 8)
- `exportTimeline(timeline, assets, { quality, fps, codec, audio, onProgress, signal }, name)` →
  `{ file, width, height, fps, codec, frames, seconds, elapsed, audio, notes }`; `exportSize`.

## edit/ops.ts (phase 7)
- `moveClip`, `trimClip`, `splitClip`, `deleteClip`, `setTransition`, `setMotion`, `toggleEffect`,
  `setLook`, `setSpeed`, `setText`, `replaceMedia`, `reflow`: each returns a new timeline.
- `History`: `push`, `undo`, `redo`, `canUndo`, `canRedo`.

## templates/families.ts (phase 10)
- `buildFamilies(handmade)`: the 95 generated templates; `CATEGORIES` (20).

## render/grader.ts
- `createGrader(canvas, prefer = "auto"): Promise<Grader>` — `grader.render(source, settings)`,
  `grader.name` (`WebGPU`, `WebGPU (copy)` or `WebGL2`), `grader.destroy()`.
- `DEFAULTS`, `PRESETS`, `RANGES`.

## export/gradeExport.ts
- `exportGraded(file, settings, { seconds, maxEdge, prefer, onProgress })` →
  `{ file, frames, seconds, elapsed, width, height, backend, audio }`.

## device/caps.ts
- `detectCaps(): Promise<CapRow[]>`, `capsReport(rows, extra): string`.
