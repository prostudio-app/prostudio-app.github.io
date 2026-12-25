# Template engine (design — built in phase 3)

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
