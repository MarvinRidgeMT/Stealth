// Open-close (hand grip) and pronation-supination (hand turning) tasks. Both reuse the tap
// cycle pipeline (segments, One-Euro, hysteresis peaks) and report TapFeatures with tapCount = cycles.
import type { Frame, Pt } from "./types";
import { dist2, median } from "./math";
import { cycleAnalysis, type TapResult } from "./tap";

export const OPEN_CLOSE = { tips: [8, 12, 16, 20], palm: [0, 5, 9, 13, 17] } as const;
/** Prominence floor for pronation cycles: 10 degrees, expressed in radians (the pipeline runs in radians). */
export const PRONATION = { minProminenceDeg: 10 } as const;

const RAD2DEG = 180 / Math.PI;

/** Mean 2-D distance of the four fingertips (8, 12, 16, 20) to the palm center (mean of 0, 5, 9, 13, 17). Not scaled. */
export function openCloseDistance(lm: Pt[]): number {
  let cx = 0;
  let cy = 0;
  for (const i of OPEN_CLOSE.palm) {
    cx += lm[i].x;
    cy += lm[i].y;
  }
  const c = { x: cx / OPEN_CLOSE.palm.length, y: cy / OPEN_CLOSE.palm.length };
  let s = 0;
  for (const i of OPEN_CLOSE.tips) s += dist2(lm[i], c);
  return s / OPEN_CLOSE.tips.length;
}

type V3 = [number, number, number];
const sub = (a: Pt, b: Pt): V3 => [a.x - b.x, a.y - b.y, a.z - b.z];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): number => Math.hypot(a[0], a[1], a[2]);

/**
 * Palm roll angle about the forearm axis, radians in (-pi, pi]. NaN if degenerate.
 * normal n = (lm5 - lm0) x (lm17 - lm0); axis a = unit(lm9 - lm0);
 * e1 = unit(camera z minus its component along a); e2 = a x e1; angle = atan2(n.e2, n.e1).
 */
export function rollAngle(lm: Pt[]): number {
  const n = cross(sub(lm[5], lm[0]), sub(lm[17], lm[0]));
  const av = sub(lm[9], lm[0]);
  const al = norm(av);
  if (!(al > 0)) return NaN;
  const a: V3 = [av[0] / al, av[1] / al, av[2] / al];
  const e1r: V3 = [-a[2] * a[0], -a[2] * a[1], 1 - a[2] * a[2]]; // z - (z.a) a
  const l1 = norm(e1r);
  if (!(l1 > 1e-6)) return NaN;
  const e1: V3 = [e1r[0] / l1, e1r[1] / l1, e1r[2] / l1];
  const e2 = cross(a, e1);
  const x = dot(n, e1);
  const y = dot(n, e2);
  if (x === 0 && y === 0) return NaN;
  return Math.atan2(y, x);
}

/** Wrap an angle difference into (-pi, pi]. */
export const wrapPi = (d: number): number => d - 2 * Math.PI * Math.ceil((d - Math.PI) / (2 * Math.PI));

const hasHand = (f: Frame): boolean => !!f.hand && Array.isArray(f.hand.landmarks) && f.hand.landmarks.length >= 21;

export function openCloseAnalysis(frames: Frame[], scale: number, durationMs: number): TapResult {
  return cycleAnalysis(frames, scale, durationMs, { value: openCloseDistance });
}

/**
 * +1 for a right hand, -1 for a left hand (majority of frame handedness labels), so that the roll angle has the
 * same anatomical direction for both hands (a left hand is the mirror image of a right hand).
 */
export function handednessSign(frames: readonly Frame[]): number {
  let left = 0;
  let right = 0;
  for (const f of frames) {
    if (!hasHand(f)) continue;
    if (f.hand!.handedness === "Left") left++;
    else right++;
  }
  return left > right ? -1 : 1;
}

/**
 * Pronation-supination: roll angle (times handednessSign) per hand frame, unwrapped across frames (in time order), centered on its median,
 * then the cycle pipeline in radians with a 10 degree prominence floor. Amplitudes, speeds, events and series are
 * converted to degrees (deg, deg/s) on output.
 */
export function pronationAnalysis(frames: Frame[], scale: number, durationMs: number): TapResult {
  const angles = new Map<Pt[], number>();
  const sign = handednessSign(frames);
  let prev: number | null = null;
  let acc = 0;
  for (const fr of frames) {
    if (!hasHand(fr)) continue;
    const r = sign * rollAngle(fr.hand!.landmarks);
    if (!Number.isFinite(r)) continue;
    acc = prev === null ? r : acc + wrapPi(r - prev);
    prev = r;
    angles.set(fr.hand!.landmarks, acc);
  }
  const center = angles.size ? median([...angles.values()]) : 0;
  const res = cycleAnalysis(frames, scale, durationMs, {
    value: (lm) => (angles.has(lm) ? angles.get(lm)! - center : NaN),
    valueScale: 1,
    minProminence: PRONATION.minProminenceDeg / RAD2DEG,
  });
  const f = res.features;
  f.meanAmplitude *= RAD2DEG;
  f.openSpeed *= RAD2DEG;
  f.closeSpeed *= RAD2DEG;
  return {
    features: f,
    events: res.events.map((e) => ({ t: e.t, amplitude: e.amplitude * RAD2DEG })),
    segments: res.segments.map((s) => ({ t: s.t, raw: s.raw.map((x) => x * RAD2DEG), f: s.f.map((x) => x * RAD2DEG) })),
  };
}
