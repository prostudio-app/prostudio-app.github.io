import { useEffect, useMemo, useState } from "react";
import type { Keyframe } from "../../core/schema/timeline";
import type { TemplateDef } from "../../core/templates/schema";
import { MOTIONS } from "../../core/templates/motion";

/**
 * Quick animated preview of a template with the user's own thumbnails: the template's scene order,
 * rhythm (bpm), camera moves and transition style, drawn with CSS. The real engine-rendered
 * preview arrives with the compositor (phase 5).
 */
const at = (kfs: Keyframe[] | undefined, t: number, fallback: number) => {
  if (!kfs?.length) return fallback;
  if (t <= kfs[0].t) return kfs[0].v;
  for (let i = 1; i < kfs.length; i++) if (t <= kfs[i].t) return kfs[i - 1].v + ((t - kfs[i - 1].t) / (kfs[i].t - kfs[i - 1].t)) * (kfs[i].v - kfs[i - 1].v);
  return kfs[kfs.length - 1].v;
};

const TRANSITION_STYLE: Record<string, (p: number) => React.CSSProperties> = {
  flash: (p) => ({ background: `rgba(255,255,255,${1 - p})` }),
  glitch: (p) => ({ background: p < 0.6 ? "repeating-linear-gradient(0deg, rgba(255,0,80,.35) 0 3px, rgba(0,255,230,.3) 3px 6px)" : "transparent" }),
  filmBurn: (p) => ({ background: `radial-gradient(circle at 70% 40%, rgba(255,140,40,${0.9 * (1 - p)}), rgba(255,60,0,${0.5 * (1 - p)}) 40%, transparent 70%)` }),
  lightLeak: (p) => ({ background: `linear-gradient(110deg, transparent, rgba(255,170,80,${0.8 * (1 - p)}), transparent)` }),
  dipToBlack: (p) => ({ background: `rgba(0,0,0,${1 - p})` }),
};

export function TemplatePreview({ template, thumbs, ratio = 9 / 16, className = "" }: { template: TemplateDef; thumbs: string[]; ratio?: number; className?: string }) {
  const scenes = useMemo(() => template.scenes.flatMap((s) => Array.from({ length: s.repeat ? Math.min(s.repeat[1], Math.max(s.repeat[0], 2)) : 1 }, () => s)), [template]);
  const beat = 60000 / template.bpm / 1.6; // a little faster than real time
  const [clock, setClock] = useState(0);
  useEffect(() => {
    const t0 = performance.now();
    let raf = 0;
    const loop = () => { setClock(performance.now() - t0); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const total = scenes.reduce((a, s) => a + s.beats * beat, 0);
  let t = clock % total, i = 0;
  while (i < scenes.length - 1 && t >= scenes[i].beats * beat) { t -= scenes[i].beats * beat; i++; }
  const scene = scenes[i];
  const p = t / (scene.beats * beat);
  const kf = MOTIONS[scene.motion === "follow" ? (i % 2 ? "panLeft" : "panRight") : scene.motion] ?? {};
  const style: React.CSSProperties = {
    transform: `translate(${at(kf.x, p, 0) * 100}%, ${at(kf.y, p, 0) * 100}%) scale(${at(kf.scale, p, 1)}) rotate(${at(kf.rotation, p, 0)}deg) perspective(600px) rotateY(${at(kf.rotationY, p, 0)}deg)`,
    opacity: at(kf.opacity, p, 1),
  };
  const tr = scene.transitionIn;
  const trP = tr ? Math.min(1, t / Math.max(1, tr.beats * beat)) : 1;
  const enter: React.CSSProperties = tr && trP < 1
    ? tr.type === "whipPan" || tr.type === "slide" ? { transform: `translateX(${(1 - trP) * 100}%)`, filter: tr.type === "whipPan" ? `blur(${(1 - trP) * 8}px)` : undefined }
      : tr.type === "crossDissolve" || tr.type === "blurDissolve" ? { opacity: trP, filter: tr.type === "blurDissolve" ? `blur(${(1 - trP) * 10}px)` : undefined }
        : tr.type === "zoomPunch" ? { transform: `scale(${1 + (1 - trP) * 0.5})` }
          : tr.type === "spin" || tr.type === "cube3d" ? { transform: `perspective(600px) rotateY(${(1 - trP) * 80}deg)` }
            : tr.type === "maskWipe" || tr.type === "circleReveal" ? { clipPath: tr.type === "circleReveal" ? `circle(${trP * 75}% at 50% 50%)` : `inset(0 ${(1 - trP) * 100}% 0 0)` }
              : {}
    : {};
  const src = thumbs.length ? thumbs[i % thumbs.length] : null;
  const prev = thumbs.length ? thumbs[(i + thumbs.length - 1) % thumbs.length] : null;
  const look = String(template.grade.params.look);
  const grade = look === "mono" ? "grayscale(1) contrast(1.15)" : look === "warmFilm" ? "sepia(.25) saturate(1.1) contrast(.95) brightness(1.05)" : look === "tealOrange" ? "saturate(1.2) contrast(1.1) hue-rotate(-8deg)"
    : look === "vivid" ? "saturate(1.45) contrast(1.08)" : look === "crisp" ? "contrast(1.15) saturate(1.1)" : "none";
  const bars = template.globalEffects?.some((e) => e.type === "letterbox");

  return (
    <div className={`relative overflow-hidden bg-black ${className}`} style={{ filter: grade, aspectRatio: ratio }} data-testid="template-preview">
      {prev && tr && trP < 1 && <img src={prev} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />}
      {src ? (
        <div className="absolute inset-0" style={enter}>
          <img src={src} alt="" className="h-full w-full object-cover" style={style} draggable={false} />
        </div>
      ) : <div className="absolute inset-0" style={{ background: `linear-gradient(135deg, ${template.accent}, #111)` }} />}
      {tr && trP < 1 && TRANSITION_STYLE[tr.type] && <div className="absolute inset-0" style={TRANSITION_STYLE[tr.type](trP)} />}
      {bars && <><div className="absolute inset-x-0 top-0 h-[12%] bg-black" /><div className="absolute inset-x-0 bottom-0 h-[12%] bg-black" /></>}
      {scene.text && p < 0.85 && (
        <div className="absolute inset-x-0 bottom-[18%] px-2 text-center text-[13px] font-bold text-white drop-shadow" style={{ opacity: Math.min(1, p * 4), transform: `translateY(${Math.max(0, 1 - p * 4) * 8}px)`, fontFamily: scene.text.style === "serif" ? "Georgia, serif" : scene.text.style === "mono" ? "ui-monospace, monospace" : scene.text.style === "script" ? "'Snell Roundhand', cursive" : undefined }}>
          {scene.text.slot === "title" ? "Your title" : "The end"}
        </div>
      )}
    </div>
  );
}
