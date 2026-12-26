import { useEffect, useRef, useState } from "react";
import { Compositor } from "../../core/render/compositor";
import { EFFECTS, withDefaults } from "../../core/effects/catalog";
import { ANIMATION_NAMES, STYLES } from "../../core/render/text";
import type { MediaSource, SubjectMaskData } from "../../core/render/media-source";
import { createEmptyTimeline, type Clip, type Timeline } from "../../core/schema/timeline";
import { href } from "../router";
import { TopBar } from "../components/ui";

/** Test pictures drawn in code: a "scene" with a subject, and a second, differently coloured one. */
function testPicture(variant: 0 | 1): OffscreenCanvas {
  const c = new OffscreenCanvas(540, 960), g = c.getContext("2d")!;
  const sky = g.createLinearGradient(0, 0, 0, 960);
  sky.addColorStop(0, variant ? "#2a1b5e" : "#3a7bd5"); sky.addColorStop(1, variant ? "#ff8a5c" : "#7ee8a2");
  g.fillStyle = sky; g.fillRect(0, 0, 540, 960);
  for (let i = 0; i < 14; i++) { g.fillStyle = `hsla(${(i * 47 + variant * 120) % 360},70%,60%,0.55)`; g.beginPath(); g.arc((i * 97) % 540, 100 + ((i * 173) % 700), 30 + (i % 4) * 18, 0, 7); g.fill(); }
  g.fillStyle = variant ? "#ffd166" : "#ef476f"; g.beginPath(); g.ellipse(270, 560, 120, 220, 0, 0, 7); g.fill(); // the "subject"
  g.fillStyle = "#ffffff"; g.font = "bold 64px sans-serif"; g.textAlign = "center"; g.fillText(variant ? "B" : "A", 270, 200);
  return c;
}
function subjectMask(): SubjectMaskData {
  const w = 72, h = 128, data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dx = (x / w * 540 - 270) / 120, dy = (y / h * 960 - 560) / 220; data[y * w + x] = dx * dx + dy * dy < 1 ? 255 : 0; }
  return { w, h, data };
}

const clip = (id: string, assetId: string, startMs: number, durationMs: number, effects: Clip["effects"] = []): Clip => ({
  id, assetId, startMs, durationMs, source: { inMs: 0, speed: 1 }, fit: "cover", focal: { x: 0.5, y: 0.55 }, effects,
  // the test clip zooms and pans, so motion-driven effects (motion blur) have movement to show
  keyframes: { scale: [{ t: 0, v: 1.15 }, { t: 1, v: 1.3 }], x: [{ t: 0, v: -0.08 }, { t: 1, v: 0.08 }] },
});

interface Item { group: string; name: string; label: string; diff: number; url: string }

