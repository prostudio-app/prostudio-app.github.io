import { useEffect, useState } from "react";
import { store } from "../store";
import { assetBlobFor, generateEdit } from "../edit";
import { templateById } from "../../core/templates/library";
import { exportTimeline } from "../../core/export/exportTimeline";
import { mixSoundtrack } from "../../core/audio/mix";
import { detectDrops } from "../../core/audio/beats";
import { soundSources } from "../edit";
import { Compositor } from "../../core/render/compositor";
import { BlobMediaSource } from "../../core/render/media-source";
import { createEmptyTimeline, timelineDurationMs, type Timeline } from "../../core/schema/timeline";
import { TopBar } from "../components/ui";
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from "mediabunny";
import { href } from "../router";

/**
 * Template quality check (v2 brief §13): builds a template's edit from a project's media, EXPORTS
 * the MP4, then checks the exported video, not the timeline alone:
 *  1 multiple transitions  2 visibly different  3 effects applied  4 text animations visible
 *  5 the chosen duration   6 cuts on the beat   7 music sync (drops get impact cuts)
 *  8 preview = export      9 a contact sheet + the MP4 for a person to judge "impressive / professional"
 * Driven by tests/e2e/p10_quality.json through window.__qa.
 */
let worstPair = "";
let stripInfo = "";
let frameProbe = "";
interface QaResult { template: string; checks: { n: number; ok: boolean; what: string }[]; seconds: number; exportSec: number; timing: string; sheet: string; mp4: Blob }

const IMPACT = new Set(["velocity", "flash", "cinematicZoom", "zoomPunch", "glitch", "filmBurn", "splitReveal", "spin", "whipPan"]);

function blocks(src: CanvasImageSource, w: number, h: number): Float64Array {
  const t = document.createElement("canvas"); t.width = 90; t.height = 160;
  const g = t.getContext("2d", { willReadFrequently: true })!; g.drawImage(src, 0, 0, w, h, 0, 0, 90, 160);
  const d = g.getImageData(0, 0, 90, 160).data, out = new Float64Array(9 * 16 * 3), n = new Float64Array(144);
  for (let y = 0; y < 160; y++) for (let x = 0; x < 90; x++) { const b = Math.floor(y / 10) * 9 + Math.floor(x / 10), i = (y * 90 + x) * 4; out[b * 3] += d[i]; out[b * 3 + 1] += d[i + 1]; out[b * 3 + 2] += d[i + 2]; n[b]++; }
  for (let b = 0; b < 144; b++) for (let k = 0; k < 3; k++) out[b * 3 + k] /= n[b];
  return out;
}
const diff = (a: Float64Array, b: Float64Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
/** finer comparison for small details (text): per-pixel at 180×320 */
function fine(src: CanvasImageSource, w: number, h: number): Uint8ClampedArray {
  const t = document.createElement("canvas"); t.width = 180; t.height = 320;
  const g = t.getContext("2d", { willReadFrequently: true })!; g.drawImage(src, 0, 0, w, h, 0, 0, 180, 320);
  return g.getImageData(0, 0, 180, 320).data;
}
const fineDiff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { let s = 0; for (let i = 0; i < a.length; i += 4) s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); return s / (a.length / 4) / 3; };

