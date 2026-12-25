# Rendering engine (as built)

`src/core/render/compositor.ts`. Input: a timeline and a time in ms. Output: one frame on a
canvas. The live preview (`app/components/Player.tsx`) and the exporter
(`core/export/exportTimeline.ts`) both call `render(timeline, ms, media)`.

## Per frame

1. `activeAt(timeline, ms)` (timeline-math.ts): the clip on screen, or the two clips and the
   progress of a transition, and the visible text clips. After the end, the last clip holds.
2. Source time per clip: `inMs + ∫ speed` (speed ramps are integrated, so time never runs
   backwards); held on the last frame if the source ends: never a black frame.
3. Frames come from `BlobMediaSource`: photos decoded once; videos read in order by a WebCodecs
   (Mediabunny) reader per clip; jumps restart the reader slightly earlier and step forward.
4. **Clip pass** (one texture per clip): cover crop around the focal point
   (`cropWindow`), camera move from keyframes, rotation and 3D swing, blur, colour look with split
   toning (`looks.ts`), vignette, grain, RGB split, motion blur along the move, directional blur,
   light-leak overlay, split screen, parallax.
5. **Transition pass**: 15 shaders: cut, cross-dissolve, blur dissolve, whip pan, zoom punch,
   flash, glitch, light leak, film burn, spin, 3D cube, mask wipe, circle reveal, slide, dip to
   black.
6. **Final pass**: cinema bars (letterbox on landscape, bars on portrait), then the text layer:
   `text.ts` draws the 5 title animations with Canvas 2D.

## Export

Frames are rendered at the output size for `n / fps`, added to a Mediabunny `CanvasSource`
(H.264 or HEVC, falling back when the phone can't encode a size or codec), and the mixed
soundtrack is encoded as AAC when the device supports it.

## Tests

- `timeline-math.test.ts`: easing, ramps, source time, active clips, crop window.
- `tests/e2e/p5_compositor.json`: pixel checks (not black, motion, bars, flash midpoint, title,
  seeking back gives the same frame).
- `tests/e2e/p9_acceptance.json`: export matches the preview at 5 points (block-averaged
  difference; per-pixel comparison of fine detail across different resolutions is meaningless).
