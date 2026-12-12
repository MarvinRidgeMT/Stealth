import type { Frame, Pt, Recording, SynthOpts, Task } from "./types";
import { mulberry32 } from "./math";
import { FRAME_WIDTH_PX } from "./signal";

/**
 * Canonical right hand in hand-scale units: wrist at origin, fingers pointing up (-y),
 * wrist(0) to middle-MCP(9) distance exactly 1. Thumb tip (4), index joints (6, 7, 8)
 * and thumb IP (3) are overwritten per frame by the tap pose.
 */
const TEMPLATE: [number, number][] = [
  [0, 0], // 0 wrist
  [-0.35, -0.25], [-0.6, -0.5], [-0.72, -0.78], [-0.82, -1.0], // 1-4 thumb
  [-0.3, -0.95], [-0.33, -1.35], [-0.35, -1.6], [-0.36, -1.8], // 5-8 index
  [0, -1], [0, -1.45], [0, -1.72], [0, -1.95], // 9-12 middle
  [0.24, -0.95], [0.26, -1.36], [0.27, -1.6], [0.28, -1.8], // 13-16 ring
  [0.45, -0.85], [0.5, -1.15], [0.52, -1.35], [0.54, -1.52], // 17-20 pinky
];
const CONTACT: [number, number] = [-0.6, -1.25]; // where thumb tip meets index tip
const TAP_DIR: [number, number] = (() => {
  const d = [0.3, -0.95];
  const n = Math.hypot(d[0], d[1]);
  return [d[0] / n, d[1] / n] as [number, number];
})();
export const CLOSED_APERTURE = 0.05; // hand scales between thumb and index tip when "closed"

const r5 = (x: number) => Math.round(x * 1e5) / 1e5;

