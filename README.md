# Pro Studio

A pro photo and video editor that runs in the phone's browser and installs to the home
screen (iPhone Safari, Android Chrome, laptops). Everything runs on the device: no server,
no upload, no account.

**Status: phase 0, device test.** One page checks what the phone can do, plays a video
through the GPU colour engine with a live fps meter, and exports a graded 10-second MP4
with sound that can be saved or shared.

- `js/grader.js`: colour engine, WebGPU with a WebGL2 fallback. A colour self-test switches
  to WebGL2 on devices whose WebGPU can't hand pictures to the encoder.
- `js/export.js`: decode, grade every frame, encode H.264/AAC MP4 (via Mediabunny).
- `js/caps.js`: feature checks behind the "Your phone" list.
- `vendor/mediabunny.min.mjs`: Mediabunny 1.66.8, MPL-2.0, unmodified (`vendor/MEDIABUNNY_LICENSE`).
- `tests/`: headless-Chrome tests at phone size; see `tests/README.md`.

Run locally: `python3 -m http.server 8766` and open http://127.0.0.1:8766/
