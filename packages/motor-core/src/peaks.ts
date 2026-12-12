// Hysteresis peak detector shared by analyze() (offline) and TapStream (online),
// so both paths use identical rules.
export const MIN_SEPARATION_MS = 80;
export const PROMINENCE_FRACTION = 0.25; // of the p5-p95 range
export const MIN_PROMINENCE = 0.05; // hand scales; floor so a flat signal yields no taps

export type Peak = { t: number; v: number; idx: number; troughV: number; troughIdx: number };
type Pt = { t: number; v: number; idx: number };

export class PeakDetector {
  private trough: Pt | null = null;
  private cand: Pt | null = null;
  private lastPeakT = -Infinity;

  /** Forget trough/candidate (start of a new segment). Keeps the last peak time for separation. */
  resetSegment(): void {
    this.trough = null;
    this.cand = null;
  }

  reset(): void {
    this.resetSegment();
    this.lastPeakT = -Infinity;
  }

  /** Push one filtered sample. Returns a confirmed peak or null. `thr` is the prominence threshold. */
  push(t: number, v: number, idx: number, thr: number): Peak | null {
    if (this.trough === null || v < this.trough.v) {
      this.trough = { t, v, idx };
      this.cand = null;
      return null;
    }
    if (this.cand === null || v > this.cand.v) {
      this.cand = { t, v, idx };
      return null;
    }
    const c = this.cand;
    const tr = this.trough;
    if (c.v - v >= thr && c.v - tr.v >= thr) {
      // confirmed: signal fell by >= thr from a peak that rose >= thr above the trough
      this.trough = { t, v, idx };
      this.cand = null;
      if (c.t - this.lastPeakT < MIN_SEPARATION_MS) return null;
      this.lastPeakT = c.t;
      return { t: c.t, v: c.v, idx: c.idx, troughV: tr.v, troughIdx: tr.idx };
    }
    return null;
  }
}

export const prominenceThreshold = (p5: number, p95: number): number =>
  Math.max(PROMINENCE_FRACTION * (p95 - p5), MIN_PROMINENCE);
