import { LM, type Frame, type Pt } from "./types";

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function quantile(xs: number[], q: number): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

export function std(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}

/** Median wrist -> middle-finger knuckle distance: the per-take hand size used to normalize amplitudes. */
export function handScale(frames: Frame[]): number {
  const s = frames.filter((f) => f.hand).map((f) => dist(f.hand!.landmarks[LM.WRIST], f.hand!.landmarks[LM.MIDDLE_MCP]));
  return median(s);
}

/** Effective frame rate from timestamps (frames per second, counting all frames). */
export function estimateFps(frames: Frame[]): number {
  if (frames.length < 2) return 0;
  const dts: number[] = [];
  for (let i = 1; i < frames.length; i++) dts.push(frames[i].t - frames[i - 1].t);
  const dt = median(dts);
  return dt > 0 ? 1000 / dt : 0;
}

/**
 * Turn per-frame values (NaN where the hand was missing) into a uniform series.
 * Gaps up to `maxGapMs` are linearly interpolated; longer gaps stay NaN.
 */
export function resampleUniform(t: number[], v: number[], fps: number, maxGapMs = 100): { t: number[]; v: number[] } {
  const pts = t.map((ti, i) => [ti, v[i]] as const).filter(([, vi]) => Number.isFinite(vi));
  if (pts.length < 2 || fps <= 0) return { t: [], v: [] };
  const dt = 1000 / fps;
  const t0 = pts[0][0];
  const t1 = pts[pts.length - 1][0];
  const outT: number[] = [];
  const outV: number[] = [];
  let j = 0;
  for (let tt = t0; tt <= t1 + 1e-9; tt += dt) {
    while (j < pts.length - 2 && pts[j + 1][0] < tt) j++;
    const [ta, va] = pts[j];
    const [tb, vb] = pts[j + 1];
    outT.push(tt);
    if (tb - ta > maxGapMs && tt > ta && tt < tb) outV.push(NaN);
    else {
      const w = tb === ta ? 0 : (tt - ta) / (tb - ta);
      outV.push(va + (vb - va) * Math.min(1, Math.max(0, w)));
    }
  }
  return { t: outT, v: outV };
}

/** One-Euro filter (Casiez et al. 2012): low lag smoothing that adapts to speed. */
export function oneEuro(v: number[], fps: number, minCutoff = 6, beta = 0.05, dCutoff = 1): number[] {
  const alpha = (cutoff: number) => {
    const te = 1 / fps;
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / te);
  };
  const out: number[] = [];
  let xPrev = NaN;
  let dxPrev = 0;
  for (const x of v) {
    if (!Number.isFinite(x)) {
      out.push(NaN);
      xPrev = NaN;
      continue;
    }
    if (!Number.isFinite(xPrev)) {
      out.push(x);
      xPrev = x;
      dxPrev = 0;
      continue;
    }
    const dx = (x - xPrev) * fps;
    const ad = alpha(dCutoff);
    const dxHat = ad * dx + (1 - ad) * dxPrev;
    const a = alpha(minCutoff + beta * Math.abs(dxHat));
    const xHat = a * x + (1 - a) * xPrev;
    out.push(xHat);
    xPrev = xHat;
    dxPrev = dxHat;
  }
  return out;
}

export type Peak = { i: number; prominence: number };

/** Local maxima with topographic prominence >= minProm, at least `minDist` samples apart (taller peaks win). */
export function findPeaks(v: number[], minProm: number, minDist: number): Peak[] {
  const cands: Peak[] = [];
  for (let i = 1; i < v.length - 1; i++) {
    if (!Number.isFinite(v[i])) continue;
    const l = v[i - 1];
    let r = v[i + 1];
    // plateau handling: treat flat tops as one peak at their first sample
    let k = i + 1;
    while (k < v.length && v[k] === v[i]) k++;
    r = k < v.length ? v[k] : -Infinity;
    if (!(v[i] > (Number.isFinite(l) ? l : -Infinity) && v[i] > r)) continue;
    let leftMin = v[i];
    for (let a = i - 1; a >= 0; a--) {
      if (!Number.isFinite(v[a])) break;
      if (v[a] > v[i]) break;
      leftMin = Math.min(leftMin, v[a]);
    }
    let rightMin = v[i];
    for (let b = i + 1; b < v.length; b++) {
      if (!Number.isFinite(v[b])) break;
      if (v[b] > v[i]) break;
      rightMin = Math.min(rightMin, v[b]);
    }
    const prom = v[i] - Math.max(leftMin, rightMin);
    if (prom >= minProm) cands.push({ i, prominence: prom });
  }
  // enforce min distance, keeping taller peaks
  const byHeight = [...cands].sort((a, b) => v[b.i] - v[a.i]);
  const kept: Peak[] = [];
  for (const p of byHeight) if (kept.every((q) => Math.abs(q.i - p.i) >= minDist)) kept.push(p);
  return kept.sort((a, b) => a.i - b.i);
}

/** Real FFT power spectrum via naive DFT (inputs are a few hundred samples). */
export function powerSpectrum(x: number[], fs: number): { f: number[]; p: number[] } {
  const n = x.length;
  const f: number[] = [];
  const p: number[] = [];
  for (let k = 1; k <= n / 2; k++) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < n; i++) {
      const ang = (2 * Math.PI * k * i) / n;
      re += x[i] * Math.cos(ang);
      im -= x[i] * Math.sin(ang);
    }
    f.push((k * fs) / n);
    p.push((re * re + im * im) / n);
  }
  return { f, p };
}

/** Welch PSD: Hann-windowed, 50% overlapping segments, averaged. */
export function welch(x: number[], fs: number, segLen = 128): { f: number[]; p: number[] } {
  const L = Math.min(segLen, x.length);
  const hann = Array.from({ length: L }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (L - 1)));
  let acc: number[] | null = null;
  let f: number[] = [];
  let count = 0;
  for (let s = 0; s + L <= x.length; s += Math.max(1, L >> 1)) {
    const seg = x.slice(s, s + L);
    const m = mean(seg);
    const w = seg.map((v, i) => (v - m) * hann[i]);
    const ps = powerSpectrum(w, fs);
    f = ps.f;
    acc = acc ? acc.map((a, i) => a + ps.p[i]) : ps.p.slice();
    count++;
  }
  return { f, p: acc ? acc.map((a) => a / count) : [] };
}
