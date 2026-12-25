# Tests

Headless Chrome at phone size (390×844), driven by `cdp.mjs`. Each plan step can pick files,
run code in the page, check the result against `expect`, and take screenshots.

```
tests/make_media.sh                                   # once: make the test clips
python3 -m http.server 8766 --bind 127.0.0.1 &        # serve the app
node tests/cdp.mjs tests/phase0_webgl.json            # caps, live preview, export, rotated clip
node tests/cdp.mjs tests/phase0_webgpu_env.json       # WebGPU present but broken -> self-test must fall back to WebGL2
```

A plan prints `RESULT: PASS` or `RESULT: FAIL` (and exits 1 on failure or any page error).
Limit: the software WebGPU in headless Chrome cannot show pictures, so real WebGPU output
is only checked on a real phone.
