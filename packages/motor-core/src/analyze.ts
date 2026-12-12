import {
  dist,
  estimateFps,
  findPeaks,
  handScale,
  mean,
  median,
  oneEuro,
  quantile,
  resampleUniform,
  std,
  welch,
} from "./signal";
import { LM, type Analysis, type Frame, type Pt, type Quality, type Recording, type TapFeatures, type TremorFeatures } from "./types";

const MIN_FPS = 20;
const MIN_COVERAGE = 0.9;
const MIN_TAPS = 4;
const MAX_SERIES_POINTS = 600;

type Extractor = (lm: Pt[], scale: number) => number;

/** Thumb tip to index tip distance, in hand-size units. */
const tapExtractor: Extractor = (lm, s) => dist(lm[LM.THUMB_TIP], lm[LM.INDEX_TIP]) / s;

/** Mean fingertip distance from the palm center (hand open-close, MDS-UPDRS 3.5). */
const openCloseExtractor: Extractor = (lm, s) => {
  const palmIdx = [LM.WRIST, LM.INDEX_MCP, LM.MIDDLE_MCP, LM.RING_MCP, LM.PINKY_MCP];
  const c = palmIdx.reduce((acc, i) => ({ x: acc.x + lm[i].x / 5, y: acc.y + lm[i].y / 5, z: acc.z + lm[i].z / 5 }), { x: 0, y: 0, z: 0 });
  const tips = [LM.THUMB_TIP, LM.INDEX_TIP, LM.MIDDLE_TIP, LM.RING_TIP, LM.PINKY_TIP];
  return mean(tips.map((i) => dist(lm[i], c))) / s;
};

