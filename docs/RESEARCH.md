# Research notes (brief section 2)

Sources: vendor help pages and tutorials (2026), listed at the end. Studied for capabilities, not copied.

## What makes the reference apps feel professional
- **CapCut:** cuts and transitions tied to the music ("Auto Beats" markers), velocity/speed-ramp
  transitions (slow motion into a sudden speed-up on a beat), glitch transitions, AI templates
  that sync clips, music and transitions, keyframes, auto captions from speech.
  → v2: per-cut mixed transition palettes, speed-ramp transitions on beats, beat drops, captions.
- **Canva:** text animation presets grouped as Basic, Writing, Scale, Exaggerate, Slide
  (Typewriter, Rise, Pan, Fade, Tumble, Stomp, Neon, Pop, Block, Ascend, Bounce, Burst…), strong
  layouts and typography. → v2: a ~40-preset text library with full style control and layouts
  (lower thirds, callouts, social titles).
- **Picsart:** AI subject cut-out, background effects, overlays. → v2: on-device segmentation for
  background blur, 2.5D parallax, depth effects and shadows behind the subject.
- **Premiere Pro / After Effects:** multitrack timeline, keyframes on any property, grading,
  motion-graphics presets, compositing of layers. → v2: multitrack (video/overlay/text/audio),
  keyframe editor, overlay layers, glow, flares, particles.
- **Filmora / InShot:** beginner-friendly flows, aspect ratios, music library, overlays.
  → v2: duration presets, simple dashboard flow, social export shapes.

## Technology choices
- **Rendering:** WebGL2 stays (works on every target phone, identical preview/export). WebGPU
  readback was unreliable in phase-0 testing.
- **Video:** WebCodecs (Mediabunny) for export; hardware `<video>` playback for preview.
  FFmpeg.wasm is not needed (WebCodecs covers decode/encode; FFmpeg.wasm is ~25 MB and slower).
- **AI on device:** MediaPipe (Apache-2.0): face and object detection (existing) plus the
  DeepLab v3 image segmenter (~2.7 MB) for subject masks. A true monocular depth model
  (Depth Anything V2 small, ~100 MB) is too heavy for phones; 2.5D uses subject masks plus a
  ground-plane depth estimate instead.
- **Text generation:** rule-based from the analysis (user decision); an on-device LLM can be
  added later.
- **Fonts:** open-licence (SIL OFL) fonts, self-hosted.

## Design direction (techultrasolutions.com, as inspiration)
Deep navy "night" base (#080f26 / #131b45), violet → mauve gradients (#5e3fa0 → #d08fc0), gold
and soft-blue highlights, Manrope typeface, translucent panels. v2 uses an original layout in a
similar premium, technology-focused direction.

## Sources
- CapCut help: Which CapCut transitions are trending in 2026 — https://www.capcut.com/help/capcut-transitions
- CapCut help: Latest editing trends 2026 — https://www.capcut.com/help/latest-capcut-editing-trends
- CapCut help: Templates & trends — https://www.capcut.com/help/templates-and-trends
- Canva text animations — https://www.canva.com/features/text-animations/
- How to animate text in Canva — https://designbundles.net/design-school/canva-tutorials/how-to-animate-text-in-canva
- MediaPipe image segmentation guide — https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter
