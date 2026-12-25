/**
 * Beat detection for user music: onset strength (spectral flux) → tempo (autocorrelation, with a
 * preference around 120 bpm) → beat positions (dynamic programming, after Ellis 2007, "Beat
 * Tracking by Dynamic Programming"). Pure maths on a mono sample array; unit-tested.
 */

export interface BeatResult { bpm: number; beatsMs: number[]; confidence: number }

const HOP = 512, WIN = 1024;

/** In-place radix-2 FFT on (re, im). */
function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

/** Onset strength per hop (spectral flux of log magnitude), normalised to 0..1. */
export function onsetEnvelope(samples: Float32Array, sampleRate: number): { env: Float32Array; hopSec: number } {
  const frames = Math.max(0, Math.floor((samples.length - WIN) / HOP));
  const env = new Float32Array(frames);
  const win = new Float32Array(WIN).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN));
  let prev = new Float32Array(WIN / 2);
  const re = new Float32Array(WIN), im = new Float32Array(WIN);
  for (let f = 0; f < frames; f++) {
    const off = f * HOP;
    for (let i = 0; i < WIN; i++) { re[i] = samples[off + i] * win[i]; im[i] = 0; }
    fft(re, im);
    const mag = new Float32Array(WIN / 2);
    let flux = 0;
    for (let k = 1; k < WIN / 2; k++) {
      mag[k] = Math.log1p(100 * Math.hypot(re[k], im[k]));
      const d = mag[k] - prev[k];
      if (d > 0) flux += d;
    }
    env[f] = flux;
    prev = mag;
  }
  // remove the slow trend and normalise
  const out = new Float32Array(frames);
  let max = 1e-9;
  const w = Math.round(sampleRate / HOP / 2);
  for (let f = 0; f < frames; f++) {
    let s = 0, n = 0;
    for (let j = Math.max(0, f - w); j < Math.min(frames, f + w); j++) { s += env[j]; n++; }
    out[f] = Math.max(0, env[f] - s / n);
    max = Math.max(max, out[f]);
  }
  for (let f = 0; f < frames; f++) out[f] /= max;
  return { env: out, hopSec: HOP / sampleRate };
}

/** Tempo from the autocorrelation of the onset envelope, weighted towards ~120 bpm. */
export function estimateTempo(env: Float32Array, hopSec: number, minBpm = 70, maxBpm = 180): { bpm: number; confidence: number } {
  const minLag = Math.floor(60 / maxBpm / hopSec), maxLag = Math.ceil(60 / minBpm / hopSec);
  let best = 0, bestLag = minLag, total = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = lag; i < env.length; i++) s += env[i] * env[i - lag];
    const bpm = 60 / (lag * hopSec);
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2));
    const score = s * prior;
    total += score;
    if (score > best) { best = score; bestLag = lag; }
  }
  // refine with the neighbours (parabolic peak)
  const ac = (lag: number) => { let s = 0; for (let i = lag; i < env.length; i++) s += env[i] * env[i - lag]; return s; };
  const a = ac(bestLag - 1), b = ac(bestLag), c = ac(bestLag + 1);
  const shift = a - 2 * b + c !== 0 ? (0.5 * (a - c)) / (a - 2 * b + c) : 0;
  const lag = bestLag + Math.max(-0.5, Math.min(0.5, shift));
  return { bpm: 60 / (lag * hopSec), confidence: total > 0 ? best / (total / (maxLag - minLag + 1)) / 10 : 0 };
}

/** Beat times by dynamic programming: strong onsets, spaced close to the tempo period. */
export function trackBeats(env: Float32Array, hopSec: number, bpm: number, tightness = 100): number[] {
  const period = 60 / bpm / hopSec;
  const n = env.length;
  const score = new Float32Array(n), back = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    let best = 0, arg = -1;
    const lo = Math.max(0, Math.round(i - 2 * period)), hi = Math.min(i - 1, Math.round(i - period / 2));
    for (let j = lo; j <= hi; j++) {
      const pen = -tightness * Math.pow(Math.log((i - j) / period), 2);
      const v = score[j] + pen;
      if (arg < 0 || v > best) { best = v; arg = j; }
    }
    score[i] = env[i] + (arg >= 0 ? best : 0);
    back[i] = arg;
  }
  // best end point within the last period, then follow the chain back
  let end = n - 1;
  for (let i = Math.max(0, n - Math.round(period)); i < n; i++) if (score[i] > score[end]) end = i;
  const beats: number[] = [];
  for (let i = end; i >= 0; i = back[i]) beats.push(i);
  return beats.reverse().map((i) => Math.round(i * hopSec * 1000));
}

/** Full analysis of a song (mono samples). */
export function detectBeats(samples: Float32Array, sampleRate: number): BeatResult {
  const { env, hopSec } = onsetEnvelope(samples, sampleRate);
  if (env.length < 16) return { bpm: 120, beatsMs: [], confidence: 0 };
  const { bpm, confidence } = estimateTempo(env, hopSec);
  return { bpm: Math.round(bpm * 10) / 10, beatsMs: trackBeats(env, hopSec, bpm), confidence: Math.round(confidence * 100) / 100 };
}

/** A regular beat grid (for generated music, whose beats are known exactly). */
export function beatGrid(bpm: number, durationMs: number, offsetMs = 0): number[] {
  const step = 60000 / bpm, out: number[] = [];
  for (let t = offsetMs; t <= durationMs + step; t += step) out.push(Math.round(t));
  return out;
}

/**
 * Beat drops: beats where the music's energy jumps well above what came just before (a chorus or
 * drop after a quieter build). Energy is measured per beat; a drop is ≥ 1.6× the average of the
 * previous 4 beats and above the song's median. Returns times in ms, at least 4 beats apart.
 */
export function detectDrops(samples: Float32Array, sampleRate: number, beatsMs: number[]): number[] {
  if (beatsMs.length < 10) return [];
  const energy = beatsMs.slice(0, -1).map((b, i) => {
    const a = Math.floor((b / 1000) * sampleRate), e = Math.min(samples.length, Math.floor((beatsMs[i + 1] / 1000) * sampleRate));
    let s = 0;
    for (let k = a; k < e; k += 8) s += samples[k] * samples[k];
    return s / Math.max(1, (e - a) / 8);
  });
  const median = [...energy].sort((x, y) => x - y)[Math.floor(energy.length / 2)];
  const drops: number[] = [];
  for (let i = 4; i < energy.length; i++) {
    const before = (energy[i - 1] + energy[i - 2] + energy[i - 3] + energy[i - 4]) / 4;
    if (energy[i] > before * 1.6 && energy[i] > median && (!drops.length || beatsMs[i] - drops[drops.length - 1] >= 4 * (beatsMs[1] - beatsMs[0]))) drops.push(beatsMs[i]);
  }
  return drops;
}
