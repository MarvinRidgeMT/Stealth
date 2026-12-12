/**
 * Live steadiness indicator for the tremor tasks (on-screen feedback only; the saved result
 * comes from motor-core's tremor analysis). High-passes the fingertip position with a 300 ms
 * moving average, then takes the RMS of what is left, divided by hand size. Thresholds sit above
 * MediaPipe landmark jitter on a still hand (about 0.2% of the frame, roughly 0.015 of hand size).
 */
export type SteadyLevel = "steady" | "some" | "more";
export type SteadyPoint = { t: number; x: number; y: number };

export const STEADY = { smoothMs: 300, someAt: 0.03, moreAt: 0.08, minPoints: 10 } as const;

export function steadiness(pts: SteadyPoint[], scale: number): { jitter: number; level: SteadyLevel | null } {
  if (pts.length < STEADY.minPoints || !(scale > 0)) return { jitter: 0, level: null };
  let sum = 0;
  let n = 0;
  let lo = 0;
  let hi = 0;
  let sx = 0;
  let sy = 0;
  // Two-pointer centred moving average over +/- smoothMs/2.
  for (let i = 0; i < pts.length; i++) {
    const t = pts[i].t;
    while (hi < pts.length && pts[hi].t <= t + STEADY.smoothMs / 2) {
      sx += pts[hi].x;
      sy += pts[hi].y;
      hi++;
    }
    while (pts[lo].t < t - STEADY.smoothMs / 2) {
      sx -= pts[lo].x;
      sy -= pts[lo].y;
      lo++;
    }
    const k = hi - lo;
    const dx = pts[i].x - sx / k;
    const dy = pts[i].y - sy / k;
    sum += dx * dx + dy * dy;
    n++;
  }
  const jitter = Math.sqrt(sum / n) / scale;
  const level: SteadyLevel = jitter >= STEADY.moreAt ? "more" : jitter >= STEADY.someAt ? "some" : "steady";
  return { jitter, level };
}
