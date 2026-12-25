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
# analysis fixtures: hard cuts at 3 s and 6 s; a still clip; sharp/blurred/dark photos; a real face
"$FF" -nostdin -loglevel error -y -f lavfi -i "smptebars=size=720x1280:rate=30:duration=3" -f lavfi -i "mandelbrot=size=720x1280:rate=30" -f lavfi -i "testsrc2=size=720x1280:rate=30:duration=3" \
  -filter_complex "[1]trim=duration=3,setpts=PTS-STARTPTS[m];[0][m][2]concat=n=3:v=1[v]" -map "[v]" -c:v libx264 -pix_fmt yuv420p -preset veryfast "$OUT/cuts.mp4"
"$FF" -nostdin -loglevel error -y -f lavfi -i "smptehdbars=size=720x1280:rate=30:duration=4" -c:v libx264 -pix_fmt yuv420p -preset veryfast "$OUT/still.mp4"
"$FF" -nostdin -loglevel error -y -i "$OUT/photo_land.jpg" -vf "gblur=sigma=18" -q:v 3 "$OUT/photo_blur.jpg"
"$FF" -nostdin -loglevel error -y -i "$OUT/photo_land.jpg" -vf "eq=brightness=-0.55:contrast=0.45" -q:v 3 "$OUT/photo_dark.jpg"
cp "$(dirname "$0")/fixtures/face_lincoln.jpg" "$OUT/face.jpg"
# acceptance set: 10 different photos and 5 clips of different lengths and motion
mkdir -p "$OUT/set"
i=0
for src in "testsrc2" "smptebars" "mandelbrot" "rgbtestsrc" "cellauto=rule=110" "life=mold=10:ratio=0.1" "gradients=n=4" "smptehdbars" "yuvtestsrc" "colorspectrum"; do
  i=$((i+1)); n=$(printf "%02d" $i)
  "$FF" -nostdin -loglevel error -y -f lavfi -i "$src" -frames:v 1 -vf "scale=1080:1350:flags=bicubic,format=yuv420p" -q:v 3 "$OUT/set/photo$n.jpg"
done
"$FF" -nostdin -loglevel error -y -f lavfi -i "testsrc2=size=720x1280:rate=30:duration=4" -f lavfi -i "sine=frequency=330:duration=4" -c:v libx264 -pix_fmt yuv420p -preset veryfast -c:a aac -shortest "$OUT/set/clip1.mp4"
"$FF" -nostdin -loglevel error -y -f lavfi -i "mandelbrot=size=720x1280:rate=30" -t 7 -c:v libx264 -pix_fmt yuv420p -preset veryfast "$OUT/set/clip2.mp4"
"$FF" -nostdin -loglevel error -y -f lavfi -i "life=size=720x1280:rate=30:mold=20:ratio=0.2" -t 6 -c:v libx264 -pix_fmt yuv420p -preset veryfast "$OUT/set/clip3.mp4"
"$FF" -nostdin -loglevel error -y -f lavfi -i "gradients=size=720x1280:rate=30:speed=0.05" -t 10 -c:v libx264 -pix_fmt yuv420p -preset veryfast "$OUT/set/clip4.mp4"
"$FF" -nostdin -loglevel error -y -f lavfi -i "testsrc=size=1280x720:rate=30:duration=12" -c:v libx264 -pix_fmt yuv420p -preset veryfast "$OUT/set/clip5.mp4"
# a 40-second song at exactly 100 bpm (a drum hit every 0.6 s, first beat at 0.3 s) for beat detection
"$FF" -nostdin -loglevel error -y -f lavfi -i "aevalsrc='if(gte(t,0.3),0.9*sin(2*PI*70*t)*exp(-35*mod(t-0.3,0.6)),0)+0.15*sin(2*PI*220*t)':s=44100:d=40" -c:a pcm_s16le "$OUT/song100.wav"
echo "test media in $OUT"