async function check(projectId: string, templateId: string, seconds: number): Promise<QaResult> {
  const t = templateById(templateId);
  if (!t) throw new Error("unknown template " + templateId);
  const project = await store.getProject(projectId);
  if (!project) throw new Error("no project");
  const media = await store.listMedia(projectId);
  const assets = assetBlobFor(media);
  const { project: p } = await generateEdit(project, media, { templateId, seed: 1, pins: {}, includeAll: false, title: "Summer Story", outro: "See you soon", durationMs: seconds * 1000 });
  const tl: Timeline = p.timeline;
  const fps = 24, frame = 1000 / fps;
  const audio = await mixSoundtrack(tl, soundSources).catch(() => null);
  const r = await exportTimeline(tl, assets, { quality: "720p", fps, codec: "avc", audio: audio ?? undefined }, t.name);
  const url = URL.createObjectURL(r.file);
  const v = document.createElement("video");
  v.muted = true; v.src = url; v.preload = "auto";
  await new Promise((ok, bad) => { v.onloadedmetadata = ok; v.onerror = () => bad(new Error("exported MP4 doesn't play")); });
  // exported frames are read by their exact timestamps with Mediabunny (the <video> element's
  // seeking can land one frame late, which hides nothing in steady shots but breaks transitions)
  const input = new Input({ source: new BlobSource(r.file), formats: ALL_FORMATS });
  const vtrack = await input.getPrimaryVideoTrack();
  if (!vtrack) throw new Error("exported MP4 has no video track");
  const sink = new CanvasSink(vtrack, { poolSize: 2 });
  const grabbed = document.createElement("canvas"); grabbed.width = r.width; grabbed.height = r.height;
  const grab = async (ms: number) => {
    const n = Math.round(ms / frame);
    const wc = await sink.getCanvas(Math.min(v.duration - 0.001, (n * frame + frame / 2) / 1000));
    if (!wc) throw new Error(`no exported frame at ${ms} ms`);
    grabbed.getContext("2d")!.drawImage(wc.canvas, 0, 0, r.width, r.height);
    return grabbed;
  };
  const W = r.width, H = r.height;
  const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
  const comp = new Compositor(canvas, W, H);
  const src = new BlobMediaSource(assets, Math.max(W, H), { width: W, height: H });
  const preview = async (timeline: Timeline, ms: number) => { await comp.render(timeline, Math.round(ms / frame) * frame, src, true); return canvas; };
  const checks: QaResult["checks"] = [];
  const add = (n: number, ok: boolean, what: string) => checks.push({ n, ok, what });
  const main = tl.tracks[0].clips;
  const dur = timelineDurationMs(tl);

  try {
    // 1 + 2: several transitions, of different kinds, never the same twice in a row, mixing calm and impact
    const types = tl.transitions.map((x) => x.type);
    const kinds = new Set(types.filter((x) => x !== "cut"));
    const repeats = types.filter((x, i) => i > 0 && x === types[i - 1]).length;
    const pal = t.transitionPalette!;
    const usedCalm = types.some((x) => pal.calm.includes(x)), usedImpact = types.some((x) => pal.impact.includes(x) || IMPACT.has(x));
    add(1, tl.transitions.length >= 4 && kinds.size >= 3, `${tl.transitions.length} transitions, ${kinds.size} kinds: ${[...kinds].join(", ")}`);
    // visible in the EXPORT: the middle frame of each transition is neither the outgoing nor the incoming picture
    let visible = 0, measured = 0;
    for (const x of tl.transitions) {
      if (x.type === "cut" || x.durationMs < 3 * frame) continue;
      const to = main.find((c) => c.id === x.toClipId)!;
      const s = to.startMs, e = s + x.durationMs, m = (s + e) / 2;
      const before = blocks(await grab(s - frame), W, H), mid = blocks(await grab(m), W, H), after = blocks(await grab(e + frame), W, H);
      measured++;
      if (Math.min(diff(mid, before), diff(mid, after)) > 2) visible++;
    }
    add(2, repeats === 0 && usedCalm && usedImpact && visible >= Math.ceil(measured * 0.75), `no back-to-back repeats (${repeats}), calm ${usedCalm ? "✓" : "✗"} + impact ${usedImpact ? "✓" : "✗"}, ${visible}/${measured} transitions visibly blend in the export`);

    // 3: effects applied: each effected scene looks different from the same frame without its effects
    const effClips = main.filter((c) => c.effects.some((e) => !["grade", "letterbox", "filmGrain", "vignette", "freeze"].includes(e.type))).slice(0, 4);
    let fxShown = 0;
    for (const c of effClips) {
      const ms = c.startMs + c.durationMs * 0.5;
      const withFx = blocks(await grab(ms), W, H);
      const plain = structuredClone(tl);
      const pc = plain.tracks[0].clips.find((x) => x.id === c.id)!;
      pc.effects = pc.effects.filter((e) => e.type === "grade");
      plain.tracks = plain.tracks.filter((tr) => tr.kind !== "text" && tr.kind !== "overlay" || tr === plain.tracks[0]);
      const noFx = blocks(await preview(plain, ms), W, H);
      if (diff(withFx, noFx) > 1.5) fxShown++;
    }
    const fxTypes = [...new Set(tl.tracks.flatMap((tr) => tr.clips).flatMap((c) => c.effects.map((e) => e.type)).filter((x) => x !== "grade"))];
    const gens = tl.tracks.filter((tr) => tr.kind === "overlay").flatMap((tr) => tr.clips).filter((c) => c.generator).map((c) => c.generator!.type);
    add(3, effClips.length > 0 && fxShown >= Math.ceil(effClips.length * 0.75), `${fxShown}/${effClips.length} effect scenes visibly changed in the export · effects: ${fxTypes.join(", ")}${gens.length ? ` · overlays: ${[...new Set(gens)].join(", ")}` : ""}`);

    // 4: text visible in the export (each text item vs the same frame with no text), and animating
    const texts = tl.tracks.find((tr) => tr.kind === "text")?.clips ?? [];
    const noText = { ...tl, tracks: tl.tracks.filter((tr) => tr.kind !== "text") };
    let textShown = 0, animating = 0;
    for (const c of texts) {
      const ms = c.startMs + c.durationMs * 0.6;
      const ex = fine(await grab(ms), W, H);
      const pl = fine(await preview(noText, ms), W, H);
      if (fineDiff(ex, pl) > 0.6) textShown++;
      const early = fine(await grab(c.startMs + 2 * frame), W, H);
      if (fineDiff(early, ex) > 0.6) animating++;
    }
    add(4, texts.length >= 2 && textShown === texts.length && animating >= Math.ceil(texts.length / 2), `${textShown}/${texts.length} text items visible in the export, ${animating} visibly animating in: ${texts.map((c) => `“${c.text!.content}” (${c.text!.animation})`).join(", ")}`);

    // 5: the chosen length, in the edit and in the file
    add(5, Math.abs(dur - seconds * 1000) <= frame && Math.abs(v.duration * 1000 - seconds * 1000) <= 2 * frame + 50, `chosen ${seconds}s · edit ${(dur / 1000).toFixed(3)}s · MP4 ${v.duration.toFixed(3)}s`);

    // 6: every cut lands on a beat (the cut point is the middle of its transition)
    const beats = tl.music?.beatsMs ?? [];
    const cuts = main.slice(1).map((c) => { const x = tl.transitions.find((y) => y.toClipId === c.id); return c.startMs + (x ? x.durationMs / 2 : 0); });
    const off = cuts.map((ms) => Math.min(...beats.map((b) => Math.abs(b - ms))));
    const beatMs = beats.length > 1 ? beats[1] - beats[0] : 500;
    // cuts on whole or half beats (the engine allows half-beat cuts in fast scenes)
    const onGrid = cuts.filter((ms, i) => off[i] <= frame + 1 || Math.abs(((ms - (beats[0] ?? 0)) % (beatMs / 2) + beatMs / 2) % (beatMs / 2)) <= frame + 1 || Math.abs(((ms - (beats[0] ?? 0)) % (beatMs / 2)) - beatMs / 2) <= frame + 1).length;
    add(6, beats.length > 0 && onGrid === cuts.length, `${onGrid}/${cuts.length} cuts on the beat grid (${Math.round(60000 / beatMs)} bpm), worst whole-beat offset ${Math.round(Math.max(0, ...off))} ms`);

    // 7: music sync: cuts at the music's drops get an impact transition
    const drops = tl.music?.dropsMs ?? [];
    // the cut NEAREST each drop, if it is within a beat (the same rule the engine uses)
    const atDrops = drops.map((d) => { let best = -1, bd = Infinity; cuts.forEach((ms, i) => { const x = Math.abs(ms - d); if (x < bd) { bd = x; best = i; } }); return bd <= beatMs / 2 + 1 ? best : -1; }).filter((i) => i >= 0);
    const impactAtDrops = atDrops.filter((i) => IMPACT.has(tl.transitions.find((x) => x.toClipId === main[i + 1].id)?.type ?? "")).length;
    // and the drops are real: detected from the soundtrack's own energy, not just assumed
    let heard = "no soundtrack to analyse";
    let heardOk = false;
    if (audio) {
      const found = detectDrops(audio.getChannelData(0), audio.sampleRate, beats);
      const confirmed = drops.filter((d) => d < dur && found.some((f) => Math.abs(f - d) <= beatMs)).length;
      const inEdit = drops.filter((d) => d < dur).length;
      heardOk = confirmed >= Math.ceil(inEdit / 2);
      heard = `${confirmed}/${inEdit} confirmed in the sound (detected at ${found.map((f) => (f / 1000).toFixed(1) + "s").join(", ") || "none"})`;
    }
    add(7, drops.length > 0 && heardOk && impactAtDrops === atDrops.length, `${drops.filter((d) => d < dur).length} drops in this length, ${heard}; ${atDrops.length} with a cut nearby, ${impactAtDrops} of those get an impact transition`);

    // 8: preview = export at 8 points (block averages)
    const diffs: number[] = [];
    const pair = document.createElement("canvas"); pair.width = 360; pair.height = Math.round(180 * H / W) + 20;
    let worst = -1;
    for (let i = 1; i <= 8; i++) {
      const ms = (dur * i) / 9;
      const pc = await preview(tl, ms);
      const a = blocks(pc, W, H);
      const pg = pair.getContext("2d")!;
      const keep = document.createElement("canvas"); keep.width = 180; keep.height = pair.height - 20; keep.getContext("2d")!.drawImage(pc, 0, 0, 180, keep.height);
      const vf = await grab(ms);
      const b = blocks(vf, W, H);
      const d = diff(a, b);
      diffs.push(d);
      if (d > worst) {
        // evidence for the largest difference: preview (left) and export (right) at the same moment
        worst = d;
        pg.fillStyle = "#000"; pg.fillRect(0, 0, 360, pair.height);
        pg.drawImage(keep, 0, 0); pg.drawImage(vf, 0, 0, W, H, 180, 0, 180, keep.height);
        pg.fillStyle = "#f0c04a"; pg.font = "600 12px sans-serif"; pg.fillText(`preview | export @ ${(ms / 1000).toFixed(3)}s · diff ${d.toFixed(1)}`, 4, pair.height - 6);
      }
    }
    worstPair = pair.toDataURL("image/jpeg", 0.9);
    // which preview frame does the export frame at the worst point really match? (frame offset diagnosis)
    const wi = diffs.indexOf(Math.max(...diffs)), wms = Math.round(((dur * (wi + 1)) / 9) / frame) * frame;
    const ex = blocks(await grab(wms), W, H);
    const offs: string[] = [];
    for (const k of [-2, -1, 0, 1, 2]) offs.push(`${k > 0 ? "+" : ""}${k}f ${diff(blocks(await preview(tl, wms + k * frame), W, H), ex).toFixed(1)}`);
    frameProbe = offs.join(", ");
    add(8, Math.max(...diffs) < 12, `export matches preview at 8 points: ${diffs.map((d) => d.toFixed(1)).join(", ")} / 255 · worst point vs preview frames: ${frameProbe}`);

    // 10: no breaks: every exported frame in order; a sudden jump that is neither at a cut nor inside a
    // transition counts as a break (beat pops, too-fast moves, effects popping in)
    {
      const frameMs = 1000 / fps;
      const inTr = (ms: number) => tl.transitions.some((x) => { const to = main.find((c) => c.id === x.toClipId); return to && ms >= to.startMs - frameMs && ms <= to.startMs + x.durationMs + frameMs; });
      const atCut = (ms: number) => main.some((c) => Math.abs(c.startMs - ms) <= frameMs * 1.01);
      const seq = new CanvasSink(vtrack, { width: 90, height: 160, fit: "fill", poolSize: 2 });
      let prevB: Float64Array | null = null;
      const steadyD: { ms: number; d: number }[] = [];
      for await (const wc of seq.canvases()) {
        const ms = wc.timestamp * 1000;
        const b = blocks(wc.canvas as unknown as CanvasImageSource, 90, 160);
        if (prevB && !inTr(ms) && !atCut(ms)) steadyD.push({ ms, d: diff(prevB, b) });
        prevB = b;
      }
      const sorted = steadyD.map((x) => x.d).sort((a2, b2) => a2 - b2);
      const med = sorted[Math.floor(sorted.length / 2)] ?? 0;
      const limit = Math.max(6, med * 5);
      const breaks = steadyD.filter((x) => x.d > limit);
      const rate = tl.transitions.length / (dur / 1000);
      add(10, breaks.length <= 1 && rate <= 0.8, `${breaks.length} breaks (frame jumps over ${limit.toFixed(1)} outside cuts and transitions)${breaks.length ? ": " + breaks.slice(0, 6).map((x) => (x.ms / 1000).toFixed(2) + "s=" + x.d.toFixed(1)).join(", ") : ""}; ${rate.toFixed(2)} transitions per second (most cuts are clean cuts)`);
    }

    // 9: contact sheet (12 frames from the export) for a person to judge
    const sheet = document.createElement("canvas"), cw = 180, ch = Math.round(180 * H / W);
    sheet.width = cw * 6; sheet.height = ch * 2 + 28;
    const g = sheet.getContext("2d")!;
    g.fillStyle = "#070c20"; g.fillRect(0, 0, sheet.width, sheet.height);
    for (let i = 0; i < 12; i++) {
      const ms = (dur * (i + 0.5)) / 12;
      g.drawImage(await grab(ms), (i % 6) * cw, Math.floor(i / 6) * ch, cw, ch);
      g.fillStyle = "#f0c04a"; g.font = "600 12px Manrope, sans-serif"; g.fillText(`${(ms / 1000).toFixed(1)}s`, (i % 6) * cw + 4, Math.floor(i / 6) * ch + 14);
    }
    g.fillStyle = "#eef0ff"; g.font = "700 16px Manrope, sans-serif"; g.fillText(`${t.name} · exported ${W}×${H} · ${v.duration.toFixed(2)}s`, 8, ch * 2 + 20);
    add(9, true, "contact sheet and MP4 saved for review (impressive / professional is judged by a person)");
    const tm = r.timing; const timing = tm ? `read ${tm.readSec.toFixed(0)}s, draw ${tm.drawSec.toFixed(0)}s, capture ${tm.captureSec.toFixed(0)}s, encode ${tm.encodeSec.toFixed(0)}s` : "";
    return { template: t.name, checks, seconds, exportSec: r.elapsed, timing, sheet: sheet.toDataURL("image/jpeg", 0.85), mp4: r.file };
  } finally {
    src.dispose(); comp.destroy(); URL.revokeObjectURL(url);
  }
}