/** Palm-normal facing component (palm up/down turns, MDS-UPDRS 3.6). */
const pronationExtractor: Extractor = (lm) => {
  const a = { x: lm[LM.INDEX_MCP].x - lm[LM.WRIST].x, y: lm[LM.INDEX_MCP].y - lm[LM.WRIST].y, z: lm[LM.INDEX_MCP].z - lm[LM.WRIST].z };
  const b = { x: lm[LM.PINKY_MCP].x - lm[LM.WRIST].x, y: lm[LM.PINKY_MCP].y - lm[LM.WRIST].y, z: lm[LM.PINKY_MCP].z - lm[LM.WRIST].z };
  const n = { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
  const len = Math.hypot(n.x, n.y, n.z) || 1;
  return n.z / len;
};

export function assessQuality(frames: Frame[], eventCount: number | null): Quality {
  const fps = estimateFps(frames);
  const withHand = frames.filter((f) => f.hand).length;
  const coverage = frames.length ? withHand / frames.length : 0;
  const scale = handScale(frames);
  const reasons: string[] = [];
  if (coverage < MIN_COVERAGE)
    reasons.push(`Hand not visible in ${Math.round((1 - coverage) * 100)}% of frames. Keep your whole hand in view.`);
  if (fps < MIN_FPS) reasons.push(`Camera ran at ${fps.toFixed(0)} fps. Add light or close other apps.`);
  if (Number.isFinite(scale) && scale < 0.06) reasons.push("Hand looks very small. Move closer to the camera.");
  if (Number.isFinite(scale) && scale > 0.45) reasons.push("Hand is too close. Move back a little.");
  if (eventCount !== null && eventCount < MIN_TAPS) reasons.push("Too few movements detected. Move bigger and faster.");
  return { fps, coverage, handScalePx: Number.isFinite(scale) ? scale : 0, ok: reasons.length === 0, reasons };
}

function rawSeries(frames: Frame[], ex: Extractor): { t: number[]; v: number[]; scale: number } {
  const scale = handScale(frames);
  const t = frames.map((f) => f.t);
  const v = frames.map((f) => (f.hand && scale > 0 ? ex(f.hand.landmarks, scale) : NaN));
  return { t, v, scale };
}

function downsample(t: number[], v: number[]): { t: number[]; v: number[] } {
  if (t.length <= MAX_SERIES_POINTS) return { t, v: v.map((x) => (Number.isFinite(x) ? x : NaN)) };
  const step = t.length / MAX_SERIES_POINTS;
  const ot: number[] = [];
  const ov: number[] = [];
  for (let k = 0; k < MAX_SERIES_POINTS; k++) {
    const i = Math.floor(k * step);
    ot.push(t[i]);
    ov.push(v[i]);
  }
  return { t: ot, v: ov };
}

/**
 * Dominant repetition period (ms) from the autocorrelation of the signal, searched between
 * 125 ms (8 Hz) and 1.5 s. Returns null when there's no clear rhythm.
 */
export function dominantPeriodMs(v: number[], fps: number): number | null {
  const finite = v.filter(Number.isFinite);
  if (finite.length < fps * 2) return null;
  const m = mean(finite);
  const x = v.map((a) => (Number.isFinite(a) ? a - m : 0));
  const lagMin = Math.max(1, Math.floor(0.125 * fps));
  const lagMax = Math.min(x.length - 1, Math.ceil(1.5 * fps));
  const r0 = x.reduce((a, b) => a + b * b, 0);
  if (r0 <= 0) return null;
  const ac: number[] = [];
  for (let lag = 0; lag <= lagMax; lag++) {
    let s = 0;
    for (let i = 0; i + lag < x.length; i++) s += x[i] * x[i + lag];
    ac.push(s / r0);
  }
  // first local maximum after the autocorrelation first dips below zero
  let start = lagMin;
  while (start < lagMax && ac[start] > 0) start++;
  let best = -1;
  for (let lag = start + 1; lag < lagMax; lag++) {
    if (ac[lag] > ac[lag - 1] && ac[lag] >= ac[lag + 1] && ac[lag] > 0.2) {
      best = lag;
      break;
    }
  }
  return best > 0 ? (best / fps) * 1000 : null;
}

/** Sub-sample peak time by fitting a parabola through the peak and its neighbours. */
function refinePeak(t: number[], v: number[], i: number): number {
  if (i <= 0 || i >= v.length - 1 || !Number.isFinite(v[i - 1]) || !Number.isFinite(v[i + 1])) return t[i];
  const denom = v[i - 1] - 2 * v[i] + v[i + 1];
  if (denom === 0) return t[i];
  const delta = (0.5 * (v[i - 1] - v[i + 1])) / denom;
  const dt = t[1] - t[0];
  return t[i] + Math.max(-0.5, Math.min(0.5, delta)) * dt;
}

function minIndex(v: number[], a: number, b: number): number {
  let best = -1;
  for (let i = Math.max(0, a); i <= Math.min(v.length - 1, b); i++) if (Number.isFinite(v[i]) && (best < 0 || v[i] < v[best])) best = i;
  return best;
}

/** Repetitive-movement analysis shared by tapping, open-close and palm turns. */
function analyzeRepetitive(rec: Recording, ex: Extractor): Analysis {
  const fps = estimateFps(rec.frames) || rec.fps;
  const raw = rawSeries(rec.frames, ex);
  // Bridge up to two back-to-back dropped frames, even at low frame rates.
  const maxGap = Math.max(100, 3.5 * (1000 / fps));
  const uni = resampleUniform(raw.t, raw.v, fps, maxGap);
  const v = oneEuro(uni.v, fps);
  const finite = v.filter(Number.isFinite);
  const range = finite.length ? quantile(finite, 0.95) - quantile(finite, 0.05) : 0;
  // Peaks closer than ~half of this person's own tapping cycle are jitter, not taps.
  const period = dominantPeriodMs(v, fps);
  const minDistMs = Math.max(80, period ? 0.5 * period : 0);
  const minDist = Math.max(1, Math.round((minDistMs / 1000) * fps));
  const peaks = range > 0 ? findPeaks(v, 0.25 * range, minDist) : [];

  const events: { t: number; amplitude: number }[] = [];
  const opens: number[] = [];
  const closes: number[] = [];
  for (let k = 0; k < peaks.length; k++) {
    const i = peaks[k].i;
    const prevI = k > 0 ? peaks[k - 1].i : 0;
    const nextI = k < peaks.length - 1 ? peaks[k + 1].i : v.length - 1;
    const tr0 = minIndex(v, prevI, i);
    const tr1 = minIndex(v, i, nextI);
    const base = tr0 >= 0 ? v[tr0] : Math.min(...finite);
    const amp = v[i] - base;
    events.push({ t: refinePeak(uni.t, v, i), amplitude: amp });
    if (tr0 >= 0 && i > tr0) opens.push(amp / ((uni.t[i] - uni.t[tr0]) / 1000));
    if (tr1 >= 0 && tr1 > i) closes.push((v[i] - v[tr1]) / ((uni.t[tr1] - uni.t[i]) / 1000));
  }

  const amps = events.map((e) => e.amplitude);
  const iti = events.slice(1).map((e, k) => e.t - events[k].t);
  const medIti = median(iti);
  const first3 = mean(amps.slice(0, 3));
  const last3 = mean(amps.slice(-3));
  let slope = 0;
  if (amps.length >= 3) {
    const xs = amps.map((_, k) => k);
    const mx = mean(xs);
    const my = mean(amps);
    const num = xs.reduce((a, x, k) => a + (x - mx) * (amps[k] - my), 0);
    const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
    slope = den ? num / den : 0;
  }
  const span = events.length >= 2 ? (events[events.length - 1].t - events[0].t) / 1000 : 0;

  const features: TapFeatures = {
    tapCount: events.length,
    rateHz: span > 0 ? (events.length - 1) / span : 0,
    meanAmplitude: amps.length ? mean(amps) : 0,
    amplitudeCV: amps.length > 1 ? std(amps) / mean(amps) : 0,
    decrementSlopePct: first3 > 0 ? (slope / first3) * 100 : 0,
    decrementRatio: first3 > 0 ? last3 / first3 : 1,
    itiMeanMs: iti.length ? mean(iti) : 0,
    itiCV: iti.length > 1 ? std(iti) / mean(iti) : 0,
    hesitations: iti.filter((d) => d > 2 * medIti).length,
    openSpeed: opens.length ? mean(opens) : 0,
    closeSpeed: closes.length ? mean(closes) : 0,
    extraneousMotion: extraneousMotion(rec.frames, raw.scale),
  };
  return { task: rec.task, quality: assessQuality(rec.frames, events.length), features, events, series: downsample(uni.t, v) };
}

/**
 * Involuntary-movement proxy (e.g. chorea in Huntington's): mean speed of the ring and
 * little fingertips relative to the wrist, in hand sizes per second.
 */
export function extraneousMotion(frames: Frame[], scale: number): number {
  const speeds: number[] = [];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1].hand;
    const b = frames[i].hand;
    if (!a || !b || !(scale > 0)) continue;
    const dt = (frames[i].t - frames[i - 1].t) / 1000;
    if (dt <= 0 || dt > 0.1) continue;
    for (const tip of [LM.RING_TIP, LM.PINKY_TIP]) {
      const ra = { x: a.landmarks[tip].x - a.landmarks[LM.WRIST].x, y: a.landmarks[tip].y - a.landmarks[LM.WRIST].y, z: 0 };
      const rb = { x: b.landmarks[tip].x - b.landmarks[LM.WRIST].x, y: b.landmarks[tip].y - b.landmarks[LM.WRIST].y, z: 0 };
      speeds.push(dist(ra as Pt, rb as Pt) / scale / dt);
    }
  }
  return speeds.length ? median(speeds) : 0;
}

