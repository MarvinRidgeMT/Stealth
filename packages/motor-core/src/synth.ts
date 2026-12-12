import { LM, type Frame, type Pt, type Recording, type Task } from "./types";

export type SynthOpts = {
  task?: Task;
  rateHz?: number;
  durationS?: number;
  fps?: number;
  amplitude?: number; // peak thumb-index opening, in hand sizes
  decrement?: number; // 0..1 fraction lost from first to last tap
  itiJitter?: number; // SD of inter-tap interval as fraction of mean
  landmarkNoise?: number; // SD of landmark noise, in hand sizes
  dropout?: number; // probability a frame has no hand
  handScale?: number; // 1 = typical size in frame
  pauses?: number[]; // ms times at which a hesitation (hold) starts
  choreaAmp?: number; // random involuntary movement of ring/little fingers, hand sizes
  tremorHz?: number;
  tremorAmp?: number; // normalized image units
  hand?: "left" | "right";
  seed?: number;
};

/** Deterministic PRNG (mulberry32) so tests and benchmarks are reproducible. */
export function rng(seed: number) {
  let a = seed >>> 0 || 1;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () => {
    const u = Math.max(1e-12, next());
    const v = next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return { next, gauss };
}

// A neutral open hand (palm facing camera), in units of hand scale, wrist at origin, y up = negative.
const BASE: [number, number][] = [
  [0, 0], // 0 wrist
  [-0.35, -0.2], [-0.55, -0.45], [-0.65, -0.7], [-0.7, -0.95], // 1-4 thumb
  [-0.25, -0.9], [-0.28, -1.3], [-0.3, -1.55], [-0.32, -1.75], // 5-8 index
  [0, -1.0], [0, -1.45], [0, -1.72], [0, -1.95], // 9-12 middle
  [0.22, -0.92], [0.25, -1.32], [0.27, -1.57], [0.28, -1.78], // 13-16 ring
  [0.42, -0.8], [0.48, -1.1], [0.52, -1.3], [0.55, -1.48], // 17-20 pinky
];

type Seg = { start: number; end: number; kind: "cycle" | "hold"; amp: number };

export function synthRecording(opts: SynthOpts = {}): Recording {
  const o = {
    task: "tap" as Task,
    rateHz: 3,
    durationS: 10,
    fps: 30,
    amplitude: 0.9,
    decrement: 0,
    itiJitter: 0.03,
    landmarkNoise: 0.004,
    dropout: 0,
    handScale: 1,
    pauses: [] as number[],
    choreaAmp: 0,
    tremorHz: 0,
    tremorAmp: 0,
    hand: "right" as const,
    seed: 1,
    ...opts,
  };
  const r = rng(o.seed);
  const s = 0.18 * o.handScale; // hand size in normalized image units
  const wrist = { x: 0.5, y: 0.72 };
  const durMs = o.durationS * 1000;

  // Build the tapping timeline.
  const segs: Seg[] = [];
  const taps: number[] = [];
  if (o.task === "tap" || o.task === "openclose" || o.task === "pronation") {
    const baseI = 1000 / o.rateHz;
    const pauses = [...o.pauses].sort((a, b) => a - b);
    let t = 0;
    const plan: number[] = [];
    while (t < durMs) {
      const I = Math.max(0.4 * baseI, baseI * (1 + o.itiJitter * r.gauss()));
      plan.push(I);
      t += I;
    }
    const n = plan.length;
    t = 0;
    for (let k = 0; k < n && t < durMs; k++) {
      while (pauses.length && pauses[0] <= t) {
        pauses.shift();
        const hold = 3 * baseI;
        segs.push({ start: t, end: t + hold, kind: "hold", amp: 0 });
        t += hold;
      }
      const amp = o.amplitude * (1 - o.decrement * (n > 1 ? k / (n - 1) : 0));
      segs.push({ start: t, end: t + plan[k], kind: "cycle", amp });
      // a peak is only observable if there's at least one frame on each side of it
      const edge = 1.5 * (1000 / o.fps);
      if (t + plan[k] / 2 > edge && t + plan[k] / 2 < durMs - edge) taps.push(t + plan[k] / 2);
      t += plan[k];
    }
  }

  const opening = (tt: number): number => {
    const seg = segs.find((g) => tt >= g.start && tt < g.end);
    if (!seg || seg.kind === "hold") return 0;
    const ph = (tt - seg.start) / (seg.end - seg.start);
    return seg.amp * (1 - Math.cos(2 * Math.PI * ph)) / 2;
  };

  const frames: Frame[] = [];
  const nFrames = Math.floor((durMs * o.fps) / 1000);
  let choreaX = 0;
  let choreaY = 0;
  for (let i = 0; i < nFrames; i++) {
    const t = (i * 1000) / o.fps;
    if (r.next() < o.dropout) {
      frames.push({ t });
      continue;
    }
    const lm: Pt[] = BASE.map(([bx, by]) => ({ x: wrist.x + bx * s, y: wrist.y + by * s, z: 0 }));

    if (o.task === "tap") {
      const d = (0.05 + opening(t)) * s;
      const c = { x: (lm[LM.THUMB_TIP].x + lm[LM.INDEX_TIP].x) / 2, y: lm[LM.INDEX_TIP].y + 0.4 * s };
      lm[LM.THUMB_TIP] = { x: c.x - d / 2, y: c.y, z: 0 };
      lm[LM.INDEX_TIP] = { x: c.x + d / 2, y: c.y, z: 0 };
    } else if (o.task === "openclose") {
      const f = 0.45 + 0.55 * Math.min(1, opening(t) / Math.max(o.amplitude, 1e-6));
      for (const tip of [LM.THUMB_TIP, LM.INDEX_TIP, LM.MIDDLE_TIP, LM.RING_TIP, LM.PINKY_TIP]) {
        const b = BASE[tip];
        lm[tip] = { x: wrist.x + b[0] * s * f, y: wrist.y + (b[1] * f - 0.6 * (1 - f)) * s, z: 0 };
      }
    } else if (o.task === "pronation") {
      const ang = Math.PI * Math.min(1, opening(t) / Math.max(o.amplitude, 1e-6));
      for (let k = 0; k < lm.length; k++) {
        const b = BASE[k];
        lm[k] = { x: wrist.x + b[0] * s * Math.cos(ang), y: wrist.y + b[1] * s, z: b[0] * s * Math.sin(ang) };
      }
    }

    if (o.tremorHz > 0) {
      const dx = o.tremorAmp * Math.sin(2 * Math.PI * o.tremorHz * (t / 1000));
      const dy = 0.5 * o.tremorAmp * Math.sin(2 * Math.PI * o.tremorHz * (t / 1000) + 1);
      for (const p of lm) {
        p.x += dx;
        p.y += dy;
      }
    }
    if (o.choreaAmp > 0) {
      choreaX = 0.85 * choreaX + o.choreaAmp * r.gauss();
      choreaY = 0.85 * choreaY + o.choreaAmp * r.gauss();
      for (const tip of [LM.RING_TIP, LM.PINKY_TIP]) {
        lm[tip].x += choreaX * s;
        lm[tip].y += choreaY * s;
      }
    }
    for (const p of lm) {
      p.x += o.landmarkNoise * s * r.gauss();
      p.y += o.landmarkNoise * s * r.gauss();
      p.z += o.landmarkNoise * s * r.gauss();
    }
    if (o.hand === "left") for (const p of lm) p.x = 1 - p.x;
    frames.push({ t, hand: { landmarks: lm, handedness: o.hand === "left" ? "Left" : "Right", score: 0.95 } });
  }

  return {
    version: 1,
    task: o.task,
    hand: o.hand,
    fps: o.fps,
    durationMs: durMs,
    frames,
    label: { taps, synthetic: true },
  };
}
