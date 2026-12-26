/**
 * Media analysis engine: everything the template engine needs to choose, trim and crop media.
 * Runs on the device. Videos are sampled ~4×/s at small size; a few key frames go through face
 * and object detection; audio loudness is measured in 250 ms windows.
 */
import { ALL_FORMATS, AudioSampleSink, BlobSource, CanvasSink, Input } from "mediabunny";
import { bestMoments, colorfulness, focalPoint, frameDiff, frameQuality, histDistance, histogram, meanStd, sceneChanges, sharpness, toGray, toneStats, type Moment, type Tone } from "./stats";
import { moodOf, type Mood } from "../look/mood";
import { detect, segmentSubject, visionBackend, type Box } from "./vision";

import { ANALYSIS_VERSION } from "./version";
export { ANALYSIS_VERSION };

export type Category = "people" | "animals" | "food" | "vehicles" | "objects" | "scenery";

export interface MediaAnalysis {
  version: number;
  /** averages over the clip (or the photo's values), 0..1 unless noted */
  brightness: number;
  contrast: number;
  sharpness: number;
  colorfulness: number;
  /** average frame-to-frame motion, 0 (still) .. ~0.2 (very fast) */
  motion: number;
  /** 0..100 */
  quality: number;
  /** where the subject is, 0..1, used for cropping; `source` says how it was found */
  focal: { x: number; y: number; source: "face" | "subject" | "detail" };
  thirds: number;
  /** times (ms) where a new scene starts inside a video */
  scenesMs: number[];
  bestMoments: Moment[];
  faces: { count: number; boxes: Box[] };
  subjects: { label: string; score: number }[];
  category: Category;
  /** per-sample curves for trimming (videos only), rounded */
  samples?: { timesMs: number[]; quality: number[]; motion: number[] };
  audio?: { windowMs: number; loudnessDb: number[]; peakDb: number; silent: boolean };
  /** which detector engine ran (GPU/CPU), or "unavailable" if vision failed to load */
  vision: string;
  /** photos: soft subject cut-out (base64 of w×h bytes), for 2.5D parallax, background blur, shadows */
  subjectMask?: { w: number; h: number; data: string; coverage: number };
  /** v3: tonal facts (luma percentiles, mean colour, saturation) and the picture's mood, for mood filters */
  tone?: Tone;
  mood?: Mood;
}

const ANIMALS = new Set(["bird", "cat", "dog", "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe"]);
const FOOD = new Set(["banana", "apple", "sandwich", "orange", "broccoli", "carrot", "hot dog", "pizza", "donut", "cake", "bowl", "cup", "wine glass", "bottle", "dining table", "fork", "knife", "spoon"]);
const VEHICLES = new Set(["bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck", "boat"]);

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const roundTone = (t: Tone): Tone => ({ lo: r3(t.lo), mid: r3(t.mid), hi: r3(t.hi), r: r3(t.r), g: r3(t.g), b: r3(t.b), sat: r3(t.sat) });

interface FrameFacts { gray: Float32Array; hist: Float32Array; brightness: number; contrast: number; sharpness: number; colorfulness: number; quality: number; focal: { x: number; y: number; thirds: number }; tone: Tone }

function frameFacts(src: CanvasImageSource, w: number, h: number): FrameFacts {
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(src, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const gray = toGray(px, w, h);
  const { mean, std } = meanStd(gray);
  const f = { brightness: mean, contrast: std, sharpness: sharpness(gray, w, h), colorfulness: colorfulness(px) };
  return { gray, hist: histogram(px), ...f, quality: frameQuality(f), focal: focalPoint(gray, w, h), tone: toneStats(px) };
}

const sizeFor = (w: number, h: number, long: number): [number, number] => {
  const k = long / Math.max(w, h);
  return [Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k))];
};

function categorize(faces: number, subjects: { label: string; score: number }[]): Category {
  if (faces > 0 || subjects.some((s) => s.label === "person" && s.score > 0.5)) return "people";
  const top = subjects.find((s) => s.score > 0.6); // only a confident detection decides the category
  if (!top) return "scenery";
  if (ANIMALS.has(top.label)) return "animals";
  if (FOOD.has(top.label)) return "food";
  if (VEHICLES.has(top.label)) return "vehicles";
  return "objects";
}

/** Merge detections from several frames into one summary. */
async function runVision(frames: OffscreenCanvas[]): Promise<{ faces: Box[]; subjects: { label: string; score: number; box: Box }[]; engine: string }> {
  let bestFaces: Box[] = [];
  const subjects = new Map<string, { label: string; score: number; box: Box }>();
  try {
    for (const f of frames) {
      const r = await detect(f);
      if (r.faces.length > bestFaces.length) bestFaces = r.faces;
      for (const o of r.objects) if ((subjects.get(o.label)?.score ?? 0) < o.score) subjects.set(o.label, { label: o.label, score: r3(o.score), box: o.box });
    }
    return { faces: bestFaces, subjects: [...subjects.values()].sort((a, b) => b.score - a.score), engine: (await visionBackend()) ?? "?" };
  } catch (e) {
    console.warn("vision unavailable:", e);
    return { faces: [], subjects: [], engine: "unavailable" };
  }
}