/** Effect lab: every transition, effect and text animation rendered on test pictures, with checks. */
export function Lab() {
  const [items, setItems] = useState<Item[]>([]);
  const [done, setDone] = useState(false);
  const [glErrors, setGlErrors] = useState(0);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    (async () => {
      const [pa, pb] = [await createImageBitmap(testPicture(0)), await createImageBitmap(testPicture(1))];
      const mask = subjectMask();
      const media: MediaSource = {
        async frame(id) { const b = id === "a" ? pa : pb; return { image: b, width: b.width, height: b.height }; },
        async mask() { return mask; },
        dispose() {},
      };
      const W = 180, H = 320;
      const canvas = document.createElement("canvas");
      const comp = new Compositor(canvas, W, H);
      const gl = canvas.getContext("webgl2")!;
      const base = (): Timeline => {
        const tl = createEmptyTimeline("9:16", 30);
        tl.assets.a = { id: "a", kind: "image", name: "a", width: 540, height: 960, durationMs: 0, hasAudio: false };
        tl.assets.b = { id: "b", kind: "image", name: "b", width: 540, height: 960, durationMs: 0, hasAudio: false };
        return tl;
      };
      const snap = (): { px: Uint8ClampedArray; url: string } => {
        const t = document.createElement("canvas"); t.width = W; t.height = H;
        const g = t.getContext("2d")!; g.drawImage(canvas, 0, 0);
        return { px: g.getImageData(0, 0, W, H).data, url: t.toDataURL("image/jpeg", 0.7) };
      };
      const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { let s = 0; for (let i = 0; i < a.length; i += 4) s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); return s / (a.length / 4) / 3; };
      const out: Item[] = [];
      let errors = 0;
      const check = () => { const e = gl.getError(); if (e !== gl.NO_ERROR) errors++; };

      // transitions: the midpoint compared with the plain cut half way
      for (const t of Object.values(EFFECTS).filter((e) => e.kind === "transition")) {
        const tl = base();
        tl.tracks[0].clips = [clip("c1", "a", 0, 1200), clip("c2", "b", 800, 1200)];
        tl.transitions = [{ id: "x", trackId: "main", fromClipId: "c1", toClipId: "c2", type: t.name, durationMs: 400, params: withDefaults(t.name) }];
        await comp.render(tl, 1000, media); check();
        const mid = snap();
        await comp.render(tl, 790, media); const before = snap();
        await comp.render(tl, 1210, media); const after = snap();
        out.push({ group: "Transitions", name: t.name, label: t.label, diff: Math.min(diff(mid.px, before.px), diff(mid.px, after.px)), url: mid.url });
      }
      // clip effects: compared with the same frame without the effect
      const plainTl = base(); plainTl.tracks[0].clips = [clip("c1", "a", 0, 2000)];
      await comp.render(plainTl, 900, media); const plain = snap();
      for (const e of Object.values(EFFECTS).filter((x) => x.kind === "effect" || x.kind === "grade")) {
        const tl = base();
        const params = e.name === "grade" ? withDefaults("grade", { look: "tealOrange" })
          : e.name === "enhance" ? withDefaults("enhance", { exp: 0.4, vib: 0.3, lift: 0.05, mood: "golden", moodAmt: 0.8 }) // a typical dark-photo fix
            : ["handheld", "beatPulse", "bokeh"].includes(e.name) ? withDefaults(e.name, { amount: 1 }) // subtle by design: tested at full strength
            : withDefaults(e.name);
        tl.tracks[0].clips = [clip("c1", "a", 0, 2000, [{ type: e.name, params }])];
        if (e.name === "beatPulse") tl.music = { assetId: "beat", inMs: 0, gainDb: 0, beatsMs: [850] }; // a beat just before the frame
        await comp.render(tl, 900, media); check();
        const f = snap();
        // freeze shows its effect over time: compare a frame after the freeze point with one before
        let d = diff(f.px, plain.px);
        if (e.name === "freeze") {
          // after the freeze point the picture must stop moving: compare with the same moment unfrozen
          await comp.render(tl, 1900, media); const late = snap();
          const pl = base(); pl.tracks[0].clips = [{ ...tl.tracks[0].clips[0], effects: [] }];
          await comp.render(pl, 1900, media); d = diff(late.px, snap().px);
        }
        out.push({ group: "Effects", name: e.name, label: e.label, diff: d, url: f.url });
      }
      // text animations: half way in, compared with no text
      for (const name of ANIMATION_NAMES) {
        const tl = base();
        tl.tracks[0].clips = [clip("c1", "a", 0, 3000)];
        tl.tracks.push({ id: "text", kind: "text", clips: [{ id: "t", startMs: 0, durationMs: 3000, source: { inMs: 0, speed: 1 }, fit: "contain", focal: { x: 0.5, y: 0.5 }, keyframes: {}, effects: [], text: { content: "Summer Story", style: name.includes("neon") ? "neonCity" : "headline", animation: name } }] });
        await comp.render(tl, 2200, media); check();
        const f = snap();
        await comp.render(plainTl, 2200, media);
        out.push({ group: "Text", name, label: name, diff: diff(f.px, snap().px), url: f.url });
      }
      // text styles
      for (const st of Object.keys(STYLES)) {
        const tl = base();
        tl.tracks[0].clips = [clip("c1", "a", 0, 3000)];
        tl.tracks.push({ id: "text", kind: "text", clips: [{ id: "t", startMs: 0, durationMs: 3000, source: { inMs: 0, speed: 1 }, fit: "contain", focal: { x: 0.5, y: 0.5 }, keyframes: {}, effects: [], text: { content: "Pro Studio", style: st, animation: "fade" } }] });
        await comp.render(tl, 2200, media); check();
        const f = snap();
        await comp.render(plainTl, 2200, media);
        out.push({ group: "Text styles", name: st, label: st, diff: diff(f.px, snap().px), url: f.url });
      }
      comp.destroy();
      setItems(out);
      setGlErrors(errors);
      setDone(true);
    })().catch((e) => { console.error("lab failed:", e); setDone(true); });
  }, []);

  const groups = [...new Set(items.map((i) => i.group))];
  return (
    <div className="min-h-screen pb-10">
      <TopBar title="Effect lab" back={href({ name: "home" })} />
      <main className="mx-auto max-w-3xl px-4 pt-4" data-testid="lab" data-done={done ? "1" : "0"} data-gl-errors={glErrors}
        data-results={JSON.stringify(items.map(({ group, name, diff }) => ({ group, name, diff: Math.round(diff * 10) / 10 })))}>
        {!done && <p className="text-muted">Rendering every transition, effect and text animation…</p>}
        {groups.map((g) => (
          <section key={g} className="mb-6">
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted">{g} · {items.filter((i) => i.group === g).length}</h2>
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {items.filter((i) => i.group === g).map((i) => (
                <li key={i.name} className="overflow-hidden rounded-xl border border-line bg-panel">
                  <img src={i.url} alt={i.label} className="aspect-[9/16] w-full object-cover" />
                  <div className="truncate px-1.5 py-1 text-[10px]">{i.label} <span className={i.diff > 1.5 ? "text-ok" : "text-bad"}>{i.diff.toFixed(1)}</span></div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    </div>
  );
}
