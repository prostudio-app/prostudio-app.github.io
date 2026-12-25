# Template engine (built in phase 3)

Code: `src/core/templates/` (definitions, motion presets, library of 5) and `src/core/adapt/adapt.ts`
(the adaptation engine). Tests: `src/core/adapt/adapt.test.ts`, `tests/e2e/p3_templates.json`.

A template describes an edit **without any media in it**: scenes, rhythm, motion, transitions,
grade, typography and how media should be chosen. The adaptation engine combines a template,
the user's analysed media and a song into a timeline (see TIMELINE_SCHEMA.md).

## Template definition (draft)

```jsonc
{
  "id": "cinematic-rise", "version": 1, "name": "Cinematic Rise",
  "category": ["cinematic", "travel"],
  "aspects": ["9:16", "16:9", "1:1", "4:5"],
  "music": { "bpm": [80, 110], "mood": "epic" },
  "grade": { "type": "grade.lut", "params": { "lut": "teal-orange", "amount": 0.8 } },
  "scenes": [
    { "id": "open",  "beats": 4, "want": { "kind": "video", "motion": "low", "prefer": "landscape" },
      "motion": "push-in-slow", "text": { "slot": "title", "animation": "rise-blur" } },
    { "id": "burst", "beats": 1, "repeat": [3, 6], "want": { "kind": "any", "motion": "high" },
      "motion": "punch-zoom", "transitionIn": { "type": "flash", "beats": 0.25 } },
    { "id": "hero",  "beats": 8, "want": { "kind": "video", "subject": "face|main" },
      "speed": { "ramp": [ { "t": 0, "v": 1 }, { "t": 0.4, "v": 0.35 }, { "t": 1, "v": 1 } ] },
      "transitionIn": { "type": "whipPan", "beats": 0.5 } },
    { "id": "close", "beats": 4, "want": { "kind": "any", "quality": "best" },
      "motion": "pull-out", "text": { "slot": "outro", "animation": "fade-track" } }
  ]
}
```

## Adaptation steps

1. **Score** every media item per scene: kind, orientation vs output aspect, sharpness, motion
   level, faces/subject, brightness, uniqueness (avoid near-duplicates).
2. **Assign** media to scenes (best total score, each item used once while possible).
3. **Trim** each video to its best window (motion peaks, no shake or blur, no scene cut inside
   the window unless wanted).
4. **Fit to music:** scene lengths are in beats; beats come from the song (phase 6). Repeating
   scenes (`repeat: [min, max]`) grow or shrink with the amount of media.
5. **Crop** with the focal point from analysis (face or salient region) for the output aspect.
6. **Too little media:** reuse the best items with different crops and motion, shorten the
   template, never leave an empty scene or black frame.
7. **Too much media:** keep the best (or "include everything" lengthens the repeating scenes).
8. **Emit** the timeline with `sceneId` on every clip, so replacing media later keeps the
   scene's animation.

## As built

- Scenes are measured in beats. Without music the template's bpm sets the grid; with music
  (phase 6) `beatsMs` replaces it, and scene boundaries land on real beats.
- A transition of *d* ms is centred on its beat: the outgoing clip runs *d/2* past the beat and the
  incoming clip starts *d/2* before it, so the overlap equals the transition length.
- Assignment order: hero, opener, closer, then the rest. Every item is used once before any reuse,
  never the same item twice in a row, and pinned scenes ("your pick") keep the user's choice.
- "Regenerate" changes the seed, and a seeded random term changes the choices among
  similarly scored media.
- Too-short clips are slowed to fit (never below 0.4×); past that the renderer holds the last frame.

## v2 (flagships, mixed transitions, duration, text, overlays)

- **Tiers:** 13 `flagship` templates (`src/core/templates/flagships.ts`), one per explorer category
  (cinematic, instagram reels, travel, birthday, wedding, family, promotional, business, product ads,
  corporate, vlogs, storytelling, music videos), hand-built to the brief's quality standard. The 100
  earlier templates are labelled `basic`.
- **Mixed transitions:** `transitionPalette: { calm, impact }`. Every cut gets a transition (half a
  beat into fast scenes, ~0.75 beat otherwise); hero/burst/closer scenes draw from `impact`; never the
  same twice in a row; every entry is used before any repeats; a match cut when both shots' subjects
  line up; swipes and speed ramps follow the outgoing camera move; the cut nearest each music drop
  gets the template's biggest transition.
- **Total length:** `targetDurationMs` (15/30/45/60/90/120 s or custom). Beats are shared by scene
  importance (hero 1.6, opener 1.35, closer 1.3, build 1, montage 0.9, burst 0.6) with the
  largest-remainder method on whole or half beats; the last cut lands exactly on the length; all media
  is placed when each item can get ≥ 0.6 s.
- **Text slots:** `title`, `outro`, `caption`, `chapter` with any style from `render/text.ts STYLES`
  and a layout (title, subtitle, lower third, callout, social, caption). Captions and chapters come
  from the rule-based text generator (`core/ai/text.ts`) or the user's own lines.
- **Overlays:** a scene can carry a generated overlay (particles, confetti, bokeh, lens flare, light
  sweep, dust) on its own overlay track. `imageEffects` apply to photos only (2.5D depth, shadows).
- **Keep my order:** the middle scenes take media in the user's list order.

### Quality validation (brief §13)

`#/project/<id>/qa`, driven by `tests/e2e/p10_quality.json` (`python3 tests/make_quality_plan.py`),
builds each flagship from 10 photos + 5 clips at 15 s, **exports the MP4**, and checks the exported
file: (1) ≥ 4 transitions of ≥ 3 kinds, (2) no back-to-back repeats, calm + impact used, ≥ 75 % of
transitions visibly blend in the export, (3) effect scenes visibly differ from the same frame without
effects, (4) every text item is visible in the export and animates in, (5) edit and MP4 length = the
chosen length, (6) every cut on the beat grid, (7) the music's drops are confirmed in the sound and
the cuts there get impact transitions, (8) export matches preview at 8 points, (9) a contact sheet and
the MP4 are saved for a person to judge. A template is READY only after these checks **and** the
user's approval of its exported video.