function focusFrom(faces: Box[], subjects: { score: number; box: Box }[], detail: { x: number; y: number }): MediaAnalysis["focal"] {
  if (faces.length) {
    const f = faces.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a));
    return { x: r3(f.x + f.w / 2), y: r3(f.y + f.h / 2), source: "face" };
  }
  const s = subjects.find((o) => o.score > 0.5 && o.box.w * o.box.h < 0.8);
  if (s) return { x: r3(s.box.x + s.box.w / 2), y: r3(s.box.y + s.box.h / 2), source: "subject" };
  return { x: r3(detail.x), y: r3(detail.y), source: "detail" };
}

async function analyzeImage(blob: Blob): Promise<MediaAnalysis> {
  const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
  try {
    const [w, h] = sizeFor(bmp.width, bmp.height, 256);
    const f = frameFacts(bmp, w, h);
    const [vw, vh] = sizeFor(bmp.width, bmp.height, 512);
    const vc = new OffscreenCanvas(vw, vh);
    vc.getContext("2d")!.drawImage(bmp, 0, 0, vw, vh);
    const v = await runVision([vc]);
    const subjects = v.subjects.map(({ label, score }) => ({ label, score }));
    let subjectMask: MediaAnalysis["subjectMask"];
    try {
      const m = await segmentSubject(vc);
      if (m) {
        let bin = "";
        for (let i = 0; i < m.data.length; i++) bin += String.fromCharCode(m.data[i]);
        subjectMask = { w: m.w, h: m.h, data: btoa(bin), coverage: Math.round(m.coverage * 1000) / 1000 };
      }
    } catch { /* no cut-out: photos still animate, just without depth layers */ }
    return {
      subjectMask,
      version: ANALYSIS_VERSION, brightness: r3(f.brightness), contrast: r3(f.contrast), sharpness: r3(f.sharpness), colorfulness: r3(f.colorfulness),
      motion: 0, quality: f.quality, focal: focusFrom(v.faces, v.subjects, f.focal), thirds: r3(f.focal.thirds), scenesMs: [], bestMoments: [],
      faces: { count: v.faces.length, boxes: v.faces }, subjects, category: categorize(v.faces.length, subjects), vision: v.engine,
      tone: roundTone(f.tone), mood: moodOf(f.tone, categorize(v.faces.length, subjects), v.faces.length),
    };
  } finally {
    bmp.close();
  }
}

async function analyzeAudioTrack(input: Input, durationS: number): Promise<MediaAnalysis["audio"]> {
  const track = await input.getPrimaryAudioTrack();
  if (!track || !(await track.canDecode())) return undefined;
  const windowMs = 250;
  const sums: number[] = [], counts: number[] = [];
  // raw samples (AudioSampleSink), not AudioBuffers: those only exist on the screen's thread, and
  // analysis runs in a background worker
  const sink = new AudioSampleSink(track);
  for await (const sample of sink.samples(0, Math.min(durationS, 180))) {
    const ch = new Float32Array(sample.numberOfFrames);
    sample.copyTo(ch, { planeIndex: 0, format: "f32-planar" });
    const rate = sample.sampleRate, timestamp = sample.timestamp;
    sample.close();
    for (let i = 0; i < ch.length; i += 4) { // every 4th sample is plenty for loudness
      const w = Math.floor(((timestamp + i / rate) * 1000) / windowMs);
      sums[w] = (sums[w] ?? 0) + ch[i] * ch[i];
      counts[w] = (counts[w] ?? 0) + 1;
    }
  }
  const loudnessDb = Array.from({ length: sums.length }, (_, w) => (counts[w] ? Math.max(-90, Math.round(10 * Math.log10(sums[w] / counts[w] + 1e-12))) : -90));
  const peakDb = loudnessDb.length ? Math.max(...loudnessDb) : -90;
  return { windowMs, loudnessDb, peakDb, silent: peakDb < -45 };
}

