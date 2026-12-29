/**
 * Camera-motion presets: named keyframe sets a template scene can use. Keyframe times are 0..1 of
 * the clip, so a move keeps its shape however long the engine makes the clip. Scale ≥ 1.08
 * everywhere a frame moves, so panning never shows an edge.
 */
import type { Keyframes } from "../schema/timeline";

export const MOTIONS: Record<string, Keyframes> = {
  none: {},
  pushIn: { scale: [{ t: 0, v: 1.06 }, { t: 1, v: 1.2, ease: "glide" }] },
  pushInFast: { scale: [{ t: 0, v: 1.02 }, { t: 1, v: 1.26, ease: "easeIn" }] },
  pullOut: { scale: [{ t: 0, v: 1.25 }, { t: 1, v: 1.04, ease: "easeOut" }] },
  punchZoom: { scale: [{ t: 0, v: 1.18 }, { t: 0.4, v: 1.07, ease: "easeOut" }, { t: 1, v: 1.1, ease: "glide" }] },
  panLeft: { scale: [{ t: 0, v: 1.15 }, { t: 1, v: 1.15 }], x: [{ t: 0, v: 0.06 }, { t: 1, v: -0.06, ease: "glide" }] },
  panRight: { scale: [{ t: 0, v: 1.15 }, { t: 1, v: 1.15 }], x: [{ t: 0, v: -0.06 }, { t: 1, v: 0.06, ease: "glide" }] },
  tiltUp: { scale: [{ t: 0, v: 1.18 }, { t: 1, v: 1.18 }], y: [{ t: 0, v: 0.07 }, { t: 1, v: -0.07, ease: "glide" }] },
  tiltDown: { scale: [{ t: 0, v: 1.18 }, { t: 1, v: 1.18 }], y: [{ t: 0, v: -0.07 }, { t: 1, v: 0.07, ease: "glide" }] },
  drift: { scale: [{ t: 0, v: 1.1 }, { t: 1, v: 1.16, ease: "linear" }], x: [{ t: 0, v: -0.02 }, { t: 1, v: 0.02 }], y: [{ t: 0, v: 0.015 }, { t: 1, v: -0.015 }] },
  shakeHit: { scale: [{ t: 0, v: 1.12 }, { t: 1, v: 1.12 }], x: [{ t: 0, v: 0.006, ease: "easeInOut" }, { t: 0.08, v: -0.0055, ease: "easeInOut" }, { t: 0.16, v: 0.003, ease: "easeInOut" }, { t: 0.26, v: -0.001, ease: "easeInOut" }, { t: 0.36, v: 0, ease: "easeInOut" }] },
  spinIn: { scale: [{ t: 0, v: 1.2 }, { t: 0.5, v: 1.09, ease: "easeInOut" }, { t: 1, v: 1.12, ease: "glide" }], rotation: [{ t: 0, v: -4 }, { t: 0.5, v: 0, ease: "easeInOut" }] },
  swing3d: { scale: [{ t: 0, v: 1.12 }, { t: 1, v: 1.12 }], rotationY: [{ t: 0, v: -14 }, { t: 1, v: 10, ease: "glide" }] },
  riseFade: { scale: [{ t: 0, v: 1.1 }, { t: 1, v: 1.14 }], y: [{ t: 0, v: 0.04 }, { t: 0.35, v: 0, ease: "easeOut" }], opacity: [{ t: 0, v: 0 }, { t: 0.2, v: 1 }] },
};

/** A move suited to the media's shape when the template says "follow": pan across wide media, tilt along tall media. */
export function followMotion(mediaAspect: number, outputAspect: number, flip: boolean): string {
  if (mediaAspect > outputAspect * 1.15) return flip ? "panRight" : "panLeft";
  if (mediaAspect < outputAspect / 1.15) return flip ? "tiltDown" : "tiltUp";
  return flip ? "pullOut" : "pushIn";
}
