// Voice "pa-ta-ka" (diadochokinesis) syllable-rate analysis. Pure TS, browser-safe.
// Audio never leaves the browser; only VoiceFeatures and onset times are uploaded.
import type { Quality, VoiceFeatures } from "./types";
import { cv, mean, median, mulberry32, percentile } from "./math";

export type VoiceAnalysis = { quality: Quality; features: VoiceFeatures; events: number[] };
export type SynthVoiceOpts = {
  rateHz: number; // syllables per second at the start (0 = no speech, only background noise)
  durationMs: number;
  sampleRate: number;
  seed?: number;
  noise?: number; // background Gaussian noise std (full scale = 1), default 0.002
  rateEndHz?: number; // syllable rate at the end (linear change); default = rateHz
};

export const VOICE = {
  sampleRate: 16000,
  frameMs: 25, // analysis window
  hopMs: 10, // frame step -> 100 frames per second
  fftSize: 512,
  minGapMs: 60, // two onsets closer than this are one syllable (the stronger one is kept)
  peakHalfWidth: 2, // onset must be the local maximum within +/- 2 frames (20 ms)
  localWindow: 25, // +/- 25 frames (250 ms) for the local median of the onset function
  localMedianK: 1.5,
  globalFrac: 0.1, // plus 10% of the p99 of the onset function
  gateLookahead: 5, // frames (50 ms) after an onset in which the energy must pass the gate
  gateFrac: 0.3, // gate = noise floor + 30% of the (dB) distance from noise floor to speech level
  minGateDb: 6, // ... but at least 6 dB above the noise floor
  noisePct: 0.1, // noise floor = p10 of frame RMS
  levelPct: 0.95, // speech level = p95 of frame RMS
  minLevel: 1e-3, // -60 dBFS: quieter than this is "no voice"
  minSnrDb: 10, // speech level must be >= 10 dB above the noise floor
  minSyllables: 5,
  minDurationMs: 2000,
  maxEvents: 600,
} as const;

const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-9));

/**
 * Resample to 16 kHz. Higher rates: box-filter average over each output sample's input span (anti-alias)
 * then pick; lower rates: linear interpolation. 16 kHz input is copied.
 */
export function resampleTo16k(x: Float32Array, sampleRate: number): Float32Array {
  const target = VOICE.sampleRate;
  if (sampleRate === target) return new Float32Array(x);
  if (!(sampleRate > 0) || x.length === 0) return new Float32Array(0);
  const r = sampleRate / target;
  const n = Math.max(0, Math.round((x.length * target) / sampleRate));
  const out = new Float32Array(n);
  if (r > 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, Math.floor(i * r - r / 2 + 0.5));
      const b = Math.min(x.length, Math.floor(i * r + r / 2 + 0.5));
      let s = 0;
      for (let k = a; k < b; k++) s += x[k];
      out[i] = b > a ? s / (b - a) : 0;
    }
  } else {
    for (let i = 0; i < n; i++) {
      const p = i * r;
      const k = Math.floor(p);
      const u = p - k;
      const a = x[Math.min(k, x.length - 1)];
      const b = x[Math.min(k + 1, x.length - 1)];
      out[i] = a + (b - a) * u;
    }
  }
  return out;
}

/** In-place iterative radix-2 FFT (re, im of length power of 2). */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const ai = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k + len / 2] = re[i + k] - ar;
        im[i + k + len / 2] = im[i + k] - ai;
        re[i + k] += ar;
        im[i + k] += ai;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

function emptyVoice(): VoiceFeatures {
  return { syllables: 0, rateHz: 0, intervalCV: 0, rateChange: 0 };
}

function quality(fps: number, coverage: number, reasons: string[]): Quality {
  const r = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
  return { fps: r(fps, 2), coverage: r(Math.min(1, Math.max(0, coverage)), 4), handScalePx: 0, ok: reasons.length === 0, reasons };
}

