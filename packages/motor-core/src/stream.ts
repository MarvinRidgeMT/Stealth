import type { Frame } from "./types";
import { dist2, median, percentile } from "./math";
import { OneEuroFilter } from "./oneEuro";
import { PeakDetector, prominenceThreshold } from "./peaks";
import { L, MAX_GAP_MS, tapDistance } from "./signal";

export const STREAM_WINDOW = 300; // most recent filtered samples used for the p5-p95 range

/**
 * Live tap counter for the browser. Same One-Euro filter and PeakDetector as analyze(), but the
 * hand scale is the running median and the prominence threshold uses the p5-p95 range of the most
 * recent STREAM_WINDOW filtered samples. Short gaps (<= MAX_GAP_MS) are bridged, longer gaps
 * start a new segment.
 */
export class TapStream {
  private readonly oe = new OneEuroFilter();
  private readonly det = new PeakDetector();
  private scales: number[] = [];
  private recent: number[] = [];
  private lastValidT: number | null = null;
  private idx = 0;
  private count = 0;
  readonly fps: number;

  constructor(opts: { fps?: number } = {}) {
    this.fps = opts.fps ?? 30;
  }

  reset(): void {
    this.oe.reset();
    this.det.reset();
    this.scales = [];
    this.recent = [];
    this.lastValidT = null;
    this.idx = 0;
    this.count = 0;
  }

  get tapCount(): number {
    return this.count;
  }

  push(frame: Frame): { tapCount: number; distance: number | null } {
    const lm = frame.hand?.landmarks;
    if (!lm || lm.length < 21 || !Number.isFinite(frame.t)) return { tapCount: this.count, distance: null };
    if (this.lastValidT !== null && frame.t - this.lastValidT > MAX_GAP_MS) {
      this.oe.reset();
      this.det.resetSegment();
    }
    if (this.lastValidT !== null && frame.t <= this.lastValidT) return { tapCount: this.count, distance: null };
    this.lastValidT = frame.t;
    const sc = dist2(lm[L.WRIST], lm[L.MIDDLE_MCP]);
    if (sc > 0) {
      this.scales.push(sc);
      if (this.scales.length > STREAM_WINDOW) this.scales.shift();
    }
    const scale = this.scales.length ? median(this.scales) : 0;
    if (!(scale > 0)) return { tapCount: this.count, distance: null };
    const v = this.oe.filter(tapDistance(lm) / scale, frame.t);
    this.recent.push(v);
    if (this.recent.length > STREAM_WINDOW) this.recent.shift();
    const thr = prominenceThreshold(percentile(this.recent, 0.05), percentile(this.recent, 0.95));
    if (this.det.push(frame.t, v, this.idx++, thr)) this.count++;
    return { tapCount: this.count, distance: v };
  }
}
