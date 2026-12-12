import type { Frame, Pt, Task } from "./types";
import { dist2, median, percentile } from "./math";
import { OneEuroFilter } from "./oneEuro";
import { PeakDetector, PROMINENCE_FRACTION, MIN_PROMINENCE } from "./peaks";
import { L, MAX_GAP_MS, tapDistance } from "./signal";
import { openCloseDistance, PRONATION, rollAngle, wrapPi } from "./movement";
import { STREAM_WINDOW } from "./stream";

/**
 * Live cycle counter for tap, open-close and pronation (TapStream generalized; TapStream itself is unchanged).
 * Same One-Euro filter, PeakDetector and rolling p5-p95 threshold as TapStream. For pronation the value is the
 * roll angle in radians, unwrapped frame to frame (sign flipped for a "Left" hand label), not divided by scale,
 * with a 10 degree prominence floor; `value` is reported in degrees.
 */
export class CycleStream {
  private readonly oe = new OneEuroFilter();
  private readonly det = new PeakDetector();
  private scales: number[] = [];
  private recent: number[] = [];
  private lastValidT: number | null = null;
  private prevAngle: number | null = null;
  private angleAcc = 0;
  private idx = 0;
  private n = 0;
  readonly task: Task;
  readonly fps: number;

  constructor(opts: { task?: Task; fps?: number } = {}) {
    this.task = opts.task ?? "tap";
    this.fps = opts.fps ?? 30;
  }

  reset(): void {
    this.oe.reset();
    this.det.reset();
    this.scales = [];
    this.recent = [];
    this.lastValidT = null;
    this.prevAngle = null;
    this.angleAcc = 0;
    this.idx = 0;
    this.n = 0;
  }

  get count(): number {
    return this.n;
  }

  private raw(lm: Pt[], scale: number, handedness: string): number {
    if (this.task === "pronation") {
      const r = (handedness === "Left" ? -1 : 1) * rollAngle(lm);
      if (!Number.isFinite(r)) return NaN;
      this.angleAcc = this.prevAngle === null ? r : this.angleAcc + wrapPi(r - this.prevAngle);
      this.prevAngle = r;
      return this.angleAcc;
    }
    const d = this.task === "openclose" ? openCloseDistance(lm) : tapDistance(lm);
    return d / scale;
  }

  push(frame: Frame): { count: number; value: number | null } {
    const lm = frame.hand?.landmarks;
    if (!lm || lm.length < 21 || !Number.isFinite(frame.t)) return { count: this.n, value: null };
    if (this.lastValidT !== null && frame.t - this.lastValidT > MAX_GAP_MS) {
      this.oe.reset();
      this.det.resetSegment();
    }
    if (this.lastValidT !== null && frame.t <= this.lastValidT) return { count: this.n, value: null };
    this.lastValidT = frame.t;
    const sc = dist2(lm[L.WRIST], lm[L.MIDDLE_MCP]);
    if (sc > 0) {
      this.scales.push(sc);
      if (this.scales.length > STREAM_WINDOW) this.scales.shift();
    }
    const scale = this.scales.length ? median(this.scales) : 0;
    if (!(scale > 0)) return { count: this.n, value: null };
    const x = this.raw(lm, scale, frame.hand!.handedness);
    if (!Number.isFinite(x)) return { count: this.n, value: null };
    const v = this.oe.filter(x, frame.t);
    this.recent.push(v);
    if (this.recent.length > STREAM_WINDOW) this.recent.shift();
    const floor = this.task === "pronation" ? (PRONATION.minProminenceDeg * Math.PI) / 180 : MIN_PROMINENCE;
    const thr = Math.max(PROMINENCE_FRACTION * (percentile(this.recent, 0.95) - percentile(this.recent, 0.05)), floor);
    if (this.det.push(frame.t, v, this.idx++, thr)) this.n++;
    return { count: this.n, value: this.task === "pronation" ? (v * 180) / Math.PI : v };
  }
}
