import { useEffect, useRef, useState } from "react";
import type { Timeline } from "../../core/schema/timeline";
import { timelineDurationMs } from "../../core/schema/timeline";
import { Compositor } from "../../core/render/compositor";
import { BlobMediaSource, type AssetBlob } from "../../core/render/media-source";
import { formatDuration } from "../../core/util/format";

export interface PlayerAudio {
  /** start the soundtrack at `ms` (and keep it in sync), or stop it */
  play(ms: number): void;
  stop(): void;
  /** the soundtrack clock in ms while playing, for sync */
  now(): number | null;
}

/**
 * Live preview: the compositor draws the timeline at preview size in real time. If a frame takes
 * longer than real time, the next one jumps ahead, so the picture stays in sync with the music.
 */
export function Player({ timeline, assets, audio, onTime, seekTo }: {
  timeline: Timeline; assets: (id: string) => Promise<AssetBlob | null>; audio?: PlayerAudio; onTime?: (ms: number) => void;
  /** ask the player to jump to a time (a new object each request) */
  seekTo?: { ms: number };
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const comp = useRef<Compositor | null>(null);
  const media = useRef<BlobMediaSource | null>(null);
  const tlRef = useRef(timeline);
  const state = useRef({ playing: false, startPerf: 0, startMs: 0, time: 0, rendering: false, pending: -1 });
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const duration = timelineDurationMs(timeline);
  const out = timeline.output;
  const k = Math.min(1, 960 / Math.max(out.width, out.height));
  const pw = Math.round(out.width * k / 2) * 2, ph = Math.round(out.height * k / 2) * 2;

  // draw one frame; requests made while drawing collapse into the latest one
  const draw = async (ms: number) => {
    const s = state.current;
    if (s.rendering) { s.pending = ms; return; }
    s.rendering = true;
    try {
      await comp.current?.render(tlRef.current, ms, media.current!);
      setTime(ms); onTime?.(ms);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      s.rendering = false;
      if (s.pending >= 0) { const p = s.pending; s.pending = -1; draw(p); }
    }
  };

  useEffect(() => {
    const c = canvasRef.current!;
    try {
      comp.current = new Compositor(c, pw, ph);
    } catch (e) { setError((e as Error).message); return; }
    media.current = new BlobMediaSource(assets, Math.max(pw, ph));
    (c as unknown as Record<string, unknown>).__seek = async (ms: number) => { state.current.time = ms; await draw(ms); while (state.current.rendering) await new Promise((r) => setTimeout(r, 20)); };
    draw(0);
    return () => { state.current.playing = false; audio?.stop(); media.current?.dispose(); comp.current?.destroy(); comp.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pw, ph]);

  useEffect(() => { tlRef.current = timeline; if (!state.current.playing) draw(Math.min(state.current.time, timelineDurationMs(timeline))); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeline]);

  useEffect(() => {
    if (!playing) return;
    const s = state.current;
    s.playing = true;
    s.startPerf = performance.now();
    s.startMs = s.time >= duration - 50 ? 0 : s.time;
    audio?.play(s.startMs);
    let raf = 0, lastResync = 0;
    let cancelled = false; // this run only: a newer run (after a trim or pause) must not be ended by this one
    const loop = async () => {
      if (cancelled || !s.playing) return;
      const now = performance.now();
      const own = s.startMs + (now - s.startPerf);
      const a = audio?.now() ?? null;
      // follow the music clock; if the sound started late and drifted, restart it at the picture's time
      if (a !== null && Math.abs(a - own) > 250 && now - lastResync > 1000) { audio?.play(own); lastResync = now; }
      const t = a !== null && Math.abs(a - own) <= 250 ? a : own;
      if (t >= duration) { s.time = duration; await draw(duration - 1); if (!cancelled) setPlaying(false); return; }
      s.time = t;
      if (!s.rendering) await draw(t);
      if (!cancelled) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelled = true; s.playing = false; cancelAnimationFrame(raf); audio?.stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, duration]);

  const seek = (ms: number) => { state.current.time = ms; if (playing) setPlaying(false); draw(ms); };
  useEffect(() => { if (seekTo) seek(Math.max(0, Math.min(seekTo.ms, duration))); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seekTo]);

  return (
    <div className="overflow-hidden rounded-3xl border border-line bg-black" data-testid="player">
      <div className="relative flex justify-center bg-black">
        <canvas ref={canvasRef} data-testid="player-canvas" className="block h-auto max-h-[58vh] w-auto max-w-full" style={{ aspectRatio: `${pw} / ${ph}` }} />
        {error && <p className="absolute inset-x-3 top-3 rounded-xl bg-bad/90 p-2 text-xs text-white">{error}</p>}
        {!playing && (
          <button onClick={() => setPlaying(true)} aria-label="Play" data-testid="play"
            className="absolute inset-0 m-auto grid h-16 w-16 place-items-center rounded-full bg-black/45 text-3xl text-white backdrop-blur active:scale-95">▶</button>
        )}
      </div>
      <div className="flex items-center gap-3 bg-panel px-3 py-2">
        <button onClick={() => setPlaying(!playing)} className="grid h-9 w-9 place-items-center rounded-full bg-panel2 text-lg" aria-label={playing ? "Pause" : "Play"}>{playing ? "❚❚" : "▶"}</button>
        <input type="range" min={0} max={duration} step={1} value={Math.min(time, duration)} onChange={(e) => seek(+e.target.value)} className="flex-1 accent-accent" aria-label="Position" data-testid="scrubber" />
        <span className="w-20 text-right font-mono text-xs text-muted" data-testid="player-time">{formatDuration(time)} / {formatDuration(duration)}</span>
      </div>
    </div>
  );
}