function analyzeTremor(rec: Recording): Analysis {
  const fps = estimateFps(rec.frames) || rec.fps;
  const scale = handScale(rec.frames);
  const t = rec.frames.map((f) => f.t);
  const xs = rec.frames.map((f) => (f.hand ? f.hand.landmarks[LM.MIDDLE_MCP].x / scale : NaN));
  const ys = rec.frames.map((f) => (f.hand ? f.hand.landmarks[LM.MIDDLE_MCP].y / scale : NaN));
  const ux = resampleUniform(t, xs, fps, 250);
  const uy = resampleUniform(t, ys, fps, 250);
  const fill = (v: number[]) => {
    const m = mean(v.filter(Number.isFinite));
    return v.map((x) => (Number.isFinite(x) ? x : m));
  };
  const px = welch(fill(ux.v), fps);
  const py = welch(fill(uy.v), fps);
  const p = px.p.map((a, i) => a + (py.p[i] ?? 0));
  const f = px.f;
  let peakHz = 0;
  let peakP = -1;
  let band = 0;
  let rest = 0;
  f.forEach((hz, i) => {
    if (hz >= 3 && hz <= 12) {
      band += p[i];
      if (p[i] > peakP) {
        peakP = p[i];
        peakHz = hz;
      }
      if (hz >= 4 && hz <= 6.5) rest += p[i];
    }
  });
  const features: TremorFeatures = { peakHz, bandPower: band, restBandShare: band > 0 ? rest / band : 0 };
  return { task: rec.task, quality: assessQuality(rec.frames, null), features, events: [], series: downsample(ux.t, fill(ux.v)) };
}

export function analyze(rec: Recording): Analysis {
  switch (rec.task) {
    case "tap":
      return analyzeRepetitive(rec, tapExtractor);
    case "openclose":
      return analyzeRepetitive(rec, openCloseExtractor);
    case "pronation":
      return analyzeRepetitive(rec, pronationExtractor);
    case "tremor_rest":
    case "tremor_postural":
      return analyzeTremor(rec);
  }
}

/** Fast tap count for the live counter during a test (uses the same detector). */
export function liveTapCount(frames: Frame[]): number {
  if (frames.length < 10) return 0;
  const rec: Recording = { version: 1, task: "tap", hand: "right", fps: 30, durationMs: frames[frames.length - 1].t, frames };
  return analyzeRepetitive(rec, tapExtractor).events.length;
}

/** Live thumb-index distance (hand-size units) for the last frame, or null. */
export function liveDistance(frame: Frame, scaleHint?: number): number | null {
  if (!frame.hand) return null;
  const lm = frame.hand.landmarks;
  const s = scaleHint ?? dist(lm[LM.WRIST], lm[LM.MIDDLE_MCP]);
  return s > 0 ? tapExtractor(lm, s) : null;
}
