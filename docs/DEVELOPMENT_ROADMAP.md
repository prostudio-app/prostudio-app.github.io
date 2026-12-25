# Development roadmap

Each phase ships on its own branch and pull request, with tests and a version you can open on
a phone. "Done" means its tests pass, not just that code exists.

| Phase | Scope | Status |
|---|---|---|
| 0 | Device test: capabilities, live GPU grade, 10 s export | done |
| 1 | App shell, media upload and probing, projects on the device, timeline schema v1, docs, tests | done |
| 2 | Media analysis: scene changes, motion, blur, brightness, composition, faces, subjects, audio | done |
| 3 | Template schema + adaptation engine, 5 demo templates, effect catalogue, storyboard | done (this PR) |
| 4 | Automatic timeline generation | done with phase 3: the engine writes the timeline directly |
| 5 | Compositor + effect library (20+ effects, transitions, motion, typography, grading) | next |
| 6 | Music: beat detection, cut-to-beat, user audio, CC0 library | |
| 7 | Live preview + scene editor; then multitrack editor with undo/redo | |
| 8 | Export: 720p/1080p/4K, 24/30/60 fps, 4 aspect ratios, share; preview = export test | |
| 9 | 5 demo templates + the 12-point acceptance test | |
| 10 | 50, then 100+ templates with animated previews | |
| 11 | Performance, offline, production readiness | |
| 12 | Android and iOS apps on the same core (Capacitor) | |
