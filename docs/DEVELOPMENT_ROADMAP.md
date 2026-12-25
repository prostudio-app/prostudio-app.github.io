# Development roadmap

Each phase is done when its tests pass, not just when code exists. The real-device column is
what can only be checked on a phone (headless Chrome has no real GPU, AAC encoder or touch).

| Phase | Scope | Status | Tests |
|---|---|---|---|
| 0 | Device test: capabilities, live GPU grade, 10 s export | done | e2e p0_device, p0_device_brokenwebgpu |
| 1 | App shell, media upload and probing, projects on the device, timeline schema v1 | done | unit (schema), e2e p1_projects |
| 2 | Media analysis: scene changes, motion, blur, brightness, composition, faces, subjects, audio | done | unit (stats), e2e p2_analysis |
| 3 | Template schema, effect catalogue, motion presets, adaptation engine, storyboard | done | unit (adapt), e2e p3_templates |
| 4 | Automatic timeline generation | done (the engine writes the timeline) | as phase 3 |
| 5 | Compositor (WebGL2): crop/focal, camera moves, speed ramps, 15 transitions, 8 looks, 9 effects, 5 title animations; live preview | done | unit (timeline maths), e2e p5_compositor |
| 6 | Music: beat detection, cut-to-beat, built-in music composed on the device (5 styles), user songs, mixing | done | unit (beats), e2e p8_music_export |
| 7 | Live preview + scene editor (storyboard); advanced multitrack editor with drag, trim, split, effects, undo/redo | done | unit (ops), e2e p7_editor |
| 8 | Export: 720p/1080p/4K, 24/30/60 fps, H.264/HEVC, 9:16/16:9/1:1/4:5, share; preview = export check | done | e2e p8_music_export, p9_acceptance |
| 9 | 5 demo templates + the 12-point acceptance test | done | e2e p9_acceptance |
| 10 | 100 templates (20 categories × 5), category filter, search, recommendations | done | unit (library: valid, unique, every template adapts) |
| 11 | Offline (service worker), on-demand loading, music composed only as long as needed | done | build output + e2e |
| 12 | Android and iOS projects (Capacitor 8) on the same code | projects generated; builds need the Android SDK / a Mac (docs/MOBILE.md) | — |

## Known limits

- Analysis and export run on the main thread (with yielding); moving them to workers would
  keep the UI smoother on slow phones.
- Template gallery previews are drawn with CSS from the user's photos; the real engine render
  plays as soon as a template is chosen.
- In headless Chrome there is no AAC encoder, so test exports are silent there; phones encode AAC.
