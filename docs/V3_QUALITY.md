# v3 quality (26 Dec 2026) — clarity, mood filters, pro feel, eras

Work item W261226-1. The user's points, one per line, are in that item's REQUIREMENTS.md (R1–R15).

## What the user said, and what was found

| Point | Cause found (evidence) | Change |
|---|---|---|
| Clarity of video and pictures is not good | Pictures were decoded with their **long edge** matched to the output's long edge (`media-source.ts`). In a vertical video a landscape photo then had to be enlarged ~1.5× to cover, plus up to 1.35× from camera moves. The phone preview was drawn at 720 px and stretched to a ~1200 px screen (`Player.tsx`). Textures had no mipmaps. Templates stacked softening effects. | Decode to **cover** the frame with zoom headroom (photos 1.5×, video 1.25×, never above the original, ≤ 4096 px, 320 MB photo budget); preview sized to real screen pixels (≤ 1280 on phones); photo mipmaps; final luma unsharp mask; 1080p+ at very high bitrate; flagships with half the grain and no blanket motion blur. **Measured** (same 12 frames, 1080p, QA `clarity`): detail energy ×2.2 Golden Hour, ×1.5 Far and Away, ×3.2 Forever, sharper in 12/12 frames each. |
| Photos need filters based on their mood | Nothing read a picture's mood; one template grade for every shot. | Analysis v3 records tone (luma 2/50/98 %, mean colour, saturation) and a mood (golden, night, neon, airy, moody, lush, cool, food, portrait, natural). Each clip gets an `enhance` step: staged auto-enhance (white balance → exposure → levels → shadow lift → skin-protected vibrance; golden/night keep their cast) and a split-tone mood look, under the template grade. Editor: Mood filter per clip (any mood, strength, off). |
| Cuts don't feel Instagram / pro; "just a normal base version" | Camera moves eased in **and** out over every clip, so each shot started from a standstill and stopped dead before the cut. No beat-driven camera. | `glide` ease keeps momentum through cuts; handheld micro-motion (organic drift and roll); beat pulses (punch-in on each beat, harder hit + shake on drops); flagships use handheld (calm) or beat pulses (energetic); existing speed ramps, velocity transitions and drop-aware impact cuts stay. |
| Added stuff feels stuck on ("stiffed") | Overlays were drawn at the same strength everywhere regardless of the picture's light; titles had a full-width dark band. | Overlays follow the scene's light (strong in bright areas, faint in dark); sparkles with varied size and depth; bokeh with a lens rim; titles get a local feathered shadow instead of a band. |
| Futuristic, trend-proof for 30 years | — | Built on the basics that don't date (clarity, rhythm, restraint, faithful colour) plus a Futuristic era look (holographic edges, faint scan grid, light sweep, cool highlights) and the Hologram 2050 template. |
| Add vintage, middle age and modern | — | Era looks + one flagship each: **Vintage** film (halation, faded print tone, density-aware grain, noise-driven gate weave, flicker, vignette) = Super 8 Summer; **Retro** 1980s–2000s tape — our reading of "middle age" — (chroma smear, line jitter, tracking band, head-switching noise, scanlines) = Tape Days; **Modern** clean (crisp, beat punch-ins, one ramp) = Clean Cut; **Futuristic** = Hologram 2050. An **Era look** switch on the edit screen applies any era to any template with the same shots. |
| Filter photo, video and everything all over | — | Mood filter on every clip (photos and videos), era looks over the whole edit. |

## Sources (research)
- Restraint, speed ramp on one moment, beat sync: CapCut 2026 trends, opus.pro "11 editing aesthetics 2026".
- Film emulation (halation before colour, density grain, noise-driven gate weave): Codrops "Latent", shaders.com FilmStock, Dehancer gate weave.
- VHS (YIQ chroma smear, line jitter, head switching): MC VHS, Blender VHS simulator, Boris FX S_VHSDamage.
- Auto-enhance stages and skin protection: Apple patents US8958638 / US8983186; Kaufman et al., CGF 2012.

## Open
- Whether it now looks professional is the user's call (QA contact sheets + MP4s).
- iPhone speed of the bigger decodes and the extra passes: measure with the export screen's "Where the time went".
