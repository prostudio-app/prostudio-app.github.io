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
  render/            6/7 compositor + effect library (phase 5); grader (phase 0)
  audio/             beat detection, mixing (phase 6)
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

## Rendering backends

`render/grader.ts` (phase 0) shows the pattern every renderer follows: WebGPU when it passes a
colour self-test, WebGL2 otherwise, identical shader maths on both. The self-test exists because
some devices report WebGPU but can't hand its pictures to the video encoder, which produced
black exports during phase-0 testing.

## Storage

IndexedDB database `prostudio`: `projects` (with their timeline), `media` (facts, indexed by
project), `files` (original bytes as Blobs) and `thumbs`. Nothing leaves the device.

## Testing

- Unit tests (Vitest) for the pure engine: `npm test`.
- End-to-end plans in headless Chrome at iPhone size: `npm run test:e2e` (see tests/README.md).
- Real-device checks on an iPhone at each phase (WebGPU and hardware encoders can't be
  verified in headless Chrome).
