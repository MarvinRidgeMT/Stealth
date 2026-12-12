import type { Frame, TapFeatures } from "./types";
import { cv, mean, median, percentile, slope, std } from "./math";
import { PeakDetector, PROMINENCE_FRACTION, prominenceThreshold, type Peak } from "./peaks";
import { buildSegments, L, tapDistance, type Segment } from "./signal";
import type { Pt } from "./types";

export type TapResult = {
  features: TapFeatures;
  events: { t: number; amplitude: number }[];
  segments: Segment[];
};

export const emptyTapFeatures = (): TapFeatures => ({
  tapCount: 0, rateHz: 0, meanAmplitude: 0, amplitudeCV: 0, decrementSlopePct: 0, decrementRatio: 1,
  itiMeanMs: 0, itiCV: 0, hesitations: 0, openSpeed: 0, closeSpeed: 0, extraneousMotion: 0,
});

/** Central-difference velocity (units/s); one-sided at the ends. */
function velocity(t: number[], f: number[]): number[] {
  const n = f.length;
  const out = new Array<number>(n).fill(0);
  if (n < 2) return out;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    const dt = (t[b] - t[a]) / 1000;
    out[i] = dt > 0 ? (f[b] - f[a]) / dt : 0;
  }
  return out;
}

/**
 * Options for the generic cycle pipeline. Defaults reproduce the tap task exactly:
 * value = thumb-index distance, divided by the hand scale, threshold floor MIN_PROMINENCE.
 */
export type CycleOpts = {
  value?: (lm: Pt[]) => number;
  /** divisor for value(); defaults to the hand scale */
  valueScale?: number;
  /** floor for the prominence threshold, in value units; defaults to MIN_PROMINENCE */
  minProminence?: number;
};

export function tapAnalysis(frames: Frame[], scale: number, durationMs: number): TapResult {
  return cycleAnalysis(frames, scale, durationMs, {});
}

/**
 * Generic repetitive-movement pipeline (taps, open-close, pronation-supination): gap-bridged segments,
 * One-Euro filter, hysteresis peaks, TapFeatures (tapCount = cycles).
 */
export function cycleAnalysis(frames: Frame[], scale: number, durationMs: number, opts: CycleOpts): TapResult {
  const segments = buildSegments(frames, opts.value ?? tapDistance, opts.valueScale ?? scale);
  const feats = emptyTapFeatures();
  const all = segments.flatMap((s) => s.f);
  if (all.length === 0) return { features: feats, events: [], segments };

  const p5 = percentile(all, 0.05);
  const p95 = percentile(all, 0.95);
  const thr = opts.minProminence === undefined
    ? prominenceThreshold(p5, p95)
    : Math.max(PROMINENCE_FRACTION * (p95 - p5), opts.minProminence);
  const det = new PeakDetector();
  const amps: number[] = [];
  const peakTimes: number[] = [];
  const itis: number[] = [];
  const openS: number[] = [];
  const closeS: number[] = [];

  for (const s of segments) {
    det.resetSegment();
    const peaks: Peak[] = [];
    for (let i = 0; i < s.f.length; i++) {
      const p = det.push(s.t[i], s.f[i], i, thr);
      if (p) peaks.push(p);
    }
    const vel = velocity(s.t, s.f);
    for (let k = 0; k < peaks.length; k++) {
      const p = peaks[k];
      amps.push(p.v - p.troughV);
      peakTimes.push(p.t);
      if (k > 0) itis.push(p.t - peaks[k - 1].t);
      // opening: max velocity from preceding trough to peak
      let vo = 0;
      for (let i = p.troughIdx; i <= p.idx; i++) vo = Math.max(vo, vel[i]);
      // closing: max negative velocity from peak to the minimum before the next peak (or segment end)
      const end = k + 1 < peaks.length ? peaks[k + 1].troughIdx : s.f.length - 1;
      let vc = 0;
      for (let i = p.idx; i <= end; i++) vc = Math.max(vc, -vel[i]);
      openS.push(vo);
      closeS.push(vc);
    }
  }

  const n = amps.length;
  feats.tapCount = n;
  if (n > 0) {
    feats.meanAmplitude = mean(amps);
    feats.amplitudeCV = cv(amps);
    feats.openSpeed = median(openS);
    feats.closeSpeed = median(closeS);
  }
  if (itis.length > 0) {
    feats.itiMeanMs = mean(itis);
    feats.itiCV = cv(itis);
    feats.rateHz = 1000 / feats.itiMeanMs;
    const medIti = median(itis);
    feats.hesitations = itis.filter((x) => x > 2 * medIti).length;
  } else if (n > 0 && durationMs > 0) {
    feats.rateHz = n / (durationMs / 1000);
  }
  if (n >= 3) {
    const third = Math.floor(n / 3);
    const first = mean(amps.slice(0, third));
    const last = mean(amps.slice(n - third));
    const sl = slope(amps.map((_, i) => i), amps);
    feats.decrementSlopePct = first > 0 ? (sl / first) * 100 : 0;
    feats.decrementRatio = first > 0 ? last / first : 1;
  }
  // extraneous motion: wrist displacement spread (sqrt(var x + var y)) / hand scale
  const wx: number[] = [];
  const wy: number[] = [];
  for (const fr of frames) {
    if (fr.hand && fr.hand.landmarks.length >= 21) {
      wx.push(fr.hand.landmarks[L.WRIST].x);
      wy.push(fr.hand.landmarks[L.WRIST].y);
    }
  }
  if (wx.length > 1 && scale > 0) feats.extraneousMotion = Math.hypot(std(wx), std(wy)) / scale;

  const events = peakTimes.map((t, i) => ({ t, amplitude: amps[i] }));
  return { features: feats, events, segments };
}
