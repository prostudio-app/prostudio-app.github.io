/**
 * Camera-motion presets: named keyframe sets a template scene can use. Keyframe times are 0..1 of
 * the clip, so a move keeps its shape however long the engine makes the clip. Scale ≥ 1.08
 * everywhere a frame moves, so panning never shows an edge.
 */
import type { Keyframes } from "../schema/timeline";

export const MOTIONS: Record<string, Keyframes> = {
  none: {},
  pushIn: { scale: [{ t: 0, v: 1.04 }, { t: 1, v: 1.22, ease: "easeInOut" }] },
  pushInFast: { scale: [{ t: 0, v: 1.0 }, { t: 1, v: 1.35, ease: "easeInExpo" }] },
  pullOut: { scale: [{ t: 0, v: 1.25 }, { t: 1, v: 1.04, ease: "easeOut" }] },
  punchZoom: { scale: [{ t: 0, v: 1.3 }, { t: 0.25, v: 1.08, ease: "easeOutExpo" }, { t: 1, v: 1.12 }] },
  panLeft: { scale: [{ t: 0, v: 1.15 }, { t: 1, v: 1.15 }], x: [{ t: 0, v: 0.06 }, { t: 1, v: -0.06, ease: "easeInOut" }] },
  panRight: { scale: [{ t: 0, v: 1.15 }, { t: 1, v: 1.15 }], x: [{ t: 0, v: -0.06 }, { t: 1, v: 0.06, ease: "easeInOut" }] },
  tiltUp: { scale: [{ t: 0, v: 1.18 }, { t: 1, v: 1.18 }], y: [{ t: 0, v: 0.07 }, { t: 1, v: -0.07, ease: "easeInOut" }] },
  tiltDown: { scale: [{ t: 0, v: 1.18 }, { t: 1, v: 1.18 }], y: [{ t: 0, v: -0.07 }, { t: 1, v: 0.07, ease: "easeInOut" }] },
  drift: { scale: [{ t: 0, v: 1.1 }, { t: 1, v: 1.16, ease: "linear" }], x: [{ t: 0, v: -0.02 }, { t: 1, v: 0.02 }], y: [{ t: 0, v: 0.015 }, { t: 1, v: -0.015 }] },
  shakeHit: { scale: [{ t: 0, v: 1.12 }, { t: 1, v: 1.12 }], x: [{ t: 0, v: 0.02 }, { t: 0.05, v: -0.02 }, { t: 0.1, v: 0.012 }, { t: 0.15, v: -0.006 }, { t: 0.2, v: 0 }] },
  spinIn: { scale: [{ t: 0, v: 1.4 }, { t: 0.4, v: 1.1, ease: "easeOutBack" }, { t: 1, v: 1.14 }], rotation: [{ t: 0, v: -12 }, { t: 0.4, v: 0, ease: "easeOutBack" }] },
  swing3d: { scale: [{ t: 0, v: 1.12 }, { t: 1, v: 1.12 }], rotationY: [{ t: 0, v: -14 }, { t: 1, v: 10, ease: "easeInOut" }] },
  riseFade: { scale: [{ t: 0, v: 1.1 }, { t: 1, v: 1.14 }], y: [{ t: 0, v: 0.04 }, { t: 0.35, v: 0, ease: "easeOut" }], opacity: [{ t: 0, v: 0 }, { t: 0.2, v: 1 }] },
};

/** A move suited to the media's shape when the template says "follow": pan across wide media, tilt along tall media. */
export function followMotion(mediaAspect: number, outputAspect: number, flip: boolean): string {
  if (mediaAspect > outputAspect * 1.15) return flip ? "panRight" : "panLeft";
  if (mediaAspect < outputAspect / 1.15) return flip ? "tiltDown" : "tiltUp";
  return flip ? "pullOut" : "pushIn";
}
