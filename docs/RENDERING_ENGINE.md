# Rendering engine

## Today (phase 0)

`src/core/render/grader.ts`: one colour-grading shader on WebGPU (zero-copy external texture or
copy mode) or WebGL2. A colour self-test picks the backend. `src/core/export/gradeExport.ts`
decodes a file, grades every frame and encodes H.264 + AAC MP4 with Mediabunny.

## Design for phase 5 (compositor)

- **Input:** timeline JSON + a time `t` (ms). **Output:** one frame.
- **Per frame:** find the active clips (and the active transition), get each clip's source frame
  at `source.inMs + speed-integrated time`, apply the clip's keyframed transform, effects and
  grade, composite the layers in track order, apply the transition shader between the two clips.
- **Preview:** `t` follows the audio clock; frames come from `<video>` elements or a decoder
  cache, at reduced resolution when the phone can't keep up.
- **Export:** steps through `t = n / fps` exactly, decodes frames with WebCodecs, renders at the
  output size, encodes with Mediabunny, mixes audio with OfflineAudioContext.
- **Same code path** for preview and export, so they match; an automated test compares frames.
- **Effect library:** each effect is a shader module plus a parameter schema and defaults,
  registered by name (`whipPan`, `glitch.rgbSplit`, `blur.directional`…). Templates reference
  names, never code.
