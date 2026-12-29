/**
 * The compositor: draws a timeline frame on the GPU (WebGL2). The live preview and the MP4
 * exporter both call render(timeMs), so the exported video matches the preview frame for frame.
 *
 * Passes per frame:
 *   1. each visible clip → its own texture: crop window (cover + focal point + camera move),
 *      rotation / 3D swing, blur, colour look, vignette, grain, RGB split, motion blur,
 *      light-leak overlay, split screen, parallax
 *   2. transition: the two clip textures through one of 15 transition shaders
 *   3. final: cinema bars, then animated titles drawn with Canvas 2D on top
 * WebGL2 is used for every device: it is available on all target phones and gives identical
 * output in preview and export (phase-0 testing showed WebGPU readback is not reliable everywhere).
 */
import type { Clip, EffectRef, Timeline } from "../schema/timeline";
import { activeAt, cropWindow, poseAt, sourceTimeMs, valueAt, type ClipPose } from "./timeline-math";
import { LOOKS } from "./looks";
import type { MediaSource, SubjectMaskData } from "./media-source";
import { drawText, ensureFont } from "./text";
import { MOOD_LOOKS, type Mood } from "../look/mood";

const VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  vUv = vec2((p.x + 1.0) * 0.5, (1.0 - p.y) * 0.5);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const COMMON = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform vec2 uOut;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 hue2rgb(float h) { h = fract(h); return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
`;

// ---- pass 1: one clip ------------------------------------------------------------------
const CLIP_FS = COMMON + `
uniform sampler2D uTex;
uniform vec4 uWin;        // crop window centre (xy) and size (zw) in media UV
uniform vec3 uRot;        // rotation (rad), rotationY (rad), opacity
uniform float uBlur;      // 0..1
uniform vec4 uGa;         // exposure, contrast, saturation, temperature
uniform vec4 uE1;         // auto-enhance: exposure (stops), black point, white point, vibrance
uniform vec4 uE2;         // white-balance gains rgb, shadow lift
uniform vec4 uM1;         // mood look: shadow tint rgb, strength
uniform vec4 uM2;         // mood look: highlight tint rgb, (unused)
uniform vec2 uM3;         // mood look: saturation, contrast
uniform float uEnh;       // 1 when the clip has an enhance step
uniform vec4 uGb;         // tint, fade, split, amount
uniform vec3 uSh;         // shadow tint
uniform vec3 uHi;         // highlight tint
uniform vec4 uFx;         // vignette, grain, rgbSplit, motionBlur
uniform vec2 uMdir;       // motion blur direction (UV per frame)
uniform vec4 uFx2;        // directionalBlur amount, angle(rad), leak amount, leak hue (0..1)
uniform vec2 uFx3;        // split panes (0/2/3), parallax depth
uniform float uTime;      // seconds, for grain and moving leaks
uniform sampler2D uMask;  // subject cut-out (photos), r = subject
uniform float uHasMask;
uniform vec4 uFx4;        // 2.5D depth, background blur, depth fog, subject shadow
uniform vec2 uFx5;        // glow, clip progress 0..1
float maskAt(vec2 uv) { return texture(uMask, clamp(uv, 0.0, 1.0)).r; }

vec2 mapUv(vec2 p) {
  float oa = uOut.x / uOut.y;
  vec2 q = p - 0.5;
  q.x *= oa;
  float c = cos(-uRot.x), s = sin(-uRot.x);
  q = mat2(c, -s, s, c) * q;
  q.x /= max(0.2, 1.0 + sin(uRot.y) * q.x * 0.9);      // simple perspective for the 3D swing
  q.y *= 1.0 + abs(sin(uRot.y)) * 0.15 * q.x;
  q.x /= oa;
  return uWin.xy + q * uWin.zw;
}
vec3 tap(vec2 uv) { return texture(uTex, clamp(uv, 0.0005, 0.9995)).rgb; }
vec3 media(vec2 uv) {
  vec3 col;
  float rs = uFx.z * 0.035;
  if (rs > 0.0) col = vec3(tap(uv + vec2(rs, 0.0)).r, tap(uv).g, tap(uv - vec2(rs, 0.0)).b);
  else col = tap(uv);
  float mb = uFx.w + uFx2.x;
  vec2 dir = uMdir * uFx.w + vec2(cos(uFx2.y), sin(uFx2.y)) * uFx2.x * 0.05;
  if (mb > 0.001 && length(dir) > 0.0002) {
    vec3 acc = col; float n = 1.0;
    for (int i = 1; i <= 6; i++) { float k = float(i) / 6.0 - 0.5; acc += tap(uv + dir * k * 2.0); n += 1.0; }
    col = acc / n;
  }
  if (uBlur > 0.001) {
    vec3 acc = col; float r = uBlur * 0.025;
    for (int i = 0; i < 8; i++) { float a = float(i) * 0.785398; acc += tap(uv + vec2(cos(a), sin(a)) * r) + tap(uv + vec2(cos(a), sin(a)) * r * 0.5); }
    col = acc / 17.0;
  }
  return col;
}
// per-picture auto-enhance + mood look (before the template's grade), in the usual order:
// white balance → exposure → levels → shadow lift → vibrance (skin protected) → mood split-tone
vec3 enhance(vec3 c) {
  if (uEnh < 0.5) return c;
  c = c * uE2.rgb * exp2(uE1.x);
  c = clamp((c - uE1.y) / max(0.05, uE1.z - uE1.y), 0.0, 1.0);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c += uE2.w * (1.0 - smoothstep(0.0, 0.45, l)) * (1.0 - c);
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), sat = mx - mn;
  // skin: warm hues with red > green > blue in moderate saturation keep their natural colour
  float skin = step(c.b, c.g) * step(c.g, c.r) * smoothstep(0.05, 0.15, sat) * (1.0 - smoothstep(0.35, 0.6, sat));
  l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 1.0 + uE1.w * (1.0 - sat) * (1.0 - 0.75 * skin));
  l = clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
  c += uM1.w * (uM1.rgb * (1.0 - smoothstep(0.0, 0.55, l)) + uM2.rgb * smoothstep(0.45, 1.0, l));
  c = mix(vec3(l), c, mix(1.0, uM3.x, uM1.w));
  c = (c - 0.5) * mix(1.0, uM3.y, uM1.w) + 0.5;
  return clamp(c, 0.0, 1.0);
}
vec3 grade(vec3 c) {
  vec3 g = c * exp2(uGa.x);
  g += vec3(uGa.w * 0.08, uGb.x * 0.05, -uGa.w * 0.08);
  g = (g - 0.5) * (1.0 + uGa.y) + 0.5;
  float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
  g = mix(vec3(l), g, 1.0 + uGa.z);
  g = g * (1.0 - uGb.y * 0.22) + uGb.y * 0.09;
  float lum = clamp(dot(g, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
  g += uGb.z * (uSh * (1.0 - smoothstep(0.0, 0.55, lum)) + uHi * smoothstep(0.45, 1.0, lum));
  return mix(c, clamp(g, 0.0, 1.0), uGb.w);
}
void main() {
  vec2 p = vUv;
  vec3 col;
  float panes = uFx3.x;
  if (panes >= 2.0) {
    float idx = floor(p.y * panes);
    vec2 lp = vec2(p.x, fract(p.y * panes));
    vec2 uv = uWin.xy + (lp - 0.5) * vec2(uWin.z, uWin.w / panes) + vec2((idx - (panes - 1.0) * 0.5) * uWin.z * 0.22, 0.0);
    col = media(uv);
    float edge = min(lp.y, 1.0 - lp.y) * uOut.y / panes;
    col *= smoothstep(0.0, 3.0, edge);
  } else if (uFx3.y > 0.0) {
    // parallax: a soft, slower background and a sharper inset foreground that moves more
    vec2 bgUv = mapUv(0.5 + (p - 0.5) * (1.0 - 0.12 * uFx3.y));
    vec3 bg = mix(media(bgUv), vec3(dot(media(bgUv), vec3(0.33))), 0.3) * 0.55;
    vec2 inset = vec2(0.08, 0.06) * uFx3.y;
    vec2 fp = (p - inset) / (1.0 - 2.0 * inset);
    bool inside = all(greaterThanEqual(fp, vec2(0.0))) && all(lessThanEqual(fp, vec2(1.0)));
    col = inside ? media(mapUv(fp)) : bg;
  } else if (uFx4.x + uFx4.y + uFx4.z + uFx4.w > 0.0) {
    // depth layers from the subject cut-out: the subject moves more than the background (2.5D),
    // the background can blur, fade and catch the subject's shadow
    vec2 uv = mapUv(p);
    float dd = uFx4.x, drift = uFx5.y - 0.5;
    vec2 fgUv = uv + vec2(drift * 0.06 * dd, -drift * 0.015 * dd) * uWin.zw;
    vec2 bgUv = (uv - uWin.xy) * (1.0 - 0.05 * dd) + uWin.xy + vec2(-drift * 0.025 * dd, drift * 0.008 * dd) * uWin.zw;
    float m;
    vec3 bg, fg;
    if (uHasMask > 0.5) {
      // soft cut-out edge, averaged over a few nearby points so the low-resolution mask doesn't
      // shimmer as the picture moves
      vec2 mo = 1.5 / vec2(textureSize(uMask, 0));
      float mk = (maskAt(fgUv) * 2.0 + maskAt(fgUv + vec2(mo.x, 0.0)) + maskAt(fgUv - vec2(mo.x, 0.0)) + maskAt(fgUv + vec2(0.0, mo.y)) + maskAt(fgUv - vec2(0.0, mo.y))) / 6.0;
      m = smoothstep(0.25, 0.75, mk);
      fg = media(fgUv);
      if (uFx4.y > 0.0) {
        vec3 acc = media(bgUv); float r = uFx4.y * 0.03;
        // blur samples read the picture directly (each media() call can itself take ~10 samples)
        for (int i = 0; i < 12; i++) { float a = float(i) * 0.5236; acc += tap(bgUv + vec2(cos(a), sin(a)) * r * (i < 6 ? 0.5 : 1.0)); }
        bg = acc / 13.0;
      } else bg = media(bgUv);
    } else {
      // no subject (scenery): the lower part of the frame is treated as nearer (ground plane)
      m = smoothstep(0.35, 1.0, p.y);
      fg = media(mix(bgUv, fgUv, m));
      bg = fg;
      if (uFx4.y > 0.0) { float f = 1.0 - smoothstep(0.12, 0.5, distance(p, vec2(0.5))); m = max(m, f); }
    }
    if (uFx4.z > 0.0) bg = mix(bg, vec3(dot(bg, vec3(0.3333))) * 0.75 + vec3(0.04, 0.05, 0.08), uFx4.z * 0.7);
    if (uFx4.w > 0.0 && uHasMask > 0.5) {
      // soft drop shadow of the subject on the background, offset down-right
      float sh = 0.0;
      for (int i = 0; i < 5; i++) sh += smoothstep(0.3, 0.7, maskAt(fgUv - (vec2(0.035, 0.045) + vec2(float(i) * 0.004)) * uWin.zw));
      bg *= 1.0 - uFx4.w * 0.7 * (sh / 5.0);
    }
    col = mix(bg, fg, m);
  } else {
    col = media(mapUv(p));
  }
  col = grade(enhance(col));
  if (uFx5.x > 0.0) {
    // cinematic glow: bright parts bleed light around them
    vec2 uv0 = mapUv(p); vec3 b = vec3(0.0);
    for (int i = 0; i < 12; i++) { float a = float(i) * 0.5236; vec2 o2 = vec2(cos(a), sin(a)) * (i < 6 ? 0.01 : 0.022); b += max(tap(uv0 + o2) - 0.55, 0.0); } // bright-pass on the raw picture: same glow, far less work
    col += b / 12.0 * uFx5.x * 2.2;
  }
  if (uFx2.z > 0.0) {
    float t = uTime * 0.15;
    vec2 lc = vec2(0.8 + 0.25 * sin(t), 0.15 + 0.2 * cos(t * 0.7));
    float d = distance(p * vec2(uOut.x / uOut.y, 1.0), lc * vec2(uOut.x / uOut.y, 1.0));
    col += hue2rgb(uFx2.w) * uFx2.z * smoothstep(0.9, 0.0, d) * 0.8;
  }
  float v = distance(p, vec2(0.5));
  col *= 1.0 - uFx.x * smoothstep(0.32, 0.9, v);
  if (uFx.y > 0.0) col += (hash(p * uOut + fract(uTime * 7.13)) - 0.5) * uFx.y * 0.16;
  o = vec4(clamp(col, 0.0, 1.0) * uRot.z, 1.0);
}`;

// ---- pass 2: transition between two clip textures --------------------------------------
export const TRANSITION_IDS: Record<string, number> = {
  cut: 0, crossDissolve: 1, blurDissolve: 2, whipPan: 3, zoomPunch: 4, flash: 5, glitch: 6, lightLeak: 7, filmBurn: 8,
  spin: 9, cube3d: 10, maskWipe: 11, circleReveal: 12, slide: 13, dipToBlack: 14,
  cinematicZoom: 15, swipe: 16, matchCut: 17, splitReveal: 18, velocity: 19,
};

const TRANS_FS = COMMON + `
uniform sampler2D uA;
uniform sampler2D uB;
uniform float uP;
uniform int uType;
uniform vec2 uDir;
uniform vec3 uPar;  // amount/intensity/blur, softness, hue(0..1) or turns
// clip textures were drawn into framebuffers, which store rows bottom-up: flip y when reading
vec3 A(vec2 uv) { uv = clamp(uv, 0.0, 1.0); return texture(uA, vec2(uv.x, 1.0 - uv.y)).rgb; }
vec3 B(vec2 uv) { uv = clamp(uv, 0.0, 1.0); return texture(uB, vec2(uv.x, 1.0 - uv.y)).rgb; }
vec3 blurA(vec2 uv, vec2 d) { vec3 c = vec3(0.0); for (int i = 0; i < 9; i++) c += A(uv + d * (float(i) / 8.0 - 0.5)); return c / 9.0; }
vec3 blurB(vec2 uv, vec2 d) { vec3 c = vec3(0.0); for (int i = 0; i < 9; i++) c += B(uv + d * (float(i) / 8.0 - 0.5)); return c / 9.0; }
vec3 disk(bool b, vec2 uv, float r) { vec3 c = b ? B(uv) : A(uv); for (int i = 0; i < 8; i++) { float a = float(i) * 0.785398; vec2 o2 = vec2(cos(a), sin(a)) * r; c += b ? B(uv + o2) : A(uv + o2); } return c / 9.0; }
float ease(float x) { return x < 0.5 ? 4.0 * x * x * x : 1.0 - pow(-2.0 * x + 2.0, 3.0) / 2.0; }
void main() {
  vec2 uv = vUv;
  float p = clamp(uP, 0.0, 1.0), e = ease(p), bump = sin(p * 3.14159265);
  float oa = uOut.x / uOut.y;
  vec3 c;
  if (uType == 0) { c = p < 0.5 ? A(uv) : B(uv); }
  else if (uType == 1) { c = mix(A(uv), B(uv), e); }
  else if (uType == 2) { float r = bump * 0.03 * uPar.x; c = mix(disk(false, uv, r), disk(true, uv, r), e); }
  else if (uType == 3) {
    vec2 d = uDir * bump * 0.25 * (0.4 + uPar.x);
    c = e < 0.5 ? blurA(uv + uDir * e, d) : blurB(uv + uDir * (e - 1.0), d);
  }
  else if (uType == 4) {
    float z = p < 0.5 ? 1.0 + e * 1.4 * uPar.x : 1.0 + (1.0 - e) * 1.4 * uPar.x;
    vec2 q = (uv - 0.5) / z + 0.5;
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 8; i++) { vec2 qi = mix(q, vec2(0.5), float(i) * 0.012 * bump); acc += p < 0.5 ? A(qi) : B(qi); }
    c = acc / 8.0 + bump * 0.25;
  }
  else if (uType == 5) { c = mix(p < 0.5 ? A(uv) : B(uv), vec3(1.0), pow(bump, 2.0) * uPar.x); }
  else if (uType == 6) {
    float t = floor(p * 14.0);
    float row = floor(uv.y * 22.0);
    float jitter = (hash(vec2(row, t)) - 0.5) * 0.18 * bump * uPar.x;
    vec2 g = vec2(uv.x + jitter, uv.y);
    float s = 0.012 * bump * uPar.x;
    bool useB = hash(vec2(row * 0.3, t + 1.0)) < p;
    c = useB ? vec3(B(g + vec2(s, 0.0)).r, B(g).g, B(g - vec2(s, 0.0)).b) : vec3(A(g + vec2(s, 0.0)).r, A(g).g, A(g - vec2(s, 0.0)).b);
    c += (hash(uv * uOut + t) - 0.5) * 0.2 * bump;
  }
  else if (uType == 7) {
    vec3 leak = hue2rgb(uPar.z) * smoothstep(1.0, 0.0, abs(uv.x - (1.2 - 1.4 * p) - uv.y * 0.3) * 2.0);
    c = mix(A(uv), B(uv), smoothstep(0.35, 0.65, p)) + leak * bump * 1.1;
  }
  else if (uType == 8) {
    float n = hash(floor(uv * vec2(oa, 1.0) * 6.0)) * 0.5 + hash(floor(uv * vec2(oa, 1.0) * 13.0)) * 0.5;
    float burn = smoothstep(0.0, 0.6, bump * (0.6 + 0.6 * n) * uPar.x - distance(uv, vec2(0.75, 0.3)) * 0.7);
    c = mix(A(uv), B(uv), smoothstep(0.4, 0.6, p)) + vec3(1.0, 0.45, 0.1) * burn * 1.3;
  }
  else if (uType == 9) {
    float ang = (p < 0.5 ? e : e - 1.0) * 6.2831853 * uPar.z;
    float z = 1.0 + bump * 0.8;
    vec2 q = (uv - 0.5) * vec2(oa, 1.0);
    q = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * q * z;
    q = q / vec2(oa, 1.0) + 0.5;
    c = p < 0.5 ? disk(false, q, bump * 0.01) : disk(true, q, bump * 0.01);
  }
  else if (uType == 10) {
    float x = uDir.x >= 0.0 ? uv.x : 1.0 - uv.x;
    float b = 1.0 - e;
    if (x < b) { float lx = x / max(b, 0.001); float sh = mix(1.0, 0.82, e); vec2 q = vec2(uDir.x >= 0.0 ? lx : 1.0 - lx, (uv.y - 0.5) / mix(1.0, sh, lx) + 0.5); c = A(q) * (1.0 - e * 0.5); }
    else { float lx = (x - b) / max(e, 0.001); float sh = mix(0.82, 1.0, e); vec2 q = vec2(uDir.x >= 0.0 ? lx : 1.0 - lx, (uv.y - 0.5) / mix(sh, 1.0, lx) + 0.5); c = B(q) * (0.5 + e * 0.5); }
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) c = vec3(0.0);
  }
  else if (uType == 11) {
    float coord = dot(uv - 0.5, -normalize(uDir)) + 0.5;
    float soft = max(0.001, uPar.y);
    // the incoming clip B grows from the starting edge: weight 0 at e = 0, 1 at e = 1
    c = mix(B(uv), A(uv), smoothstep(e * (1.0 + soft) - soft, e * (1.0 + soft), 1.0 - coord));
  }
  else if (uType == 12) {
    float d = distance(uv * vec2(oa, 1.0), vec2(0.5 * oa, 0.5));
    float r = e * (0.5 * sqrt(oa * oa + 1.0) + uPar.y);
    c = mix(B(uv), A(uv), smoothstep(r - uPar.y, r, d));
  }
  else if (uType == 13) { c = e < 1.0 && (uv + uDir * e).x <= 1.0 && (uv + uDir * e).x >= 0.0 && (uv + uDir * e).y <= 1.0 && (uv + uDir * e).y >= 0.0 ? A(uv + uDir * e) : B(uv + uDir * (e - 1.0)); }
  else if (uType == 14) { c = p < 0.5 ? A(uv) * (1.0 - e * 2.0) : B(uv) * ((e - 0.5) * 2.0); }
  else if (uType == 15) {
    // cinematic zoom-through: push into the outgoing shot with a radial blur, land in the next
    float z = p < 0.5 ? 1.0 + e * 2.2 * uPar.x : 1.0 + (1.0 - e) * 2.2 * uPar.x;
    vec2 q = (uv - 0.5) / z + 0.5; vec3 acc = vec3(0.0);
    for (int i = 0; i < 12; i++) { vec2 qi = mix(q, vec2(0.5), float(i) * 0.02 * bump); acc += p < 0.5 ? A(qi) : B(qi); }
    c = acc / 12.0 * (1.0 - 0.55 * bump * smoothstep(0.2, 0.8, distance(uv, vec2(0.5)))) + bump * 0.12;
  }
  else if (uType == 16) {
    // swipe: the next shot pushes in with a motion streak and a bright edge
    vec2 d = uDir * bump * 0.09 * uPar.x;
    float edge = dot(uv - 0.5, -normalize(uDir)) + 0.5;
    bool showB = edge < e;
    c = showB ? blurB(uv + uDir * (e - 1.0), d) : blurA(uv + uDir * e, d);
    c += vec3(1.0) * smoothstep(0.02, 0.0, abs(edge - e)) * 0.6 * bump;
  }
  else if (uType == 17) {
    // match cut: the outgoing shot zooms in and the next continues the same zoom, crossing fast
    float w = smoothstep(0.42, 0.58, p);
    vec3 a = A((uv - 0.5) / (1.0 + 0.45 * uPar.x * e) + 0.5);
    vec3 b = B((uv - 0.5) / (1.0 + 0.45 * uPar.x * (1.0 - e)) + 0.5);
    c = mix(a, b, w);
  }
  else if (uType == 18) {
    // split-screen reveal: the next shot rises in staggered strips
    float n = max(2.0, uPar.x * 5.0);
    float k = floor(uv.x * n);
    float local = clamp(e * 1.7 - k / n * 0.7, 0.0, 1.0);
    c = uv.y > 1.0 - local ? B(uv) : A(uv);
    c *= 1.0 - 0.25 * smoothstep(0.004, 0.0, abs(fract(uv.x * n) - 0.0)) * bump;
  }
  else {
    // velocity: the outgoing shot speeds away with growing blur, the next one decelerates in
    float sp = p < 0.5 ? pow(p * 2.0, 3.0) : pow((1.0 - p) * 2.0, 3.0);
    vec2 d = uDir * (0.04 + 0.18 * sp) * uPar.x;
    c = p < 0.5 ? blurA(uv + uDir * sp * 0.35, d) : blurB(uv - uDir * sp * 0.35, d);
    c += pow(bump, 6.0) * 0.35;
  }
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

// ---- pass 3: bars + text overlay -------------------------------------------------------
// ---- overlay layers: a photo/clip placed in a box (picture-in-picture, extra video tracks) ----
const OVER_FS = COMMON + `
uniform sampler2D uTex;
uniform vec4 uBox;      // x, y, w, h of the box on screen (0..1, y down)
uniform vec3 uRot;      // rotation (rad), opacity, corner radius (fraction of the short side)
uniform float uMediaAspect;
void main() {
  float oa = uOut.x / uOut.y;
  vec2 c = uBox.xy + uBox.zw * 0.5;
  vec2 q = (vUv - c) * vec2(oa, 1.0);
  float cs = cos(-uRot.x), sn = sin(-uRot.x);
  q = mat2(cs, -sn, sn, cs) * q;
  q /= vec2(oa, 1.0);
  vec2 lp = q / uBox.zw + 0.5;           // 0..1 inside the box
  if (any(lessThan(lp, vec2(0.0))) || any(greaterThan(lp, vec2(1.0)))) discard;
  // rounded corners
  vec2 px = lp * uBox.zw * vec2(oa, 1.0), size = uBox.zw * vec2(oa, 1.0);
  float r = uRot.z * min(size.x, size.y);
  vec2 d = max(abs(px - size * 0.5) - (size * 0.5 - r), 0.0);
  float edge = 1.0 - smoothstep(r - 0.002, r, length(d));
  // cover-fit the media inside the box
  float ba = (uBox.z * oa) / uBox.w;
  vec2 uv = lp;
  if (uMediaAspect > ba) uv.x = 0.5 + (lp.x - 0.5) * ba / uMediaAspect; else uv.y = 0.5 + (lp.y - 0.5) * uMediaAspect / ba;
  vec3 col = texture(uTex, clamp(uv, 0.0, 1.0)).rgb;
  o = vec4(col, uRot.y * edge);
}`;

const FINAL_FS = COMMON + `
uniform sampler2D uSrc;
uniform sampler2D uText;
uniform float uBars;     // fraction of height covered by each bar
uniform float uHasText;
uniform vec4 uOv1;   // lens flare amount, flare hue, particles amount, particles hue
uniform vec4 uOv2;   // bokeh amount, bokeh hue, dust amount, vintage amount
uniform float uT;    // seconds
uniform float uSharp; // clarity: unsharp mask strength on the finished picture
uniform vec4 uEra;    // era looks: film (Super 8 / 35 mm), VHS (80s-2000s), hologram (future), (unused)
// smooth value noise for organic motion (gate weave, tracking drift)
float vnoise(float x) { float i = floor(x), f = fract(x); return mix(hash(vec2(i, 17.0)), hash(vec2(i + 1.0, 17.0)), f * f * (3.0 - 2.0 * f)); }
void main() {
  vec2 suv = vec2(vUv.x, 1.0 - vUv.y); // framebuffer rows are bottom-up
  if (uEra.x > 0.0) {
    // film gate weave: the whole frame wanders a hair, driven by noise (never a regular wobble)
    suv += (vec2(vnoise(uT * 6.0), vnoise(uT * 5.3 + 40.0)) - 0.5) * 0.0024 * uEra.x;
  }
  if (uEra.y > 0.0) {
    // VHS: each line jitters a little, and a tracking band drifts down the picture
    float line = floor(suv.y * uOut.y * 0.5);
    suv.x += (hash(vec2(line, floor(uT * 30.0))) - 0.5) * 0.0018 * uEra.y;
    float band = fract(uT * 0.11 + 0.3);
    float inBand = smoothstep(0.045, 0.0, abs(suv.y - band));
    suv.x += inBand * (hash(vec2(line, uT)) - 0.5) * 0.035 * uEra.y;
    // head-switching noise along the bottom edge: the picture tears sideways there
    suv.x += step(suv.y, 0.035) * (0.012 + (hash(vec2(line, floor(uT * 60.0))) - 0.5) * 0.04) * uEra.y;
  }
  vec3 c = texture(uSrc, suv).rgb;
  if (uSharp > 0.0) {
    // clarity: lift fine detail lost to resizing and compression (luma-only, clamped against halos)
    vec2 px = 1.0 / uOut;
    vec3 blur = (texture(uSrc, suv + vec2(px.x, 0.0)).rgb + texture(uSrc, suv - vec2(px.x, 0.0)).rgb
               + texture(uSrc, suv + vec2(0.0, px.y)).rgb + texture(uSrc, suv - vec2(0.0, px.y)).rgb) * 0.25;
    float d = dot(c - blur, vec3(0.299, 0.587, 0.114));
    c = clamp(c + vec3(clamp(d * uSharp * 2.0, -0.08, 0.08)), 0.0, 1.0);
  }
  float oa = uOut.x / uOut.y;
  vec2 P = vUv * vec2(oa, 1.0);
  float film = max(uEra.x, uOv2.w);
  if (film > 0.0) {
    // film emulation: halation (highlights bleed a warm red-orange glow, as light scatters in the
    // emulsion), a print-like faded toe and warm tone, density-aware grain (heavier in shadows),
    // gentle flicker and a soft round vignette
    vec2 px = 3.5 / uOut;
    vec3 hal = vec3(0.0);
    for (int i = 0; i < 8; i++) { float a = float(i) * 0.785398; hal += max(texture(uSrc, suv + vec2(cos(a), sin(a)) * px * 2.2).rgb - 0.62, 0.0); }
    c += hal / 8.0 * vec3(1.0, 0.42, 0.18) * 1.8 * film;
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(c, c * vec3(1.04, 0.99, 0.9) * 0.9 + vec3(0.045, 0.035, 0.03), 0.65 * film);
    float g = hash(floor(vUv * uOut / 1.5) + floor(uT * 24.0) * 7.13) - 0.5;
    c += g * (0.09 * (1.0 - l) + 0.03) * film;
    c *= 1.0 + (vnoise(uT * 9.0) - 0.5) * 0.06 * film;
    c *= 1.0 - 0.28 * film * smoothstep(0.42, 1.0, distance(vUv, vec2(0.5)) * 1.25);
  }
  if (uEra.y > 0.0) {
    // VHS: colour (chroma) smears to the right and loses detail while brightness stays sharper;
    // soft scanlines, a slight blue-green cast and lifted blacks
    vec2 px = vec2(1.0 / uOut.x, 0.0);
    // tape resolution: brightness a little soft, colour much softer and smeared to the right
    vec3 soft = (texture(uSrc, suv - px * 1.5).rgb + c + texture(uSrc, suv + px * 1.5).rgb) / 3.0;
    vec3 sm = (texture(uSrc, suv - px * 4.0).rgb + texture(uSrc, suv - px * 9.0).rgb + texture(uSrc, suv - px * 15.0).rgb + texture(uSrc, suv - px * 22.0).rgb) / 4.0;
    float y = dot(mix(c, soft, 0.6 * uEra.y), vec3(0.299, 0.587, 0.114));
    vec3 chroma = sm - vec3(dot(sm, vec3(0.299, 0.587, 0.114)));
    c = mix(c, vec3(y) + chroma * 1.25, 0.9 * uEra.y);
    // a red fringe bleeding off bright edges, like an overdriven tape
    c.r += max(texture(uSrc, suv - px * 6.0).r - c.r, 0.0) * 0.35 * uEra.y;
    // scanlines you can see, a blue-green cast, lifted blacks, tape noise
    c *= 1.0 - 0.14 * uEra.y * (0.5 + 0.5 * sin(vUv.y * uOut.y * 3.14159));
    c = mix(c, c * vec3(0.93, 1.0, 1.05) * 0.9 + 0.06, 0.65 * uEra.y);
    c += (hash(floor(vUv * uOut / 2.0) + uT) - 0.5) * 0.08 * uEra.y;
    // the tracking band itself: a bright, noisy streak drifting down
    float bandY = fract(uT * 0.11 + 0.3);
    float streak = smoothstep(0.012, 0.0, abs((1.0 - vUv.y) - bandY));
    c = mix(c, vec3(0.85) * hash(vec2(floor(vUv.x * uOut.x / 3.0), floor(uT * 40.0))), streak * 0.55 * uEra.y);
    // the bottom head-switching strip: noisy and a little brighter
    float strip = step(1.0 - vUv.y, 0.035);
    c = mix(c, c * 0.6 + vec3(hash(vec2(floor(vUv.x * uOut.x / 2.0), floor(uT * 60.0)))) * 0.4, strip * 0.7 * uEra.y);
  }
  if (uEra.z > 0.0) {
    // hologram (future): coloured edges, a faint moving scan grid, a light sheen sweeping across,
    // cool highlights; kept subtle so the picture stays the hero
    vec2 dir = (vUv - 0.5) * 0.004 * uEra.z;
    c = mix(c, vec3(texture(uSrc, suv + dir).r, c.g, texture(uSrc, suv - dir).b), 0.8);
    float grid = smoothstep(0.92, 1.0, abs(sin((vUv.y + uT * 0.02) * uOut.y * 0.25)));
    c += vec3(0.3, 0.9, 1.0) * grid * 0.035 * uEra.z;
    float sweep = smoothstep(0.08, 0.0, abs(fract(uT * 0.25) * 1.6 - 0.3 - (vUv.x * 0.6 + vUv.y * 0.4)));
    c += vec3(0.6, 0.85, 1.0) * sweep * 0.12 * uEra.z;
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(c, c + vec3(-0.02, 0.03, 0.06) * smoothstep(0.5, 1.0, l), uEra.z);
  }
  // overlays sit in the scene's light: they show up in bright, airy areas and fade in dark ones
  float sceneL = clamp(dot(c, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
  float lit = 0.35 + 0.65 * sceneL;
  if (uOv2.z > 0.0) {
    // dust specks and the odd vertical scratch, changing every frame
    float f = floor(uT * 12.0);
    vec2 cell = floor(vUv * vec2(60.0 * oa, 60.0));
    if (hash(cell + f) > 0.994) c = mix(c, vec3(0.06), 0.85 * uOv2.z);
    for (int k = 0; k < 2; k++) { float sx = hash(vec2(f, 7.0 + float(k))); if (hash(vec2(f, 1.3 + float(k))) > 0.35) c = mix(c, vec3(0.95), smoothstep(0.003, 0.0, abs(vUv.x - sx)) * 0.5 * uOv2.z); }
    c = mix(c, c * (0.88 + 0.12 * hash(vec2(f, 2.2))), uOv2.z);
  }
  if (uOv2.x > 0.0) {
    // bokeh: big soft lights drifting slowly
    for (int i = 0; i < 12; i++) {
      float fi = float(i);
      vec2 ctr = vec2(hash(vec2(fi, 1.0)) * oa, fract(hash(vec2(fi, 2.0)) - uT * (0.01 + 0.02 * hash(vec2(fi, 3.0)))));
      float r = 0.04 + 0.08 * hash(vec2(fi, 4.0));
      float d = distance(P, ctr);
      // soft discs with a slightly brighter rim (like a real lens), a touch of depth blur on the far ones
      float far = hash(vec2(fi, 6.0));
      float disc = smoothstep(r, r * mix(0.55, 0.15, far), d);
      float rim = smoothstep(r * 0.98, r * 0.85, d) * (1.0 - smoothstep(r * 0.85, r * 0.6, d));
      c += hue2rgb(uOv2.y + 0.08 * hash(vec2(fi, 5.0))) * (disc * 0.11 + rim * 0.05) * uOv2.x * lit;
    }
  }
  if (uOv1.z > 0.0) {
    // particles: small sparkles floating upward
    for (int i = 0; i < 40; i++) {
      float fi = float(i);
      vec2 ctr = vec2(fract(hash(vec2(fi, 9.0)) + 0.03 * sin(uT * 0.7 + fi)) * oa, fract(hash(vec2(fi, 8.0)) - uT * (0.03 + 0.05 * hash(vec2(fi, 7.0)))));
      float d = distance(P, ctr);
      float tw = 0.6 + 0.4 * sin(uT * 6.0 + fi * 2.3);
      // each sparkle has its own size and depth: near ones bigger and softer, far ones tiny and crisp
      float sz = mix(0.004, 0.014, hash(vec2(fi, 11.0)));
      float core = exp(-pow(d / sz, 2.0) * 2.0);
      c += hue2rgb(uOv1.w) * (core * 0.9 * tw + exp(-pow(d / (sz * 3.5), 2.0)) * 0.12) * uOv1.z * lit;
    }
  }
  if (uOv1.x > 0.0) {
    // lens flare: a bright source drifting across the top, a horizontal streak and ghosts
    vec2 src = vec2((0.2 + 0.6 * fract(uT * 0.04)) * oa, 0.18);
    vec2 ctr = vec2(0.5 * oa, 0.5);
    float d = distance(P, src);
    vec3 fc = hue2rgb(uOv1.y);
    c += (vec3(1.0) * smoothstep(0.12, 0.0, d) * 0.55 + fc * smoothstep(0.35, 0.0, d) * 0.2) * uOv1.x * lit;
    c += fc * smoothstep(0.012, 0.0, abs(P.y - src.y)) * smoothstep(0.6, 0.0, abs(P.x - src.x)) * 0.35 * uOv1.x;
    for (int i = 1; i <= 3; i++) { vec2 g = mix(src, ctr, 0.6 + 0.45 * float(i)); c += fc * smoothstep(0.05 * float(i), 0.0, distance(P, g)) * 0.12 * uOv1.x; }
  }
  if (vUv.y < uBars || vUv.y > 1.0 - uBars) c = vec3(0.0);
  if (uHasText > 0.5) { vec4 t = texture(uText, vUv); c = c * (1.0 - t.a) + t.rgb; }
  o = vec4(c, 1.0);
}`;

const DIRS: Record<string, [number, number]> = { left: [1, 0], right: [-1, 0], up: [0, 1], down: [0, -1] };
const num = (v: unknown, d: number) => (typeof v === "number" ? v : d);

interface Target { tex: WebGLTexture; fbo: WebGLFramebuffer }

export class Compositor {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  readonly width: number;
  readonly height: number;
  private gl: WebGL2RenderingContext;
  private progs: { clip: WebGLProgram; trans: WebGLProgram; final: WebGLProgram; over: WebGLProgram };
  private overTex: WebGLTexture | null = null;
  private overUploaded: TexImageSource | null = null;
  /** clarity: unsharp-mask strength of the final picture (0 = off) */
  sharpen = 0.35;
  /** the music's beats and drops (ms) for beat pulses, set at the start of each render */
  private beats: number[] = [];
  private drops: number[] = [];
  private targets: Target[];
  private mediaTex: [WebGLTexture, WebGLTexture];
  private maskTex: [WebGLTexture, WebGLTexture];
  private maskOf: [string | null, string | null] = [null, null];
  private textTex: WebGLTexture;
  private textCanvas: OffscreenCanvas;
  private uni = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas, width: number, height: number) {
    this.canvas = canvas;
    this.width = width;
    this.height = height;
    canvas.width = width;
    canvas.height = height;
    const gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true, premultipliedAlpha: false, antialias: false, alpha: false }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error("This device can't run the video engine (WebGL2 is not available).");
    this.gl = gl;
    this.progs = { clip: this.program(CLIP_FS), trans: this.program(TRANS_FS), final: this.program(FINAL_FS), over: this.program(OVER_FS) };
    this.targets = [this.target(), this.target(), this.target()];
    this.mediaTex = [this.texture(), this.texture()];
    this.maskTex = [this.texture(), this.texture()];
    this.textTex = this.texture();
    this.textCanvas = new OffscreenCanvas(width, height);
    gl.bindVertexArray(gl.createVertexArray());
  }

  private program(fs: string): WebGLProgram {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("shader: " + gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("link: " + gl.getProgramInfoLog(p));
    return p;
  }

  private texture(): WebGLTexture {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    return t;
  }

  private target(): Target {
    const gl = this.gl, tex = this.texture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.width, this.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo };
  }

  private u(p: WebGLProgram, name: string): WebGLUniformLocation | null {
    let m = this.uni.get(p);
    if (!m) { m = new Map(); this.uni.set(p, m); }
    if (!m.has(name)) m.set(name, this.gl.getUniformLocation(p, name));
    return m.get(name)!;
  }

  private draw(p: WebGLProgram, out: WebGLFramebuffer | null, textures: WebGLTexture[], set: (u: (n: string) => WebGLUniformLocation | null) => void) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, out);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(p);
    textures.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    gl.uniform2f(this.u(p, "uOut"), this.width, this.height);
    set((n) => this.u(p, n));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Upload a subject mask into a slot (only when it changes). */
  private uploadMask(slot: 0 | 1, key: string, m: SubjectMaskData | null) {
    if (this.maskOf[slot] === key) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex[slot]);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (m) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, m.w, m.h, 0, gl.RED, gl.UNSIGNED_BYTE, m.data);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    this.maskOf[slot] = key;
  }

  private renderClip(clip: Clip, local: number, timeMs: number, mediaAspect: number, slot: 0 | 1, target: Target, hasMask = false) {
    const gl = this.gl;
    // a freeze frame holds the whole picture, camera move included
    const fr = clip.effects.find((e) => e.type === "freeze");
    if (fr) local = Math.min(local, num(fr.params.at, 0.55));
    const pose: ClipPose = { ...poseAt(clip.keyframes, local) };
    const hh = num(clip.effects.find((e) => e.type === "handheld")?.params.amount, 0);
    if (hh > 0) {
      // handheld: slow, irregular drift and a hint of roll, like a camera held by a person
      const t = timeMs / 1000, ph = (clip.id.charCodeAt(clip.id.length - 1) % 7) * 1.7;
      pose.x += hh * (0.006 * Math.sin(t * 1.31 + ph) + 0.0035 * Math.sin(t * 2.73 + ph * 2.1));
      pose.y += hh * (0.005 * Math.sin(t * 1.07 + ph * 1.3) + 0.003 * Math.sin(t * 3.11 + ph));
      pose.rotation += hh * 0.45 * Math.sin(t * 0.83 + ph);
      pose.scale *= 1 + 0.025 * hh; // a little extra zoom so drifting never shows an edge
    }
    const bp = num(clip.effects.find((e) => e.type === "beatPulse")?.params.amount, 0);
    if (bp > 0 && this.beats.length) {
      // beat pulse: a quick punch-in on each beat that settles in ~0.15 s; drops hit harder with a shake
      // pulse on every other beat (the downbeats) and on drops: musical, not busy
      let last = -1;
      for (let i = 0; i < this.beats.length; i++) {
        const b = this.beats[i];
        if (b > timeMs) break;
        if (i % 2 === 0 || this.drops.some((d) => Math.abs(d - b) < 40)) last = b;
      }
      if (last >= 0) {
        const dt = timeMs - last, drop = this.drops.some((d) => Math.abs(d - last) < 40);
        // rises over ~50 ms and settles over ~150 ms (a one-frame jump reads as a glitch, not a beat)
        const env = (1 - Math.exp(-dt / (drop ? 45 : 35))) * Math.exp(-dt / (drop ? 230 : 160)) * 1.6;
        pose.scale *= 1 + bp * (drop ? 0.025 : 0.015) * env;
        if (drop) pose.x += bp * 0.004 * env * Math.sin(dt * 0.03);
      }
    }
    const outAspect = this.width / this.height;
    const win = cropWindow(mediaAspect, outAspect, clip.focal, pose);
    const fx = new Map<string, EffectRef>(clip.effects.map((e) => [e.type, e]));
    const grade = fx.get("grade");
    const look = LOOKS[String(grade?.params.look ?? "natural")] ?? LOOKS.natural;
    const enh = fx.get("enhance");
    const moodLook = MOOD_LOOKS[String(enh?.params.mood ?? "natural") as Mood] ?? MOOD_LOOKS.natural;
    const amount = num(grade?.params.amount, grade ? 1 : 0);
    // motion blur follows how fast the frame is moving right now
    const ahead = poseAt(clip.keyframes, Math.min(1, local + 0.02));
    // streak length ~8x the per-frame movement: visible on pans, strong on whips (templates use it as a look)
    // capped and shorter, so blur doesn't pump on and off in the first frames after a cut
    const capV = (v: number) => Math.max(-0.04, Math.min(0.04, v));
    const mdir: [number, number] = [capV((ahead.x - pose.x) * 12), capV((ahead.y - pose.y) * 12)];
    const leak = fx.get("lightLeakOverlay");
    const dirBlur = fx.get("directionalBlur");
    this.draw(this.progs.clip, target.fbo, [this.mediaTex[slot], this.maskTex[slot]], (u) => {
      gl.uniform1i(u("uTex"), 0);
      gl.uniform1i(u("uMask"), 1);
      const ep = enh?.params ?? {};
      gl.uniform1f(u("uEnh"), enh ? 1 : 0);
      gl.uniform4f(u("uE1"), num(ep.exp, 0), num(ep.black, 0), num(ep.white, 1), num(ep.vib, 0));
      gl.uniform4f(u("uE2"), num(ep.wbR, 1), num(ep.wbG, 1), num(ep.wbB, 1), num(ep.lift, 0));
      gl.uniform4f(u("uM1"), moodLook.shadow[0], moodLook.shadow[1], moodLook.shadow[2], num(ep.moodAmt, 0));
      gl.uniform4f(u("uM2"), moodLook.high[0], moodLook.high[1], moodLook.high[2], 0);
      gl.uniform2f(u("uM3"), moodLook.sat, moodLook.contrast);
      gl.uniform1f(u("uHasMask"), hasMask ? 1 : 0);
      gl.uniform4f(u("uFx4"), num(fx.get("parallax3d")?.params.depth, 0), num(fx.get("bgBlur")?.params.amount, 0), num(fx.get("depthFog")?.params.amount, 0), num(fx.get("subjectShadow")?.params.amount, 0));
      gl.uniform2f(u("uFx5"), num(fx.get("glow")?.params.amount, 0), local);
      gl.uniform4f(u("uWin"), win.cx, win.cy, win.w, win.h);
      gl.uniform3f(u("uRot"), (pose.rotation * Math.PI) / 180, (pose.rotationY * Math.PI) / 180, Math.max(0, Math.min(1, pose.opacity)));
      gl.uniform1f(u("uBlur"), Math.max(0, pose.blur));
      gl.uniform4f(u("uGa"), look.exposure, look.contrast, look.saturation, look.temperature);
      gl.uniform4f(u("uGb"), look.tint, look.fade, look.split, amount);
      gl.uniform3f(u("uSh"), ...look.shadow);
      gl.uniform3f(u("uHi"), ...look.highlight);
      gl.uniform4f(u("uFx"), num(fx.get("vignette")?.params.amount, 0), num(fx.get("filmGrain")?.params.amount, 0), num(fx.get("rgbSplit")?.params.amount, 0), num(fx.get("motionBlur")?.params.amount, 0));
      gl.uniform2f(u("uMdir"), mdir[0], mdir[1]);
      gl.uniform4f(u("uFx2"), num(dirBlur?.params.amount, 0), (num(dirBlur?.params.angle, 0) * Math.PI) / 180, num(leak?.params.amount, 0), num(leak?.params.hue, 30) / 360);
      gl.uniform2f(u("uFx3"), fx.has("splitScreen") ? num(fx.get("splitScreen")!.params.panes, 2) : 0, num(fx.get("parallax")?.params.depth, 0));
      gl.uniform1f(u("uTime"), timeMs / 1000);
    });
  }

  /** what each media slot holds now: a photo's pixels never change, so the same bitmap isn't re-sent */
  private uploaded: [TexImageSource | null, TexImageSource | null] = [null, null];

  private upload(slot: 0 | 1, image: TexImageSource) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.mediaTex[slot]);
    // video frames come from a small pool of reused canvases (same object, new pixels): always upload
    // those; an ImageBitmap (photo) already in this slot is skipped (8 MB per 1080p frame saved)
    const still = typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap;
    if (still && this.uploaded[slot] === image) return;
    this.uploaded[slot] = still ? image : null;
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    // photos get mipmaps (made once, they're cached): shrinking a big photo stays smooth and detailed
    // instead of shimmering; video frames change every frame, so they keep plain linear filtering
    if (still) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
    else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }

  /** Wait until the GPU has finished the frame (export timing: otherwise drawing is billed to encoding). */
  finish() { const gl = this.gl; gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.px1); } // a 1-pixel read waits for the frame
  private px1 = new Uint8Array(4);

  /** Render the frame at `timeMs` into the canvas. */
  /** `strict` (export): a clip whose picture can't be read is an error instead of a black frame. */
  async render(tl: Timeline, timeMs: number, media: MediaSource, strict = false): Promise<void> {
    this.beats = tl.music?.beatsMs ?? [];
    this.drops = tl.music?.dropsMs ?? [];
    const gl = this.gl;
    // a lost context (phone backgrounded the app, GPU reset) draws nothing: never hand out blank frames
    if (gl.isContextLost()) throw new Error("The graphics engine was reset (the app may have gone to the background). Please try again.");
    const act = activeAt(tl, timeMs);
    const load = async (c: Clip | undefined, key: string) => {
      if (!c?.assetId) return null;
      const asset = tl.assets[c.assetId];
      const src = asset.kind === "video" ? sourceTimeMs(c, timeMs, asset.durationMs) : 0;
      return media.frame(c.assetId, src, key);
    };
    const [fa, fb] = await Promise.all([load(act.a?.clip, act.a?.clip.id ?? "a"), load(act.b?.clip, act.b?.clip.id ?? "b")]);
    // subject masks only matter for the depth effects (2.5D, background blur, fog, shadow)
    const DEPTH = new Set(["parallax3d", "bgBlur", "depthFog", "subjectShadow"]);
    const wantMask = (c?: Clip) => !!c?.assetId && c.effects.some((e) => DEPTH.has(e.type)) && !!media.mask;
    const [ma, mb] = await Promise.all([wantMask(act.a?.clip) ? media.mask!(act.a!.clip.assetId!) : null, wantMask(act.b?.clip) ? media.mask!(act.b!.clip.assetId!) : null]);
    if (strict) {
      for (const [x, f] of [[act.a, fa], [act.b, fb]] as const) {
        if (x?.clip.assetId && !f) throw new Error(`Couldn't read "${tl.assets[x.clip.assetId]?.name ?? x.clip.assetId}" at ${(timeMs / 1000).toFixed(1)} s.`);
      }
    }

    const [ta, tb, tc] = this.targets;
    let shown: Target = ta;
    if (act.a && fa) { this.upload(0, fa.image); this.uploadMask(0, `${act.a.clip.assetId}|${!!ma}`, ma); this.renderClip(act.a.clip, act.a.local, timeMs, fa.width / fa.height, 0, ta, !!ma); }
    else { gl.bindFramebuffer(gl.FRAMEBUFFER, ta.fbo); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    if (act.b && fb && act.transition) {
      this.upload(1, fb.image);
      this.uploadMask(1, `${act.b.clip.assetId}|${!!mb}`, mb);
      this.renderClip(act.b.clip, act.b.local, timeMs, fb.width / fb.height, 1, tb, !!mb);
      const x = act.transition;
      const id = TRANSITION_IDS[x.type] ?? 1;
      const dir = DIRS[String(x.params.direction ?? "left")] ?? DIRS.left;
      const par: [number, number, number] = [
        x.type === "splitReveal" ? num(x.params.panes, 3) / 5 : num(x.params.amount ?? x.params.intensity ?? x.params.blur, 0.7),
        num(x.params.softness, 0.12),
        x.type === "spin" ? num(x.params.turns, 0.5) : num(x.params.hue, 30) / 360,
      ];
      this.draw(this.progs.trans, tc.fbo, [ta.tex, tb.tex], (u) => {
        gl.uniform1i(u("uA"), 0);
        gl.uniform1i(u("uB"), 1);
        gl.uniform1f(u("uP"), act.progress);
        gl.uniform1i(u("uType"), id);
        gl.uniform2f(u("uDir"), dir[0], dir[1]);
        gl.uniform3f(u("uPar"), ...par);
      });
      shown = tc;
    }

    // overlay layers (extra video tracks, picture-in-picture photos/clips), drawn over the picture
    const overlays: Clip[] = [];
    let mainSeen = false;
    for (const tr of tl.tracks) {
      if (tr.kind === "video" && !mainSeen) { mainSeen = true; continue; }
      if (tr.kind !== "video" && tr.kind !== "overlay") continue;
      for (const oc of tr.clips) if (oc.assetId && timeMs >= oc.startMs && timeMs < oc.startMs + oc.durationMs) overlays.push(oc);
    }
    for (const oc of overlays) {
      const asset = tl.assets[oc.assetId!];
      const src = asset?.kind === "video" ? sourceTimeMs(oc, timeMs, asset.durationMs) : 0;
      const f = await media.frame(oc.assetId!, src, oc.id);
      if (!f) { if (strict) throw new Error(`Couldn't read "${asset?.name ?? oc.assetId}".`); continue; }
      this.overTex ??= this.texture();
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.overTex);
      const still = typeof ImageBitmap !== "undefined" && f.image instanceof ImageBitmap;
      if (!(still && this.overUploaded === f.image)) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f.image); this.overUploaded = still ? f.image : null; }
      const lc = Math.max(0, Math.min(1, (timeMs - oc.startMs) / oc.durationMs));
      const pose = poseAt(oc.keyframes, lc);
      const box = oc.box ?? { x: 0, y: 0, w: 1, h: 1 };
      // fades in/out (ms) and keyframed opacity
      const fadeIn = oc.fadeInMs ? Math.min(1, (timeMs - oc.startMs) / oc.fadeInMs) : 1;
      const fadeOut = oc.fadeOutMs ? Math.min(1, (oc.startMs + oc.durationMs - timeMs) / oc.fadeOutMs) : 1;
      const w = box.w * pose.scale, h = box.h * pose.scale;
      const bx = box.x + pose.x + (box.w - w) / 2, by = box.y + pose.y + (box.h - h) / 2;
      gl.enable(gl.BLEND);
      if (oc.blend === "add") gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      else if (oc.blend === "screen") gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
      else if (oc.blend === "multiply") gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA);
      else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this.draw(this.progs.over, shown.fbo, [this.overTex], (u) => {
        gl.uniform1i(u("uTex"), 0);
        gl.uniform4f(u("uBox"), bx, by, w, h);
        gl.uniform3f(u("uRot"), (pose.rotation * Math.PI) / 180, Math.max(0, Math.min(1, pose.opacity * fadeIn * fadeOut)), box.w < 1 || box.h < 1 ? 0.06 : 0);
        gl.uniform1f(u("uMediaAspect"), f.width / f.height);
      });
      gl.disable(gl.BLEND);
    }
    // generated overlays (particles, bokeh, flares…) on overlay tracks add to the final-pass effects
    const gen = new Map<string, number>();
    for (const tr of tl.tracks) if (tr.kind === "overlay") for (const oc of tr.clips) {
      if (!oc.generator || timeMs < oc.startMs || timeMs >= oc.startMs + oc.durationMs) continue;
      const lc = (timeMs - oc.startMs) / oc.durationMs;
      const fade = Math.min(1, lc / 0.1, (1 - lc) / 0.1);
      const kind = oc.generator.type === "confetti" ? "particles" : oc.generator.type === "lightSweep" ? "lensFlare" : oc.generator.type;
      gen.set(kind, Math.max(gen.get(kind) ?? 0, num(oc.generator.params.amount, 0.6) * fade));
    }

    // cinema bars from the clip on screen (the incoming one during a transition)
    const top = act.b && act.transition && act.progress > 0.5 ? act.b.clip : act.a?.clip;
    const lb = top?.effects.find((e) => e.type === "letterbox");
    const aspect = this.width / this.height;
    const bars = lb ? (aspect >= 1 ? Math.max(0, (1 - aspect / num(lb.params.ratio, 2.39)) / 2) : 0.07) : 0;

    const hasText = act.texts.length > 0;
    if (hasText) {
      // canvas text doesn't wait for web fonts: load the clip's font first (cached after once)
      await Promise.all(act.texts.map((t) => (t.clip.text ? ensureFont(t.clip.text) : undefined)));
      const g = this.textCanvas.getContext("2d")!;
      g.clearRect(0, 0, this.width, this.height);
      for (const t of act.texts) drawText(g, t.clip, t.local, this.width, this.height, bars);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textTex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.textCanvas);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }
    this.draw(this.progs.final, null, [shown.tex, this.textTex], (u) => {
      gl.uniform1i(u("uSrc"), 0);
      gl.uniform1i(u("uText"), 1);
      gl.uniform1f(u("uBars"), bars);
      gl.uniform1f(u("uHasText"), hasText ? 1 : 0);
      const ov = new Map((top?.effects ?? []).map((e) => [e.type, e]));
      const amt = (k: string) => Math.max(num(ov.get(k)?.params.amount, 0), gen.get(k) ?? 0);
      gl.uniform4f(u("uOv1"), amt("lensFlare"), num(ov.get("lensFlare")?.params.hue, 35) / 360, amt("particles"), num(ov.get("particles")?.params.hue, 45) / 360);
      gl.uniform4f(u("uOv2"), amt("bokeh"), num(ov.get("bokeh")?.params.hue, 30) / 360, amt("dust"), num(ov.get("vintage")?.params.amount, 0));
      gl.uniform1f(u("uT"), timeMs / 1000);
      gl.uniform1f(u("uSharp"), this.sharpen);
      gl.uniform4f(u("uEra"), amt("film"), amt("vhs"), amt("holo"), 0);
    });
  }

  /** Read back the current frame (for tests and the preview = export check). */
  readPixels(): Uint8Array {
    const gl = this.gl;
    const px = new Uint8Array(this.width * this.height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px;
  }

  /** Free GPU resources. The canvas stays usable, so a new Compositor can take it over (React re-mounts). */
  destroy() {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    for (const t of this.targets) { gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.tex); }
    for (const t of [...this.mediaTex, ...this.maskTex, this.textTex]) gl.deleteTexture(t);
    for (const p of Object.values(this.progs)) gl.deleteProgram(p);
    if (this.overTex) gl.deleteTexture(this.overTex);
  }
}

export { valueAt };
