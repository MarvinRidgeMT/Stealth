import type { Frame, TremorFeatures } from "./types";
import { L } from "./signal";

export const TREMOR = { bandLo: 3, bandHi: 12, restLo: 4, restHi: 6, segmentSeconds: 4, minSamples: 16 } as const;

export const emptyTremorFeatures = (): TremorFeatures => ({ peakHz: 0, bandPower: 0, restBandShare: 0 });

/** Linear detrend (least squares) in place-copy. */
function detrend(y: number[]): number[] {
  const n = y.length;
  const mx = (n - 1) / 2;
  let my = 0;
  for (const v of y) my += v;
  my /= n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - mx) * (y[i] - my);
    den += (i - mx) * (i - mx);
  }
  const b = den ? num / den : 0;
  return y.map((v, i) => v - my - b * (i - mx));
}

/** Welch PSD: Hann window, segment length L = min(n, round(4 s * fs)), 50% overlap, linear detrend per segment, one-sided density. */
export function welch(y: number[], fs: number): { f: number[]; p: number[] } {
  const n = y.length;
  const segLen = Math.min(n, Math.round(TREMOR.segmentSeconds * fs));
  const step = Math.max(1, Math.floor(segLen / 2));
  const w = Array.from({ length: segLen }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (segLen - 1 || 1)));
  const wss = w.reduce((s, x) => s + x * x, 0) || 1;
  const nb = Math.floor(segLen / 2) + 1;
  const p = new Array<number>(nb).fill(0);
  let count = 0;
  for (let start = 0; start + segLen <= n; start += step) {
    const seg = detrend(y.slice(start, start + segLen)).map((v, i) => v * w[i]);
    for (let k = 0; k < nb; k++) {
      let re = 0;
      let im = 0;
      for (let i = 0; i < segLen; i++) {
        const ang = (-2 * Math.PI * k * i) / segLen;
        re += seg[i] * Math.cos(ang);
        im += seg[i] * Math.sin(ang);
      }
      let pk = (re * re + im * im) / (fs * wss);
      if (k > 0 && !(segLen % 2 === 0 && k === nb - 1)) pk *= 2;
      p[k] += pk;
    }
    count++;
  }
  const f = Array.from({ length: nb }, (_, k) => (k * fs) / segLen);
  return { f, p: count ? p.map((x) => x / count) : p };
}

/** Landmarks whose x and y spectra are summed for tremor: index tip (8) and wrist (0). */
export const TREMOR_LANDMARKS = [L.INDEX_TIP, L.WRIST] as const;

/**
 * Tremor features (rest or postural). For each of index tip (8) and wrist (0), x/scale and y/scale are resampled
 * onto a uniform grid at the measured fps, Welch PSD per axis (linear detrend per segment), and the four PSDs summed.
 */
export function tremorAnalysis(frames: Frame[], scale: number, fps: number): { features: TremorFeatures; series: { t: number[]; v: number[] } } {
  const valid = frames.filter((f) => f.hand && f.hand.landmarks.length >= 21);
  const out = emptyTremorFeatures();
  if (valid.length < TREMOR.minSamples || !(scale > 0) || !(fps > 0)) return { features: out, series: { t: [], v: [] } };
  // resample onto a uniform grid at fs = measured fps, linear interpolation between valid samples
  const t0 = valid[0].t;
  const t1 = valid[valid.length - 1].t;
  const dt = 1000 / fps;
  const nl = TREMOR_LANDMARKS.length;
  const gx: number[][] = TREMOR_LANDMARKS.map(() => []);
  const gy: number[][] = TREMOR_LANDMARKS.map(() => []);
  const gt: number[] = [];
  let j = 0;
  for (let t = t0; t <= t1 + 1e-9; t += dt) {
    while (j < valid.length - 2 && valid[j + 1].t < t) j++;
    const a = valid[j];
    const b = valid[Math.min(j + 1, valid.length - 1)];
    const u = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
    gt.push(t);
    for (let q = 0; q < nl; q++) {
      const pa = a.hand!.landmarks[TREMOR_LANDMARKS[q]];
      const pb = b.hand!.landmarks[TREMOR_LANDMARKS[q]];
      gx[q].push((pa.x + (pb.x - pa.x) * u) / scale);
      gy[q].push((pa.y + (pb.y - pa.y) * u) / scale);
    }
  }
  if (gt.length < TREMOR.minSamples) return { features: out, series: { t: [], v: [] } };
  const spectra = [...gx, ...gy].map((g) => welch(g, fps));
  const f = spectra[0].f;
  const P = f.map((_, k) => spectra.reduce((acc, sp) => acc + sp.p[k], 0));
  const hi = Math.min(TREMOR.bandHi, fps / 2);
  let best = -1;
  let band = 0;
  let rest = 0;
  const df = f.length > 1 ? f[1] - f[0] : 0;
  for (let k = 0; k < f.length; k++) {
    const fk = f[k];
    if (fk < TREMOR.bandLo || fk > hi) continue;
    band += P[k] * df;
    if (fk >= TREMOR.restLo && fk <= TREMOR.restHi) rest += P[k] * df;
    if (best < 0 || P[k] > P[best]) best = k;
  }
  out.peakHz = best >= 0 ? f[best] : 0;
  out.bandPower = band;
  out.restBandShare = band > 0 ? rest / band : 0;
  return { features: out, series: { t: gt, v: detrend(gx[0]) } };
}
