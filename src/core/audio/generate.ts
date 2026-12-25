/**
 * Built-in music: original tracks synthesised on the device with the Web Audio API, so there is
 * no licence question at all. Five styles; the tempo comes from the template and every beat
 * position is exact (beatGrid). Deterministic for a given (style, bpm, seed, duration).
 */
export type MusicStyle = "cinematic" | "energetic" | "soft" | "travel" | "corporate";
export const STYLES: Record<MusicStyle, { label: string; key: number; minor: boolean }> = {
  cinematic: { label: "Cinematic", key: 50, minor: true },   // D minor
  energetic: { label: "Energetic", key: 45, minor: true },   // A minor
  soft: { label: "Soft", key: 53, minor: false },            // F major
  travel: { label: "Travel", key: 55, minor: false },        // G major
  corporate: { label: "Corporate", key: 48, minor: false },  // C major
};

/** Which style suits a template category list. */
export function styleFor(categories: string[]): MusicStyle {
  const c = categories.join(" ");
  if (/sport|fitness|social|celebration/.test(c)) return "energetic";
  if (/family|baby|wedding|lifestyle/.test(c)) return "soft";
  if (/travel|adventure|explore/.test(c)) return "travel";
  if (/business|product|food|estate|marketing/.test(c)) return "corporate";
  return "cinematic";
}

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
const PROG_MINOR = [[0, 3, 7], [-4, 0, 3], [-7, -3, 0], [-2, 2, 5]]; // i VI III VII
const PROG_MAJOR = [[0, 4, 7], [-5, -1, 2], [-3, 0, 4], [-7, -3, 0]]; // I V vi IV

