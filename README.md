# Pro Studio

A free, professional template video editor that runs entirely on the phone (iPhone Safari,
Android Chrome, laptops). Pick photos and clips, choose a template, and get a real edit: cuts on
the beat, transitions, motion and grading. No server, no upload, no account, no watermark.

Live: https://prostudio-app.github.io/

## What it does

1. Add photos and clips: each is analysed on the phone (quality, motion, scene cuts, faces,
   subjects, best moments).
2. Pick one of 100 templates (20 categories). The engine builds the edit: media matched to
   scenes, cuts on the beat, transitions, camera moves, slow motion, grade, titles, music.
3. Watch it, regenerate, replace a scene's media, change music (built-in or your own song).
4. Fine-tune in the advanced editor: multitrack timeline, drag, trim, split, transitions,
   effects, looks, speed, text, undo/redo.
5. Export MP4 (720p–4K, 24/30/60 fps, H.264/HEVC) and share. Works offline once loaded.

Status per phase: [docs/DEVELOPMENT_ROADMAP.md](docs/DEVELOPMENT_ROADMAP.md). Android/iOS:
[docs/MOBILE.md](docs/MOBILE.md).

## Develop

```
npm ci --ignore-scripts
npm run dev            # http://localhost:5173
npm run typecheck
npm test               # unit tests (Vitest)
npm run test:e2e       # builds, serves, runs the headless-Chrome plans in tests/e2e
```

## Docs

- [ARCHITECTURE.md](docs/ARCHITECTURE.md) — constraints, modules, data flow, why no server
- [TIMELINE_SCHEMA.md](docs/TIMELINE_SCHEMA.md) — the versioned timeline JSON
- [TEMPLATE_ENGINE.md](docs/TEMPLATE_ENGINE.md) — templates and the adaptation engine
- [RENDERING_ENGINE.md](docs/RENDERING_ENGINE.md) — compositor, preview and export
- [API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md) — engine modules
- [DEVELOPMENT_ROADMAP.md](docs/DEVELOPMENT_ROADMAP.md) — phases and status
- [LICENSING.md](docs/LICENSING.md) — every dependency's licence
- [MOBILE.md](docs/MOBILE.md) — Android and iOS builds

## Workflow

One feature branch and pull request per phase. GitHub Actions checks each pull request
(types, unit tests, build); merging into `main` publishes the site.
