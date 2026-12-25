# Licensing

Every dependency, model and media file must allow free use in this product. Check here before
adding one.

## Runtime dependencies (shipped to users)

| Package | Version | Licence | Notes |
|---|---|---|---|
| react, react-dom | 19.3.1 | MIT | UI |
| mediabunny | 1.66.8 | MPL-2.0 | used unmodified; MPL is file-level: changes to its files would have to be published |
| @mediapipe/tasks-vision | 1.5.0 | Apache-2.0 | face and object detection; its wasm engine is copied into the site at build time |
| @capacitor/core, @capacitor/android, @capacitor/ios | 8.7.2 | MIT | native app wrappers |

## Models (shipped in public/models)

| Model | Source | Licence |
|---|---|---|
| face_short.tflite (BlazeFace short range, float16) | Google MediaPipe model hub | Apache-2.0 |
| efficientdet_lite0.tflite (int8, COCO labels) | Google MediaPipe model hub | Apache-2.0 |
| deeplab_v3.tflite (subject cut-out for 2.5D depth, v2) | Google MediaPipe model hub | Apache-2.0 |

## Fonts (shipped, v2 text library)

| Font | Package | Licence |
|---|---|---|
| Manrope, Bebas Neue, Anton, Playfair Display, Pacifico, Caveat, Orbitron, Space Mono | @fontsource/* (latin subsets) | SIL Open Font License 1.1 |

Fonts are bundled with the site, so text renders the same in the preview, the export and offline.

## Test fixtures (not shipped)

- tests/fixtures/face_lincoln.jpg: Abraham Lincoln, 1863, by Alexander Gardner, public domain (Wikimedia Commons).

## Build and test tools (not shipped)

vite 8.4.6 (MIT), @capacitor/cli 8.7.2 (MIT), @types/node 22 (MIT), @vitejs/plugin-react 6.4.0 (MIT), typescript 7.1.2 (Apache-2.0),
tailwindcss and @tailwindcss/vite 4.3.5 (MIT), vitest 5.1.2 (MIT), @types/react 19.3.4 and
@types/react-dom 19.3.0 (MIT), @webgpu/types 0.1.74 (BSD-3-Clause).

## Planned (to verify before use)

- MediaPipe interactive segmentation (later phases): Apache-2.0.
- Sample media for template previews: CC0 or self-made only.

## Music

Built-in music is composed on the device by `src/core/audio/generate.ts` (our own code, Web Audio
synthesis): no samples or recordings from anyone else, so it is free to use anywhere. Users may
add their own songs; they are responsible for having the right to use them.

## Rejected

- Remotion: needs a paid company licence for teams over 3 people.
- Robust Video Matting: GPL-3.0 (would force the whole app open source under GPL).
- Copyrighted music from the internet.
