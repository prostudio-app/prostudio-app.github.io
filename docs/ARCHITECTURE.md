# Architecture

## Constraints that shape everything

1. **Free for users and for us.** No servers that bill monthly, no paid APIs, no watermarks,
   no account. The site is static (GitHub Pages) and all work runs on the user's device.
2. **Phone first.** The main user edits on an iPhone in Safari; Android Chrome and laptops
   must work too. Memory and battery are limited, so heavy work is chunked and cancellable.
3. **One timeline contract.** The template engine *writes* a timeline (JSON, versioned); the
   preview and the exporter *read* the same timeline with the same renderer, so the exported
   file matches the preview. Future Android/iOS apps read the same JSON.

## Why not the suggested server stack

The original brief suggested Next.js + FastAPI + PostgreSQL + Redis/Celery + FFmpeg workers.
That stack needs servers that cost money every month and upload users' media to them. The
browser now has every needed primitive:

| Brief | Used instead | Why |
|---|---|---|
| FFmpeg decode/encode | WebCodecs via Mediabunny | hardware decode/encode on the phone, no upload |
| FFmpeg filter graphs | GPU compositor (WebGL2, WebGPU after a self-test) | real-time preview *and* export from one code path |
| OpenCV / PySceneDetect | analysis in Web Workers (+ MediaPipe vision) | runs on the device |
| Celery/Redis jobs | Web Workers, cancellable tasks | no queue server |
| PostgreSQL | IndexedDB behind a `ProjectStore` interface | a cloud store can be added later |
| Next.js | Vite + React | static site; Next.js features need a server |
| Remotion | own renderer | company licence over 3 people; server/Lambda rendering |

A server can still be added later (cloud projects, sharing) without touching the engine.

## Modules

```
src/core/            framework-free engine (no React) — reusable by mobile adapters
  schema/            timeline schema v1 (types + validator)          ← the contract
  media/             1 ingestion: probe files, thumbnails
  analysis/          2 analysis (phase 2)
  templates/         3 template definitions (phase 3)
  adapt/             4 template adaptation (phase 3)
  timeline/          5 timeline generation (phase 4)
  render/            6/7 compositor (WebGL2), timeline maths, looks, text, frame reader
  audio/             beat detection, built-in music generator, soundtrack mixing (phase 6)
  edit/              editing operations + undo/redo history (advanced editor)
  effects/           effect catalogue (names, parameters, defaults)
  storage/           8 projects + media on the device
  export/            9 export to MP4
  device/            capability checks
src/app/             React UI (screens, components, router)
tests/               headless-Chrome end-to-end plans + driver
```

Data flow:

```
files ──probe──▶ MediaItem (facts, thumbnail) ──analysis──▶ scores, faces, beats
                                              │
template (JSON) ──adaptation engine (+media, +music)──▶ Timeline JSON
                                              │
                        ┌─────────────────────┴─────────────────────┐
                 preview player                                exporter
               (renderer, real time)              (renderer, frame by frame → MP4)
```

## Rendering

The compositor (`render/compositor.ts`) uses **WebGL2 on every device**: phase-0 testing showed
that some devices report WebGPU but can't hand its pictures to the video encoder (black exports),
while WebGL2 is available on every target phone. One code path draws both the live preview and
every exported frame, so the export matches the preview; the acceptance test measures it.

## Sound

Built-in music is composed on the device by `audio/generate.ts` (Web Audio synthesis): no
licence question, and its beats are exact. User songs are analysed by `audio/beats.ts` and the
edit is re-timed to their beats. `audio/mix.ts` produces one soundtrack used by both the
preview player and the exporter.

## Offline and mobile apps

The build generates `sw.js`: the app shell and assets are precached, and the vision engine and
models are cached on first use. `android/` and `ios/` are Capacitor 8 projects that wrap the
same build (see docs/MOBILE.md).

## Storage

IndexedDB database `prostudio`: `projects` (with their timeline), `media` (facts, indexed by
project), `files` (original bytes as Blobs) and `thumbs`. Nothing leaves the device.

## Testing

- Unit tests (Vitest) for the pure engine: `npm test`.
- End-to-end plans in headless Chrome at iPhone size: `npm run test:e2e` (see tests/README.md).
- Real-device checks on an iPhone at each phase (WebGPU and hardware encoders can't be
  verified in headless Chrome).
