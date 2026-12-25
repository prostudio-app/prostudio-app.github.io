# Audit of Pro Studio v1 (before the v2 work)

Measured against the "Advanced AI Video Editor" brief. Code at `4c6f306` (main + speed fixes).

## What exists and works (kept)
- **Engine:** timeline schema v1, adaptation engine (beats, pins, seeds, best moments, focal crop),
  WebGL2 compositor (15 transitions, 9 clip effects, 8 colour looks, 14 camera moves, speed
  ramps), 5 text animations, WebCodecs export (720p–4K, 24/30/60 fps), music (beat detection,
  built-in generated music, mixing), analysis in a worker (quality, motion, cuts, faces,
  objects, best moments, loudness), IndexedDB storage, offline service worker.
- **Screens:** home, project/media, template gallery (100), storyboard edit, advanced editor
  (one video track + text + music), device check.
- **Tests:** 156 unit, 9 end-to-end plans including the 12-point acceptance test.

## Limits found (what v2 fixes)
1. **No duration control.** The length falls out of template beats × media count.
2. **Repetitive transitions.** A repeating scene ("build" × 5) reuses one transition; videos use 3–4 kinds.
3. **Effects are few and flat.** No glow, lens flare, particles, bokeh, vintage film, shadows,
   freeze frame; "parallax" is a fake inset, with no subject separation.
4. **Text is basic.** 5 animations, 4 font styles, no size/colour/position/background/outline controls.
5. **Templates.** 5 hand-made + 95 generated from palettes: the generated ones differ mostly by
   tempo/look/palette, which is close to what the brief rejects ("only changes music or transitions").
6. **Editor.** One video track; no overlay/effects/audio tracks, volume, fades or keyframe editing.
7. **AI.** No beat-drop detection, no text generation, no transition suggestions, no subtitles.
8. **UI.** Functional dark UI, not the premium workspace the brief describes; no 2K export.

## Not changed without reason
Schema v1 projects keep working (v2 migrates them). The compositor, export, analysis, storage and
test tooling are extended, not rewritten.