async function analyzeVideo(blob: Blob, onProgress?: (p: number) => void): Promise<MediaAnalysis> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("no video track");
    const durS = await input.computeDuration();
    const dw = await track.getDisplayWidth(), dh = await track.getDisplayHeight();
    // one sample every 0.5 s (at most 120) at 160 px: enough for cuts, motion and best moments,
    // half the work of before on a phone
    const [w, h] = sizeFor(dw, dh, 160);
    const n = Math.max(8, Math.min(120, Math.ceil(durS / 0.5)));
    const times = Array.from({ length: n }, (_, i) => Math.min(durS - 0.001, (i + 0.5) * (durS / n)));

    const sink = new CanvasSink(track, { width: w, height: h, fit: "fill" });
    const tMs: number[] = [], quality: number[] = [], motion: number[] = [], dist: number[] = [];
    const hists: Float32Array[] = [];
    const agg = { b: 0, c: 0, s: 0, col: 0, fx: 0, fy: 0, th: 0 };
    const toneSum = { lo: 0, mid: 0, hi: 0, r: 0, g: 0, b: 0, sat: 0 };
    let prev: FrameFacts | null = null, i = 0;
    for await (const wc of sink.canvasesAtTimestamps(times)) {
      i++;
      if (!wc) continue;
      const f = frameFacts(wc.canvas, w, h);
      tMs.push(Math.round(wc.timestamp * 1000));
      quality.push(f.quality);
      motion.push(prev ? r3(frameDiff(prev.gray, f.gray)) : 0);
      dist.push(prev ? histDistance(prev.hist, f.hist) : 0);
      hists.push(f.hist);
      agg.b += f.brightness; agg.c += f.contrast; agg.s += f.sharpness; agg.col += f.colorfulness; agg.fx += f.focal.x; agg.fy += f.focal.y; agg.th += f.focal.thirds;
      for (const k2 of ["lo", "mid", "hi", "r", "g", "b", "sat"] as const) toneSum[k2] += f.tone[k2];
      prev = f;
      onProgress?.((0.75 * i) / n);
      if (i % 8 === 0) await new Promise((r) => setTimeout(r, 0)); // let the screen breathe
    }
    const k = tMs.length || 1;
    const durMs = Math.round(durS * 1000);
    // coarse cuts (0.5 s apart), then refined: look at 4 frames between the two samples around each
    // cut and take the biggest jump, so the cut time is accurate to ~0.1 s at little extra cost
    const coarse = sceneChanges(tMs, dist);
    const cuts: number[] = [];
    for (const c of coarse) {
      const i = tMs.indexOf(c);
      if (i <= 0) { cuts.push(c); continue; }
      const a0 = tMs[i - 1] / 1000, a1 = tMs[i] / 1000;
      const between = [1, 2, 3, 4].map((k) => a0 + ((a1 - a0) * k) / 5);
      const seq: { t: number; h: Float32Array }[] = [{ t: tMs[i - 1], h: hists[i - 1] }];
      for await (const wc of sink.canvasesAtTimestamps(between)) if (wc) seq.push({ t: Math.round(wc.timestamp * 1000), h: frameFacts(wc.canvas, w, h).hist });
      seq.push({ t: tMs[i], h: hists[i] });
      let best = 1, bestD = -1;
      for (let k = 1; k < seq.length; k++) { const d = histDistance(seq[k - 1].h, seq[k].h); if (d > bestD) { bestD = d; best = k; } }
      cuts.push(seq[best].t);
    }
    const moments = bestMoments(tMs, quality, motion, cuts, durMs);

    // key frames for vision: the start of each scene and the middle of the best moments (max 6)
    const keyT = [...new Set([0, ...cuts, ...moments.map((m) => (m.startMs + m.endMs) / 2)].map((t) => Math.round(t)))].slice(0, 6);
    const [vw, vh] = sizeFor(dw, dh, 384);
    const vsink = new CanvasSink(track, { width: vw, height: vh, fit: "fill" });
    const frames: OffscreenCanvas[] = [];
    for await (const wc of vsink.canvasesAtTimestamps(keyT.map((t) => Math.min(durS - 0.001, t / 1000 + 0.05)))) {
      if (!wc) continue;
      const c = new OffscreenCanvas(vw, vh);
      c.getContext("2d")!.drawImage(wc.canvas, 0, 0);
      frames.push(c);
    }
    const v = await runVision(frames);
    onProgress?.(0.9);
    const audio = await analyzeAudioTrack(input, durS).catch(() => undefined);
    onProgress?.(1);

    const subjects = v.subjects.map(({ label, score }) => ({ label, score }));
    const avg = { brightness: agg.b / k, contrast: agg.c / k, sharpness: agg.s / k, colorfulness: agg.col / k };
    const avgMotion = motion.length > 1 ? motion.slice(1).reduce((a, b) => a + b, 0) / (motion.length - 1) : 0;
    return {
      version: ANALYSIS_VERSION, brightness: r3(avg.brightness), contrast: r3(avg.contrast), sharpness: r3(avg.sharpness), colorfulness: r3(avg.colorfulness),
      motion: r3(avgMotion), quality: Math.round(quality.reduce((a, b) => a + b, 0) / k),
      focal: focusFrom(v.faces, v.subjects, { x: agg.fx / k, y: agg.fy / k }), thirds: r3(agg.th / k),
      scenesMs: cuts, bestMoments: moments, faces: { count: v.faces.length, boxes: v.faces }, subjects, category: categorize(v.faces.length, subjects),
      samples: { timesMs: tMs, quality, motion }, audio, vision: v.engine,
      ...(() => { const t = Object.fromEntries(Object.entries(toneSum).map(([key, val]) => [key, val / k])) as unknown as Tone; const cat = categorize(v.faces.length, subjects); return { tone: roundTone(t), mood: moodOf(t, cat, v.faces.length) }; })(),
    };
  } finally {
    input.dispose();
  }
}

/** Analyse one stored media file. */
export async function analyzeMedia(blob: Blob, kind: "image" | "video", onProgress?: (p: number) => void): Promise<MediaAnalysis> {
  return kind === "image" ? analyzeImage(blob) : analyzeVideo(blob, onProgress);
}
