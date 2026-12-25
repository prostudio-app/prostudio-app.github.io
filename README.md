# Pro Studio

A free, professional template video editor that runs entirely on the phone (iPhone Safari,
Android Chrome, laptops). Pick photos and clips, choose a template, and get a real edit: cuts on
the beat, transitions, motion and grading. No server, no upload, no account, no watermark.

Live: https://prostudio-app.github.io/

## Status

Phase 1 of 12: app shell, media import with probing, projects saved on the device, the
versioned timeline schema, docs and tests. Templates, the compositor and export of edits come
in the next phases — see [docs/DEVELOPMENT_ROADMAP.md](docs/DEVELOPMENT_ROADMAP.md).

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

## Workflow

One feature branch and pull request per phase. GitHub Actions checks each pull request
(types, unit tests, build); merging into `main` publishes the site.