export async function generateMusic(style: MusicStyle, bpm: number, durationMs: number, seed = 1, sampleRate = 44100): Promise<AudioBuffer> {
  const sec = durationMs / 1000 + 0.5;
  const ctx = new OfflineAudioContext(2, Math.ceil(sec * sampleRate), sampleRate);
  const st = STYLES[style];
  const beat = 60 / bpm, bar = beat * 4;
  const master = ctx.createGain();
  master.gain.value = 0.8;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 4;
  master.connect(comp).connect(ctx.destination);
  let rs = seed >>> 0;
  const rnd = () => { rs = (rs * 1664525 + 1013904223) >>> 0; return rs / 4294967296; };
  const noise = ctx.createBuffer(1, sampleRate, sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = rnd() * 2 - 1;

  const env = (g: GainNode, t: number, a: number, peak: number, d: number) => {
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  };
  const kick = (t: number, level = 1) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    env(g, t, 0.003, 0.9 * level, 0.28); o.connect(g).connect(master); o.start(t); o.stop(t + 0.35);
  };
  const noiseHit = (t: number, freq: number, q: number, level: number, decay: number, type: BiquadFilterType = "bandpass") => {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
    env(g, t, 0.002, level, decay); s.connect(f).connect(g).connect(master); s.start(t, rnd() * 0.5); s.stop(t + decay + 0.05);
  };
  const tone = (t: number, note: number, len: number, type: OscillatorType, level: number, attack: number, cutoff: number, pan = 0) => {
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner();
    o.type = type; o.frequency.value = midi(note); f.type = "lowpass"; f.frequency.value = cutoff; p.pan.value = pan;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(level, t + attack);
    g.gain.setValueAtTime(level, t + Math.max(attack, len - 0.08)); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.25);
    o.connect(f).connect(g).connect(p).connect(master); o.start(t); o.stop(t + len + 0.3);
  };

  const prog = st.minor ? PROG_MINOR : PROG_MAJOR;
  const bars = Math.ceil(sec / bar);
  for (let b = 0; b < bars; b++) {
    const t0 = b * bar, chord = prog[b % prog.length].map((x) => x + st.key);
    const intro = b < 1, ending = b >= bars - 1;
    // harmony
    if (style === "cinematic" || style === "soft") chord.forEach((n, i) => tone(t0, n, bar, "sawtooth", style === "soft" ? 0.035 : 0.05, bar * 0.35, style === "soft" ? 900 : 1400, i - 1));
    else chord.forEach((n, i) => [0, 2].forEach((h) => tone(t0 + h * beat, n + 12, beat * 1.6, "triangle", 0.05, 0.01, 2600, (i - 1) * 0.6)));
    // bass
    for (let q = 0; q < 4; q++) {
      const t = t0 + q * beat;
      if (style === "energetic") [0, 0.5].forEach((h) => tone(t + h * beat, chord[0] - 24, beat * 0.4, "sawtooth", 0.11, 0.005, 700));
      else if (style !== "soft" || q % 2 === 0) tone(t, chord[0] - 12 - (style === "cinematic" ? 12 : 0), beat * (style === "cinematic" ? 2 : 0.9), style === "cinematic" ? "sine" : "triangle", 0.14, 0.01, 500);
    }
    // melody / arpeggio
    if (style !== "cinematic" || b % 2 === 1) {
      const steps = style === "soft" ? 4 : 8;
      for (let i = 0; i < steps; i++) {
        if (rnd() < (style === "corporate" ? 0.25 : 0.15)) continue;
        const n = chord[Math.floor(rnd() * 3)] + 12 + (rnd() < 0.3 ? 12 : 0);
        tone(t0 + (i * bar) / steps, n, (bar / steps) * 0.8, style === "soft" ? "sine" : "square", style === "soft" ? 0.05 : 0.025, 0.004, style === "soft" ? 2000 : 3200, rnd() - 0.5);
      }
    }
    // drums
    if (intro && style !== "energetic") continue;
    for (let q = 0; q < 4; q++) {
      const t = t0 + q * beat;
      if (style === "energetic" || style === "corporate" || style === "travel") kick(t, style === "corporate" ? 0.7 : 1);
      else if (style === "cinematic" && q % 2 === 0) { kick(t, 0.9); noiseHit(t, 120, 1, 0.5, 0.5, "lowpass"); }
      else if (style === "soft" && q === 0) kick(t, 0.45);
      if ((q === 1 || q === 3) && style !== "soft" && style !== "cinematic") noiseHit(t, 1800, 0.8, 0.45, 0.18);
      if (style !== "cinematic" && style !== "soft") [0, 0.5].forEach((h) => noiseHit(t + h * beat, 9000, 0.7, h ? 0.08 : 0.12, 0.05, "highpass"));
      if (style === "cinematic" && q === 3 && b % 2 === 1) noiseHit(t, 300, 2, 0.4, 0.35);
    }
    // a new section every 4 bars: crash cymbal and a heavy kick on its downbeat (the music's "drops")
    if (b > 0 && b % 4 === 0 && !ending) { noiseHit(t0, 5000, 1.1, 0.55, 1.6, "highpass"); kick(t0, 1.35); }
    if (ending) noiseHit(t0 + bar - 0.01, 6000, 0.5, 0.3, 1.2, "highpass");
  }
  master.gain.setValueAtTime(0.8, Math.max(0, sec - 2));
  master.gain.linearRampToValueAtTime(0.0001, sec);
  return ctx.startRendering();
}

/**
 * The big moments of the built-in music (ms): where the drums come in after the one-bar intro
 * (all styles but energetic, which starts with drums) and every 4-bar section start, which gets a
 * crash and a heavy kick. Kept next to the generator so the two can't drift apart.
 */
export function generatedDrops(style: MusicStyle, bpm: number, durationMs: number): number[] {
  const beat = 60000 / bpm, bars = Math.ceil(durationMs / (beat * 4));
  const out: number[] = style === "energetic" ? [] : [Math.round(4 * beat)];
  for (let b = 4; b < bars - 1; b += 4) out.push(Math.round(b * 4 * beat));
  return out.filter((d) => d < durationMs);
}
