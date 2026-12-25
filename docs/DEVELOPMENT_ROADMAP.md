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

### v2 (Advanced AI Video Editor brief) — branch feat/v2-pro-engine

| Step | Scope | Status | Tests |
|---|---|---|---|
| v2-0 | Speed: hardware preview playback, background analysis, adaptive preview | done (PR #5) | e2e all, phone-throttled profile |
| v2-1..3 | Audit, research, timeline schema v2 (+ migration) | done | unit (schema) |
| v2-4 | Total length 15–120 s / custom, importance-weighted beats | done | unit (31 duration tests) |
| v2-5 | 20 transitions, mixed palettes, 21 effects, subject cut-out 2.5D depth, overlays | done | e2e p6_fx_lab (every item visibly renders) |
| v2-6 | Text: 37 animations, 17 styles, 6 layouts, 8 fonts, full styling | done | e2e p6_fx_lab |
| v2-7 | AI: beat drops, text ideas, assistant suggestions, beat offset | done (rule-based) | unit (ai, beats, adapt) |
| v2-8 | Futuristic UI, dashboard, explorer (13 categories), multitrack workspace, 2K | done | e2e p1, p3, p7 |
| v2-9 | 13 flagship templates + export-based quality validation | checks automated; user approval of each exported video pending | e2e p10_quality |

## Known limits

- Analysis and export run on the main thread (with yielding); moving them to workers would
  keep the UI smoother on slow phones.
- Template card previews are drawn with CSS from the user's photos; "Preview" opens the real engine
  render full screen (v2).
- Animated subtitles from speech are not built: they need on-device speech-to-text (a large model).
- AI text is rule-based (from the analysis and the template), not a language model.
- In headless Chrome there is no AAC encoder, so test exports are silent there; phones encode AAC.