function gaussian(rand: () => number): number {
  let u = 0;
  while (u === 0) u = rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const isTremor = (t: Task) => t === "tremor_rest" || t === "tremor_postural";

/** Pronation-supination synth range: 120 degrees peak-to-peak at amplitude 1 (-60 .. +60 about palm-to-camera). */
export const PRONATION_RANGE_RAD = (2 * Math.PI) / 3;

// Open-close: each finger joint moves from its open template position toward a fist position
// mcp + k*(palmCenter - mcp) (k by joint), by openness o in [0, 1] (1 = open template).
const FINGERS: [number, number[]][] = [[1, [2, 3, 4]], [5, [6, 7, 8]], [9, [10, 11, 12]], [13, [14, 15, 16]], [17, [18, 19, 20]]];
const FIST_K = [0.3, 0.45, 0.6];
const PALM_CENTER: [number, number] = (() => {
  const ids = [0, 5, 9, 13, 17];
  return [ids.reduce((a, i) => a + TEMPLATE[i][0], 0) / 5, ids.reduce((a, i) => a + TEMPLATE[i][1], 0) / 5];
})();

function curl(local: [number, number][], o: number): [number, number, number][] {
  const out = local.map(([x, y]) => [x, y, -0.02 * Math.hypot(x, y)] as [number, number, number]);
  for (const [m, joints] of FINGERS) {
    const [mx, my] = local[m];
    joints.forEach((j, q) => {
      const fx = mx + FIST_K[q] * (PALM_CENTER[0] - mx);
      const fy = my + FIST_K[q] * (PALM_CENTER[1] - my);
      const x = fx + o * (local[j][0] - fx);
      const y = fy + o * (local[j][1] - fy);
      // curled fingers come toward the camera
      out[j] = [x, y, -0.02 * Math.hypot(x, y) - 0.25 * (1 - o)];
    });
  }
  return out;
}

/** Rotate the hand about the forearm axis (the template y axis through the wrist) by theta radians. */
function rotate(local: [number, number][], theta: number): [number, number, number][] {
  const c = Math.cos(theta);
  const sn = Math.sin(theta);
  return local.map(([x, y]) => [x * c, y, x * sn] as [number, number, number]);
}

/** Deterministic synthetic recording with known ground truth (label.taps = true peak-opening times). */
export function synthRecording(opts: SynthOpts = {}): Recording {
  const task = opts.task ?? "tap";
  const hand = opts.hand ?? "right";
  const fps = opts.fps ?? 30;
  const durationMs = opts.durationMs ?? 10000;
  const rateHz = opts.rateHz ?? 3;
  const amplitude = opts.amplitude ?? 1.0;
  const dec = opts.decrementPerTap ?? 0;
  const jitter = Math.min(1, Math.max(0, opts.itiJitter ?? 0));
  const scalePx = opts.handScalePx ?? 120;
  const coverage = Math.min(1, Math.max(0, opts.coverage ?? 1));
  const noise = opts.noise ?? 0.002;
  const tremorHz = opts.tremorHz ?? (task === "tremor_postural" ? 6 : 5);
  const rand = mulberry32(opts.seed ?? 1);
  const s = scalePx / FRAME_WIDTH_PX;
  const mirror = hand === "left" ? -1 : 1;

  // tap cycles: each cycle is a raised cosine from closed to open (peak at mid-cycle) and back
  type Cycle = { start: number; iti: number; amp: number };
  const cycles: Cycle[] = [];
  if (!isTremor(task) && rateHz > 0) {
    const base = 1000 / rateHz;
    let start = 0;
    for (let k = 0; start < durationMs; k++) {
      const iti = base * (1 + jitter * (2 * rand() - 1));
      cycles.push({ start, iti, amp: amplitude * Math.max(0.1, 1 - dec * k) });
      start += iti;
    }
  }
  const taps = cycles.filter((c) => c.start + c.iti / 2 <= durationMs - c.iti / 4).map((c) => r5(c.start + c.iti / 2));

  const n = Math.max(0, Math.ceil((durationMs * fps) / 1000 - 1e-9));
  // missing frames: half in contiguous ~0.4 s gaps, the rest random single frames
  const drop = new Uint8Array(n);
  const missing = Math.round((1 - coverage) * n);
  let dropped = 0;
  const gapLen = Math.max(1, Math.round(0.4 * fps));
  for (let tries = 0; dropped < Math.floor(missing / 2) && tries < 10000; tries++) {
    const st = Math.floor(rand() * n);
    for (let i = st; i < Math.min(n, st + gapLen) && dropped < Math.floor(missing / 2); i++) if (!drop[i]) { drop[i] = 1; dropped++; }
  }
  for (let tries = 0; dropped < missing && tries < 100000; tries++) {
    const i = Math.floor(rand() * n);
    if (!drop[i]) { drop[i] = 1; dropped++; }
  }
  if (dropped < missing) for (let i = 0; i < n && dropped < missing; i++) if (!drop[i]) { drop[i] = 1; dropped++; }

  const frames: Frame[] = [];
  let ci = 0;
  for (let i = 0; i < n; i++) {
    const t = (i * 1000) / fps;
    // draw noise for every frame (even dropped) so the noise stream does not depend on coverage
    const nz = Array.from({ length: 21 * 3 }, () => gaussian(rand) * noise);
    let aperture = 0.3;
    if (cycles.length) {
      while (ci < cycles.length - 1 && t >= cycles[ci].start + cycles[ci].iti) ci++;
      const c = cycles[ci];
      const ph = Math.min(1, Math.max(0, (t - c.start) / c.iti));
      aperture = CLOSED_APERTURE + c.amp * 0.5 * (1 - Math.cos(2 * Math.PI * ph));
    }
    if (drop[i]) { frames.push({ t: r5(t) }); continue; }
    const ts = t / 1000;
    let ox = 0.5 + 0.004 * Math.sin(2 * Math.PI * 0.25 * ts);
    let oy = 0.72 + 0.003 * Math.sin(2 * Math.PI * 0.4 * ts);
    if (isTremor(task)) {
      // tremor displacement: 0.05 hand scales (x) and 0.03 (y) at amplitude 1, tremorHz 0 = still
      ox += 0.05 * amplitude * s * Math.sin(2 * Math.PI * tremorHz * ts);
      oy += 0.03 * amplitude * s * Math.sin(2 * Math.PI * tremorHz * ts + 0.7);
    }
    const local = TEMPLATE.map(([x, y]) => [x, y] as [number, number]);
    let landmarks: Pt[];
    if (task === "openclose" || task === "pronation") {
      // phase within the current cycle: 0 at cycle start (closed / pronated), 1 at mid-cycle (open / supinated)
      let raised = 1;
      let amp = 1;
      if (cycles.length) {
        const c = cycles[ci];
        const ph = Math.min(1, Math.max(0, (t - c.start) / c.iti));
        raised = 0.5 * (1 - Math.cos(2 * Math.PI * ph));
        amp = c.amp;
      } else if (task === "pronation") raised = 0.5;
      const pts3 = task === "openclose" ? curl(local, Math.min(1, amp * raised)) : rotate(local, amp * PRONATION_RANGE_RAD * (raised - 0.5));
      landmarks = pts3.map(([x, y, z], j) => ({
        x: r5(ox + mirror * x * s + nz[j * 3]),
        y: r5(oy + y * s + nz[j * 3 + 1]),
        z: r5(z * s + nz[j * 3 + 2]),
      }));
    } else {
      const thumbTip: [number, number] = [CONTACT[0] - (aperture / 2) * TAP_DIR[0], CONTACT[1] - (aperture / 2) * TAP_DIR[1]];
      const indexTip: [number, number] = [CONTACT[0] + (aperture / 2) * TAP_DIR[0], CONTACT[1] + (aperture / 2) * TAP_DIR[1]];
      local[4] = thumbTip;
      local[3] = [(local[2][0] + thumbTip[0]) / 2, (local[2][1] + thumbTip[1]) / 2];
      local[8] = indexTip;
      const mcp = local[5];
      local[6] = [mcp[0] + 0.45 * (indexTip[0] - mcp[0]), mcp[1] + 0.45 * (indexTip[1] - mcp[1])];
      local[7] = [mcp[0] + 0.75 * (indexTip[0] - mcp[0]), mcp[1] + 0.75 * (indexTip[1] - mcp[1])];
      landmarks = local.map(([x, y], j) => ({
        x: r5(ox + mirror * x * s + nz[j * 3]),
        y: r5(oy + y * s + nz[j * 3 + 1]),
        z: r5(-0.02 * Math.hypot(x, y) * s + nz[j * 3 + 2]),
      }));
    }
    frames.push({ t: r5(t), hand: { landmarks, handedness: hand === "left" ? "Left" : "Right", score: 0.95 } });
  }

  const condition: "normal" | "slowed" | "small" | "irregular" =
    jitter >= 0.2 ? "irregular" : rateHz < 2 || dec >= 0.015 ? "slowed" : amplitude < 0.6 ? "small" : "normal";
  return {
    version: 1,
    task,
    hand,
    fps,
    durationMs,
    frames,
    label: isTremor(task) ? { condition } : { taps, condition },
  };
}
