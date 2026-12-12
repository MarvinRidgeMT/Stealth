import type { Frame, Pt } from "./types";
import { dist2, median } from "./math";
import { OneEuroFilter } from "./oneEuro";

export const MAX_GAP_MS = 100;
export const FRAME_WIDTH_PX = 640;
export const L = { WRIST: 0, THUMB_TIP: 4, INDEX_TIP: 8, MIDDLE_MCP: 9 } as const;

const hasHand = (f: Frame): boolean => !!f.hand && Array.isArray(f.hand.landmarks) && f.hand.landmarks.length >= 21;

export const sortedFrames = (frames: readonly Frame[]): Frame[] =>
  frames.filter((f) => Number.isFinite(f.t)).slice().sort((a, b) => a.t - b.t);

/** Median wrist(0)-to-middle-MCP(9) distance over frames with a hand, in normalized image units. 0 if none. */
export function handScale(frames: readonly Frame[]): number {
  const s: number[] = [];
  for (const f of frames) if (hasHand(f)) s.push(dist2(f.hand!.landmarks[L.WRIST], f.hand!.landmarks[L.MIDDLE_MCP]));
  return s.length ? median(s) : 0;
}

/** A contiguous run of samples with no gap longer than MAX_GAP_MS. */
export type Segment = { t: number[]; raw: number[]; f: number[] };

/**
 * Build segments of a per-frame scalar (value(frame) / scale), linearly interpolating
 * missing-hand runs whose bracketing valid samples are <= MAX_GAP_MS apart, splitting otherwise.
 * Each segment is then One-Euro filtered (filter reset per segment).
 */
export function buildSegments(frames: readonly Frame[], value: (lm: Pt[]) => number, scale: number): Segment[] {
  const segs: Segment[] = [];
  if (!(scale > 0)) return segs;
  let cur: { t: number[]; raw: number[] } | null = null;
  let pending: number[] = []; // timestamps of missing frames since last valid sample
  for (const fr of frames) {
    if (!hasHand(fr)) {
      if (cur) pending.push(fr.t);
      continue;
    }
    const v = value(fr.hand!.landmarks) / scale;
    if (!Number.isFinite(v)) {
      if (cur) pending.push(fr.t);
      continue;
    }
    if (cur && pending.length) {
      const t0 = cur.t[cur.t.length - 1];
      const v0 = cur.raw[cur.raw.length - 1];
      if (fr.t - t0 <= MAX_GAP_MS) {
        for (const tp of pending) {
          cur.t.push(tp);
          cur.raw.push(v0 + ((v - v0) * (tp - t0)) / (fr.t - t0));
        }
      } else {
        segs.push({ ...cur, f: [] });
        cur = null;
      }
    }
    pending = [];
    if (!cur) cur = { t: [], raw: [] };
    cur.t.push(fr.t);
    cur.raw.push(v);
  }
  if (cur) segs.push({ ...cur, f: [] });
  for (const s of segs) {
    const oe = new OneEuroFilter();
    s.f = s.raw.map((x, i) => oe.filter(x, s.t[i]));
  }
  return segs;
}

export const tapDistance = (lm: Pt[]): number => dist2(lm[L.THUMB_TIP], lm[L.INDEX_TIP]);

/** Pick at most maxPoints samples: indices round(i*(n-1)/(maxPoints-1)), i = 0..maxPoints-1. */
export function downsample(t: number[], v: number[], maxPoints = 600): { t: number[]; v: number[] } {
  const n = t.length;
  if (n <= maxPoints) return { t: [...t], v: [...v] };
  const ot: number[] = [];
  const ov: number[] = [];
  for (let i = 0; i < maxPoints; i++) {
    const k = Math.round((i * (n - 1)) / (maxPoints - 1));
    ot.push(t[k]);
    ov.push(v[k]);
  }
  return { t: ot, v: ov };
}