const NO_SOUND = "No sound was recorded. Allow the microphone and try again.";
const NOT_HEARD = "We could not hear your voice. Check your microphone, move a little closer and speak louder.";
const TOO_SHORT = "The recording was too short. Keep saying \"pa-ta-ka\" for the whole time.";
const tooFew = (n: number) =>
  `Only ${n} syllable${n === 1 ? " was" : "s were"} heard. Say "pa-ta-ka" over and over, as fast and clearly as you can.`;

/**
 * Syllable (pa-ta-ka) analysis. Steps: resample to 16 kHz; 25 ms Hann frames every 10 ms; frame RMS and
 * log-magnitude spectral flux; onset function = flux; peaks that are local maxima (+/- 20 ms), above an adaptive
 * threshold (1.5 x local median + 10% of p99) and followed within 50 ms by energy above a gate set from the noise
 * floor; onsets closer than 60 ms are merged (stronger kept).
 */
export function analyzeVoice(pcm: Float32Array, sampleRate: number): VoiceAnalysis {
  const fps = 1000 / VOICE.hopMs;
  if (!(sampleRate > 0) || !Number.isFinite(sampleRate) || pcm.length === 0)
    return { quality: quality(0, 0, [NO_SOUND]), features: emptyVoice(), events: [] };
  const x = resampleTo16k(pcm, sampleRate);
  const sr = VOICE.sampleRate;
  const win = Math.round((VOICE.frameMs * sr) / 1000);
  const hop = Math.round((VOICE.hopMs * sr) / 1000);
  const durationMs = (x.length / sr) * 1000;
  const nFrames = x.length >= win ? Math.floor((x.length - win) / hop) + 1 : 0;
  if (nFrames < 3) return { quality: quality(fps, 0, [TOO_SHORT]), features: emptyVoice(), events: [] };

  const hann = new Float64Array(win);
  for (let i = 0; i < win; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (win - 1));
  const N = VOICE.fftSize;
  const nb = N / 2 + 1;
  const rms = new Float64Array(nFrames);
  const flux = new Float64Array(nFrames);
  let prev: Float64Array | null = null;
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let k = 0; k < nFrames; k++) {
    re.fill(0);
    im.fill(0);
    let e = 0;
    for (let i = 0; i < win; i++) {
      const v = x[k * hop + i];
      if (!Number.isFinite(v)) continue;
      e += v * v;
      re[i] = v * hann[i];
    }
    rms[k] = Math.sqrt(e / win);
    fft(re, im);
    const mag = new Float64Array(nb);
    for (let b = 0; b < nb; b++) mag[b] = Math.log1p(10 * Math.hypot(re[b], im[b]));
    if (prev) {
      let s = 0;
      for (let b = 0; b < nb; b++) s += Math.max(0, mag[b] - prev[b]);
      flux[k] = s / nb;
    }
    prev = mag;
  }

  const rmsArr = Array.from(rms);
  const noise = Math.max(percentile(rmsArr, VOICE.noisePct), 1e-6);
  const level = percentile(rmsArr, VOICE.levelPct);
  const noiseDb = db(noise);
  const levelDb = db(level);
  const reasons: string[] = [];
  if (durationMs < VOICE.minDurationMs) reasons.push(TOO_SHORT);
  const hasVoice = level >= VOICE.minLevel && levelDb - noiseDb >= VOICE.minSnrDb;
  const gateDb = noiseDb + Math.max(VOICE.minGateDb, VOICE.gateFrac * (levelDb - noiseDb));
  const voiced = rmsArr.filter((v) => db(v) >= gateDb).length;
  if (!hasVoice) {
    reasons.push(NOT_HEARD);
    return { quality: quality(fps, 0, reasons), features: emptyVoice(), events: [] };
  }

  const d = Array.from(flux);
  const global = VOICE.globalFrac * percentile(d, 0.99);
  const onsets: { k: number; v: number }[] = [];
  const minGapFrames = VOICE.minGapMs / VOICE.hopMs;
  for (let k = 1; k < nFrames; k++) {
    const v = d[k];
    if (!(v > 0)) continue;
    let isMax = true;
    for (let q = Math.max(0, k - VOICE.peakHalfWidth); q <= Math.min(nFrames - 1, k + VOICE.peakHalfWidth); q++) {
      if (d[q] > v || (d[q] === v && q < k)) { isMax = false; break; }
    }
    if (!isMax) continue;
    const loc = median(d.slice(Math.max(0, k - VOICE.localWindow), Math.min(nFrames, k + VOICE.localWindow + 1)));
    if (v < VOICE.localMedianK * loc + global) continue;
    let gated = false;
    for (let q = k; q <= Math.min(nFrames - 1, k + VOICE.gateLookahead); q++) if (db(rms[q]) >= gateDb) { gated = true; break; }
    if (!gated) continue;
    const last = onsets[onsets.length - 1];
    if (last && k - last.k < minGapFrames) {
      if (v > last.v) onsets[onsets.length - 1] = { k, v };
      continue;
    }
    onsets.push({ k, v });
  }

  const events = onsets.map((o) => o.k * VOICE.hopMs).slice(0, VOICE.maxEvents);
  const features = emptyVoice();
  features.syllables = onsets.length;
  const ivs = events.slice(1).map((t, i) => t - events[i]);
  if (ivs.length > 0) {
    features.rateHz = (events.length - 1) / ((events[events.length - 1] - events[0]) / 1000);
    features.intervalCV = cv(ivs);
    // rate change: intervals starting in the second half (by time) vs the first half
    const mid = (events[0] + events[events.length - 1]) / 2;
    const first = ivs.filter((_, i) => events[i] < mid);
    const second = ivs.filter((_, i) => events[i] >= mid);
    if (first.length >= 2 && second.length >= 2) features.rateChange = mean(first) / mean(second) - 1;
  }
  if (features.syllables < VOICE.minSyllables) reasons.push(tooFew(features.syllables));
  return { quality: quality(fps, voiced / nFrames, reasons), features, events };
}