declare global { interface Window { __qa?: { run: (templateId: string, seconds?: number) => Promise<string>; sheet: () => string; worst: () => string; mp4: () => Promise<string>; makeClip: (n: number, seconds?: number) => Promise<string>; perf: (templateId: string, seconds?: number) => Promise<string>; clarity: (templateId: string, seconds?: number) => Promise<string>; smooth: (templateId: string, seconds?: number, era?: string) => Promise<string>; strip: (templateId: string, fromMs: number, count?: number, seconds?: number) => Promise<string>; stripInfo: () => string } } }

export function QA({ id }: { id: string }) {
  const [log, setLog] = useState<string[]>([]);
  useEffect(() => {
    let last: QaResult | null = null;
    window.__qa = {
      async run(templateId, seconds = 15) {
        const res = await check(id, templateId, seconds);
        last = res;
        const line = `${res.checks.every((c) => c.ok) ? "PASS" : "FAIL"} ${res.template} (export ${res.exportSec.toFixed(0)}s${res.timing ? ": " + res.timing : ""}) | ` + res.checks.map((c) => `${c.ok ? "✓" : "✗"}${c.n} ${c.what}`).join(" | ");
        setLog((l) => [...l, line]);
        return line;
      },
      // drawing cost per part of the edit: the same 48 frames at 720p with one part removed at a time
      async perf(templateId: string, seconds = 15) {
        const project = await store.getProject(id);
        const media = await store.listMedia(id);
        const { project: p } = await generateEdit(project!, media, { templateId, seed: 1, pins: {}, includeAll: false, title: "Summer Story", outro: "See you soon", durationMs: seconds * 1000 });
        const tl = p.timeline, W = 720, H = 1280;
        const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
        const comp = new Compositor(canvas, W, H);
        const src = new BlobMediaSource(assetBlobFor(media), 1280, { width: W, height: H });
        const dur = timelineDurationMs(tl);
        const variant = (f: (t: Timeline) => void) => { const t = structuredClone(tl); f(t); return t; };
        const variants: [string, Timeline][] = [
          ["full", tl],
          ["no clip effects (grade kept)", variant((t) => t.tracks[0].clips.forEach((c) => { c.effects = c.effects.filter((e) => e.type === "grade"); }))],
          ["no transitions", variant((t) => { t.transitions = []; })],
          ["no text", variant((t) => { t.tracks = t.tracks.filter((x) => x.kind !== "text"); })],
          ["no overlays", variant((t) => { t.tracks = t.tracks.filter((x) => x.kind !== "overlay"); })],
          ["bare (grade only)", variant((t) => { t.transitions = []; t.tracks = [t.tracks[0]]; t.tracks[0].clips.forEach((c) => { c.effects = c.effects.filter((e) => e.type === "grade"); }); })],
          // v3 parts, one at a time
          ["no mood filter", variant((t) => t.tracks[0].clips.forEach((c) => { c.effects = c.effects.filter((e) => e.type !== "enhance"); }))],
          ["no handheld / beat pulse", variant((t) => t.tracks[0].clips.forEach((c) => { c.effects = c.effects.filter((e) => e.type !== "handheld" && e.type !== "beatPulse"); }))],
          ["no era look", variant((t) => t.tracks[0].clips.forEach((c) => { c.effects = c.effects.filter((e) => !["film", "vhs", "holo"].includes(e.type)); }))],
          ["no sharpening", tl],
          ["old decode size", tl],
        ];
        const out: string[] = [];
        try {
          const oldSrc = new BlobMediaSource(assetBlobFor(media), 1280);
          try {
            for (const [name, t] of variants) {
              comp.sharpen = name === "no sharpening" ? 0 : 0.35;
              const s = name === "old decode size" ? oldSrc : src;
              await comp.render(t, 0, s, true); comp.finish(); // warm up (decode, fonts, shaders)
              let ms = 0;
              // whole frame time (CPU drawing work + GPU), as a phone would spend it
              for (let i = 0; i < 48; i++) { const at = Math.round((dur * (i + 0.5)) / 48); const a = performance.now(); await comp.render(t, at, s, true); comp.finish(); ms += performance.now() - a; }
              out.push(`${name}: ${(ms / 48).toFixed(0)} ms/frame`);
            }
          } finally { oldSrc.dispose(); }
        } finally { src.dispose(); comp.destroy(); }
        return out.join(" | ");
      },
      // smoothness: every frame of the edit in order (24 fps, 360x640); a "break" is a sudden jump
      // between two frames that is neither at a cut nor inside a transition, with what was going on
      async smooth(templateId: string, seconds = 15, era?: string) {
        const project = await store.getProject(id);
        const media = await store.listMedia(id);
        const { project: p } = await generateEdit(project!, media, { templateId, seed: 1, pins: {}, includeAll: false, title: "Summer Story", outro: "See you soon", durationMs: seconds * 1000, ...(era ? { era: era as never } : {}) });
        const tl = p.timeline, W = 360, H = 640, fps = 24, frame = 1000 / fps;
        const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
        const comp = new Compositor(canvas, W, H);
        const src = new BlobMediaSource(assetBlobFor(media), 640, { width: W, height: H });
        const dur = timelineDurationMs(tl), n = Math.round((dur / 1000) * fps);
        const main = tl.tracks[0].clips;
        const inTransition = (ms: number) => tl.transitions.some((x) => { const to = main.find((c) => c.id === x.toClipId); return to && ms >= to.startMs - frame && ms <= to.startMs + x.durationMs + frame; });
        const atCut = (ms: number) => main.some((c) => Math.abs(c.startMs - ms) <= frame * 1.01);
        const diffs: { ms: number; d: number; steady: boolean }[] = [];
        let prev: Float64Array | null = null;
        try {
          for (let i = 0; i < n; i++) {
            const ms = i * frame;
            await comp.render(tl, ms, src, true);
            const b = blocks(canvas, W, H);
            if (prev) diffs.push({ ms, d: diff(prev, b), steady: !inTransition(ms) && !atCut(ms) });
            prev = b;
          }
        } finally { src.dispose(); comp.destroy(); }
        const steady = diffs.filter((x) => x.steady).map((x) => x.d).sort((a, b) => a - b);
        const med = steady[Math.floor(steady.length / 2)] ?? 0;
        const limit = Math.max(6, med * 5);
        const beats = tl.music?.beatsMs ?? [];
        const texts = tl.tracks.filter((t) => t.kind === "text").flatMap((t) => t.clips);
        const why = (ms: number) => {
          const w: string[] = [];
          if (beats.some((b) => ms - b >= 0 && ms - b < frame * 1.5)) w.push("beat");
          if (texts.some((t) => Math.abs(t.startMs - ms) < frame * 2 || Math.abs(t.startMs + t.durationMs - ms) < frame * 2)) w.push("text in/out");
          const c = main.find((x) => ms >= x.startMs && ms < x.startMs + x.durationMs);
          if (c) w.push(c.effects.filter((e) => !["grade", "enhance"].includes(e.type)).map((e) => e.type).join("+") || "no fx");
          return w.join(", ");
        };
        const breaks = diffs.filter((x) => x.steady && x.d > limit);
        const trans = diffs.filter((x) => !x.steady).map((x) => x.d);
        return `smooth ${templateId}${era ? " (" + era + ")" : ""}: ${n} frames, steady median ${med.toFixed(1)}, ${breaks.length} breaks over ${limit.toFixed(1)}` +
          (breaks.length ? ": " + breaks.slice(0, 12).map((x) => `${(x.ms / 1000).toFixed(2)}s=${x.d.toFixed(1)} [${why(x.ms)}]`).join("; ") : "") +
          ` | transition frames max ${Math.max(0, ...trans).toFixed(1)}, ${tl.transitions.length} transitions in ${(dur / 1000).toFixed(0)}s (${(tl.transitions.length / (dur / 1000)).toFixed(2)}/s)`;
      },
      // a strip of consecutive frames (for looking at a break): 360x640 each, JPEG base64
      async strip(templateId: string, fromMs: number, count = 8, seconds = 15) {
        const project = await store.getProject(id);
        const media = await store.listMedia(id);
        const { project: p } = await generateEdit(project!, media, { templateId, seed: 1, pins: {}, includeAll: false, title: "Summer Story", outro: "See you soon", durationMs: seconds * 1000 });
        const W = 360, H = 640, frame = 1000 / 24;
        const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
        const comp = new Compositor(canvas, W, H);
        const src = new BlobMediaSource(assetBlobFor(media), 640, { width: W, height: H });
        const sheet = document.createElement("canvas"); sheet.width = 180 * count; sheet.height = 340;
        const g = sheet.getContext("2d")!;
        try {
          for (let i = 0; i < count; i++) {
            const ms = Math.round(fromMs / frame + i) * frame;
            await comp.render(p.timeline, ms, src, true);
            g.drawImage(canvas, i * 180, 0, 180, 320);
            g.fillStyle = "#fff"; g.font = "12px sans-serif"; g.fillText(`${(ms / 1000).toFixed(3)}s`, i * 180 + 4, 335);
          }
        } finally { src.dispose(); comp.destroy(); }
        const clip = p.timeline.tracks[0].clips.find((c) => fromMs >= c.startMs && fromMs < c.startMs + c.durationMs);
        stripInfo = clip ? `${clip.id} ${clip.startMs}-${clip.startMs + clip.durationMs}ms ${p.timeline.assets[clip.assetId!]?.kind} keyframes=${JSON.stringify(clip.keyframes)} speed=${JSON.stringify(clip.source.speed)} fx=${clip.effects.map((e) => e.type).join(",")}` : "";
        return sheet.toDataURL("image/jpeg", 0.85).split(",")[1];
      },
      stripInfo: () => stripInfo,
      // clarity A/B: the same 12 frames at 1080p drawn the old way (long-edge decode, no sharpening)
      // and the new way (decode to fill the frame with zoom headroom + sharpening); score = mean
      // squared Laplacian of luma (fine-detail energy, higher = sharper)
      async clarity(templateId: string, seconds = 15) {
        const project = await store.getProject(id);
        const media = await store.listMedia(id);
        const { project: p } = await generateEdit(project!, media, { templateId, seed: 1, pins: {}, includeAll: false, title: "", outro: "", durationMs: seconds * 1000 });
        const tl = { ...p.timeline, tracks: p.timeline.tracks.filter((t) => t.kind !== "text") }, W = 1080, H = 1920;
        const dur = timelineDurationMs(tl);
        const score = (c: HTMLCanvasElement) => {
          const t = document.createElement("canvas"); t.width = W; t.height = H;
          const g = t.getContext("2d", { willReadFrequently: true })!; g.drawImage(c, 0, 0);
          const d = g.getImageData(0, 0, W, H).data; let s = 0, n = 0;
          for (let y = 2; y < H - 2; y += 2) for (let x = 2; x < W - 2; x += 2) {
            const L = (i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            const i = (y * W + x) * 4;
            const lap = 4 * L(i) - L(i - 4) - L(i + 4) - L(i - W * 4) - L(i + W * 4);
            s += lap * lap; n++;
          }
          return s / n;
        };
        const run = async (newWay: boolean) => {
          const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
          const comp = new Compositor(canvas, W, H);
          comp.sharpen = newWay ? 0.35 : 0;
          const src = new BlobMediaSource(assetBlobFor(media), 1920, newWay ? { width: W, height: H } : undefined);
          const scores: number[] = [];
          try {
            for (let i = 0; i < 12; i++) { await comp.render(tl, Math.round((dur * (i + 0.5)) / 12), src, true); comp.finish(); scores.push(score(canvas)); }
          } finally { src.dispose(); comp.destroy(); }
          return scores;
        };
        const before = await run(false), after = await run(true);
        const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
        const better = after.filter((a, i) => a > before[i]).length;
        return `clarity ${templateId}: before ${mean(before).toFixed(1)} → after ${mean(after).toFixed(1)} (${(mean(after) / mean(before)).toFixed(2)}x), sharper in ${better}/12 frames`;
      },
      sheet: () => last?.sheet.split(",")[1] ?? "",
      worst: () => worstPair.split(",")[1] ?? "",
      // test-media helper: a 4 s clip from the project's n-th photo, with a real camera move and depth
      async makeClip(n: number, seconds = 4) {
        const media = (await store.listMedia(id)).filter((m) => m.kind === "image");
        const m = media[n % media.length];
        const tl = createEmptyTimeline("9:16", 30);
        tl.assets[m.id] = { id: m.id, kind: "image", name: m.name, width: m.width, height: m.height, durationMs: 0, hasAudio: false };
        const moves = [{ scale: [{ t: 0, v: 1.05 }, { t: 1, v: 1.35 }] }, { scale: [{ t: 0, v: 1.3 }, { t: 1, v: 1.05 }] }, { scale: [{ t: 0, v: 1.2 }, { t: 1, v: 1.2 }], x: [{ t: 0, v: -0.08 }, { t: 1, v: 0.08 }] }, { scale: [{ t: 0, v: 1.15 }, { t: 1, v: 1.3 }], rotation: [{ t: 0, v: -3 }, { t: 1, v: 3 }] }, { scale: [{ t: 0, v: 1.2 }, { t: 1, v: 1.2 }], y: [{ t: 0, v: 0.06 }, { t: 1, v: -0.06 }] }];
        tl.tracks[0].clips = [{ id: "c1", assetId: m.id, startMs: 0, durationMs: seconds * 1000, source: { inMs: 0, speed: 1 }, fit: "cover", focal: m.analysis ? { x: m.analysis.focal.x, y: m.analysis.focal.y } : { x: 0.5, y: 0.5 },
          keyframes: moves[n % moves.length], effects: [{ type: "parallax3d", params: { depth: 0.7 } }] }];
        const r = await exportTimeline(tl, assetBlobFor(await store.listMedia(id)), { quality: "720p", fps: 30, codec: "avc" }, "clip");
        const b = new Uint8Array(await r.file.arrayBuffer());
        let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
        return btoa(s);
      },
      async mp4() {
        if (!last) return "";
        const b = new Uint8Array(await last.mp4.arrayBuffer());
        let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
        return btoa(s);
      },
    };
    return () => { delete window.__qa; };
  }, [id]);
  return (
    <div className="min-h-screen">
      <TopBar title="Template quality check" back={href({ name: "project", id })} />
      <main className="mx-auto max-w-3xl space-y-2 px-4 pt-4 text-xs" data-testid="qa" data-ready="1">
        <p className="text-muted">Driven by the test suite: exports each template and checks the exported video.</p>
        {log.map((l, i) => <p key={i} className={l.startsWith("PASS") ? "text-ok" : "text-bad"}>{l}</p>)}
      </main>
    </div>
  );
}
