# Timeline schema, version 1

Source of truth: `src/core/schema/timeline.ts` (types and `validateTimeline`).

A timeline is plain JSON. Every renderer (web preview, web export, future Android/iOS) must
produce the same picture from the same timeline.

```jsonc
{
  "schema": "prostudio.timeline",
  "version": 1,
  "output": { "aspect": "9:16", "width": 1080, "height": 1920, "fps": 30 },
  "assets": {
    "a1": { "id": "a1", "kind": "video", "name": "beach.mov", "width": 1080, "height": 1920, "durationMs": 8000, "hasAudio": true }
  },
  "tracks": [
    { "id": "main", "kind": "video", "clips": [
      { "id": "c1", "assetId": "a1", "startMs": 0, "durationMs": 2000,
        "source": { "inMs": 1200, "speed": 1 },
        "fit": "cover", "focal": { "x": 0.5, "y": 0.4 },
        "keyframes": { "scale": [ { "t": 0, "v": 1 }, { "t": 1, "v": 1.15, "ease": "easeOut" } ] },
        "effects": [ { "type": "grade.lut", "params": { "lut": "teal-orange", "amount": 0.8 } } ],
        "sceneId": "s1" }
    ] }
  ],
  "transitions": [
    { "id": "x1", "trackId": "main", "fromClipId": "c1", "toClipId": "c2", "type": "whipPan", "durationMs": 400, "params": { "direction": "left" } }
  ],
  "music": { "assetId": "m1", "inMs": 0, "gainDb": -3, "beatsMs": [0, 480, 960] },
  "template": { "id": "cinematic-rise", "version": 1 }
}
```

## Rules

- **Times** are integer milliseconds on the output timeline. `startMs ≥ 0`, `durationMs > 0`.
- **Keyframe time `t` is 0..1 of the clip's duration**, not milliseconds, so animations keep
  their shape when the engine retimes a clip to fit a beat.
- **Animatable properties:** `x`, `y` (fraction of frame size), `scale`, `rotation`,
  `rotationY` (degrees), `opacity`, `blur`.
- **Easing:** `linear`, `easeIn`, `easeOut`, `easeInOut`, `easeOutBack`, `easeInExpo`,
  `easeOutExpo`, `step`.
- **Speed** is a constant or `{ "ramp": Keyframe[] }` over the clip's own time (speed ramps).
- **`fit` + `focal`**: `cover` crops to fill the frame keeping the focal point (0..1) in view;
  `contain` letterboxes.
- **Effects and transitions** are references (`type` + `params`) into the effect library, never
  code, so mobile renderers can implement the same names.
- **`sceneId`** links a clip to its template scene. Replacing the media keeps the scene's
  keyframes, effects and timing.
- **Overlaps:** a transition of duration *d* overlaps the end of `fromClip` and the start of
  `toClip` by *d*. Clips on one track may overlap only where a transition joins them.
- **Versioning:** readers refuse versions they don't know. A new version comes with a migration
  function from the previous one.