function gaussian(rand: () => number): number {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/**
 * Synthetic "pa-ta-ka": each syllable = 12 ms decaying noise burst (plosive) + a vowel (harmonics of f0 110-140 Hz,
 * 8 ms attack, 40 ms exponential decay, length min(140 ms, 0.65 x interval)). First onset at 50 ms; intervals
 * 1/rate x (1 +/- 5% jitter), rate moving linearly from rateHz to rateEndHz; onsets stop 60 ms before the end.
 * Labeled "Synthetic demo data" wherever shown.
 */
export function synthVoice(opts: SynthVoiceOpts): Float32Array {
  const sr = opts.sampleRate;
  const n = Math.max(0, Math.round((opts.durationMs * sr) / 1000));
  const out = new Float32Array(n);
  const rand = mulberry32(opts.seed ?? 1);
  const noise = opts.noise ?? 0.002;
  for (let i = 0; i < n; i++) out[i] = gaussian(rand) * noise;
  const r0 = opts.rateHz;
  const r1 = opts.rateEndHz ?? r0;
  if (!(r0 > 0) || !(sr > 0)) return out;
  let t = 50;
  while (t < opts.durationMs - 60) {
    const rate = r0 + (r1 - r0) * (t / opts.durationMs);
    const iv = (1000 / Math.max(rate, 0.1)) * (1 + 0.05 * (2 * rand() - 1));
    const f0 = 110 + 30 * rand();
    const s0 = Math.round((t * sr) / 1000);
    const burst = Math.round(0.012 * sr);
    for (let i = 0; i < burst && s0 + i < n; i++) out[s0 + i] += 0.25 * gaussian(rand) * Math.exp(-i / (0.004 * sr));
    const vStart = s0 + burst;
    const vLen = Math.round((Math.min(140, 0.65 * iv) * sr) / 1000);
    const attack = 0.008 * sr;
    for (let i = 0; i < vLen && vStart + i < n; i++) {
      const tt = i / sr;
      const env = Math.min(1, i / attack) * Math.exp(-tt / 0.04);
      let v = 0;
      for (let h = 1; h <= 5; h++) v += Math.sin(2 * Math.PI * f0 * h * tt) / h;
      out[vStart + i] += 0.2 * env * v;
    }
    t += iv;
  }
  return out;
}
