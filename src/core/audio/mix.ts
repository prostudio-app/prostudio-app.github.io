/**
 * Soundtrack mixing: the music (generated or uploaded) cut to the timeline's length with fades, or,
 * when there is no music, the clips' own sound at normal-speed moments. Used by the live preview
 * and the exporter, so both play exactly the same audio.
 */
import type { Timeline } from "../schema/timeline";
import { timelineDurationMs } from "../schema/timeline";

export interface SoundSources {
  /** the decoded music for the timeline's music asset; `durationMs` = how much the edit needs */
  music(assetId: string, durationMs: number): Promise<AudioBuffer | null>;
  /** the decoded sound of a video asset, or null if it has none */
  clipSound(assetId: string): Promise<AudioBuffer | null>;
}

export async function mixSoundtrack(tl: Timeline, src: SoundSources, sampleRate = 48000): Promise<AudioBuffer | null> {
  const durS = timelineDurationMs(tl) / 1000;
  if (durS <= 0) return null;
  const ctx = new OfflineAudioContext(2, Math.ceil(durS * sampleRate), sampleRate);
  let used = false;
  if (tl.music) {
    const buf = await src.music(tl.music.assetId, timelineDurationMs(tl) + 500);
    if (buf) {
      const s = ctx.createBufferSource(), g = ctx.createGain();
      s.buffer = buf;
      const level = Math.pow(10, tl.music.gainDb / 20);
      g.gain.setValueAtTime(0, 0);
      g.gain.linearRampToValueAtTime(level, 0.25);
      g.gain.setValueAtTime(level, Math.max(0.3, durS - 1.6));
      g.gain.linearRampToValueAtTime(0, durS);
      s.connect(g).connect(ctx.destination);
      s.start(0, tl.music.inMs / 1000, durS + 0.1);
      used = true;
    }
  } else {
    const main = tl.tracks.find((t) => t.kind === "video");
    for (const c of main?.clips ?? []) {
      if (!c.assetId || tl.assets[c.assetId]?.kind !== "video" || !tl.assets[c.assetId].hasAudio) continue;
      if (typeof c.source.speed !== "number" || Math.abs(c.source.speed - 1) > 0.01) continue; // slow-motion parts stay silent
      const buf = await src.clipSound(c.assetId);
      if (!buf) continue;
      const s = ctx.createBufferSource(), g = ctx.createGain();
      s.buffer = buf;
      const t = c.startMs / 1000, d = c.durationMs / 1000;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.9, t + 0.06);
      g.gain.setValueAtTime(0.9, Math.max(t + 0.07, t + d - 0.08));
      g.gain.linearRampToValueAtTime(0, t + d);
      s.connect(g).connect(ctx.destination);
      s.start(t, c.source.inMs / 1000, d);
      used = true;
    }
  }
  return used ? ctx.startRendering() : null;
}

/** Plays a mixed soundtrack in sync with the live preview. */
export class SoundtrackPlayer {
  private ctx: AudioContext | null = null;
  private node: AudioBufferSourceNode | null = null;
  private startedAt = 0;
  private startMs = 0;
  buffer: AudioBuffer | null = null;

  play(ms: number) {
    this.stop();
    if (!this.buffer) return;
    this.ctx ??= new AudioContext();
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => undefined);
    const n = this.ctx.createBufferSource();
    n.buffer = this.buffer;
    n.connect(this.ctx.destination);
    n.start(0, ms / 1000);
    this.node = n;
    this.startedAt = this.ctx.currentTime;
    this.startMs = ms;
  }
  stop() { try { this.node?.stop(); } catch { /* already stopped */ } this.node = null; }
  /**
   * Clock of the playing soundtrack (ms), so the picture follows the music. Null while the audio
   * isn't actually running (blocked or not started yet): the player then uses its own clock, so
   * the picture never freezes waiting for sound.
   */
  now(): number | null { return this.node && this.ctx && this.ctx.state === "running" ? this.startMs + (this.ctx.currentTime - this.startedAt) * 1000 : null; }
  /** Release the audio device (call when the screen closes). */
  close() { this.stop(); this.ctx?.close().catch(() => undefined); this.ctx = null; }
}
