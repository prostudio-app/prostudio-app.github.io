#!/usr/bin/env bash
# Makes the two test clips used by the phase-0 tests (needs ffmpeg; the imageio-ffmpeg copy works).
set -euo pipefail
FF=${FFMPEG:-$(python3 -c "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())")}
OUT=${MEDIA:-${TMPDIR:-/tmp}/pro_studio_media}
mkdir -p "$OUT"
# portrait 1080x1920, 12 s, with a 440 Hz tone
"$FF" -nostdin -loglevel error -y -f lavfi -i "testsrc2=size=1080x1920:rate=30:duration=12" -f lavfi -i "sine=frequency=440:duration=12" \
  -c:v libx264 -pix_fmt yuv420p -preset veryfast -c:a aac -shortest "$OUT/portrait.mp4"
# landscape pixels stored with a 90° rotation flag, like an iPhone clip filmed upright
"$FF" -nostdin -loglevel error -y -f lavfi -i "testsrc2=size=1920x1080:rate=30:duration=6" -c:v libx264 -pix_fmt yuv420p -preset veryfast "$OUT/_raw.mp4"
"$FF" -nostdin -loglevel error -y -display_rotation 90 -i "$OUT/_raw.mp4" -c copy "$OUT/rotated.mp4"
rm -f "$OUT/_raw.mp4"
# phone-sized photos, landscape and portrait
"$FF" -nostdin -loglevel error -y -f lavfi -i "testsrc2=size=4032x3024:rate=1:duration=1" -frames:v 1 -q:v 3 "$OUT/photo_land.jpg"
"$FF" -nostdin -loglevel error -y -f lavfi -i "smptehdbars=size=3024x4032:rate=1:duration=1" -frames:v 1 -q:v 3 "$OUT/photo_port.jpg"
# a file that claims to be a video but isn't: the app must refuse it with a readable message
printf 'this is not a video' > "$OUT/broken.mp4"
echo "test media in $OUT"
