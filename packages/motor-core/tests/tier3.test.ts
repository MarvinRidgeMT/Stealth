import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import {
  analyze, computeQuality, synthRecording, CycleStream, runBenchmark, rollAngle, openCloseDistance,
  MAX_SERIES_POINTS, SYNTHETIC_LABEL,
} from "../src/index";
import type { Recording, SynthOpts, TapFeatures, TremorFeatures, Task } from "../src/index";

const run = (o: SynthOpts) => {
  const rec = synthRecording(o);
  const a = analyze(rec);
  return { rec, a, f: a.features as TapFeatures };
};

describe("open-close", () => {
  it("2 Hz for 10 s -> 20 +/- 1 cycles at 30 fps, events near truth, quality ok", () => {
    const { a, f, rec } = run({ task: "openclose", rateHz: 2, seed: 4 });
    expect(Math.abs(f.tapCount - 20)).toBeLessThanOrEqual(1);
    expect(f.rateHz).toBeGreaterThan(1.8);
    expect(f.rateHz).toBeLessThan(2.2);
    expect(a.quality.ok).toBe(true);
    expect(a.hand).toBe("right");
    const truth = rec.label!.taps!;
    for (const e of a.events) expect(Math.min(...truth.map((t) => Math.abs(t - e.t)))).toBeLessThan(70);
  });

  it("amplitude is in hand scales and shrinks with smaller synthetic movements", () => {
    const big = run({ task: "openclose", rateHz: 2, seed: 4 }).f;
    const small = run({ task: "openclose", rateHz: 2, seed: 4, amplitude: 0.5 }).f;
    expect(big.meanAmplitude).toBeGreaterThan(0.4);
    expect(big.meanAmplitude).toBeLessThan(2);
    expect(small.meanAmplitude / big.meanAmplitude).toBeGreaterThan(0.4);
    expect(small.meanAmplitude / big.meanAmplitude).toBeLessThan(0.6);
  });

  it("decrement and 15 fps cases behave like taps", () => {
    const dec = run({ task: "openclose", rateHz: 2, seed: 4, decrementPerTap: 0.025 }).f;
    expect(dec.decrementRatio).toBeLessThan(0.85);
    const low = run({ task: "openclose", rateHz: 2, seed: 4, fps: 15 });
    expect(Math.abs(low.f.tapCount - 20)).toBeLessThanOrEqual(1);
    expect(low.a.quality.ok).toBe(false);
  });

  it("left hand and still hand", () => {
    expect(Math.abs(run({ task: "openclose", rateHz: 2, seed: 7, hand: "left" }).f.tapCount - 20)).toBeLessThanOrEqual(1);
    const still = run({ task: "openclose", rateHz: 0, seed: 7 });
    expect(still.f.tapCount).toBe(0);
    expect(still.a.quality.ok).toBe(false);
    expect(still.a.quality.reasons.some((r) => /open and close/i.test(r))).toBe(true);
  });

  it("openCloseDistance is larger for an open hand", () => {
    const rec = synthRecording({ task: "openclose", rateHz: 1, seed: 1, noise: 0 });
    // mid-cycle = open (t = 500 ms), cycle start = closed (t = 0)
    const open = rec.frames.find((fr) => fr.t === 500)!.hand!.landmarks;
    const closed = rec.frames[0].hand!.landmarks;
    const s = Math.hypot(open[0].x - open[9].x, open[0].y - open[9].y);
    expect(openCloseDistance(open) / s).toBeGreaterThan(openCloseDistance(closed) / s + 0.5);
  });
});

describe("pronation-supination", () => {
  it("1.5 Hz for 10 s -> 15 +/- 1 cycles, amplitude in degrees", () => {
    const { a, f } = run({ task: "pronation", rateHz: 1.5, seed: 5 });
    expect(Math.abs(f.tapCount - 15)).toBeLessThanOrEqual(1);
    // synth: 120 degrees peak-to-peak at amplitude 1
    expect(f.meanAmplitude).toBeGreaterThan(100);
    expect(f.meanAmplitude).toBeLessThan(135);
    expect(a.quality.ok).toBe(true);
  });

  it("works for 3 Hz, left hand, noisy landmarks and gaps", () => {
    for (const o of [
      { rateHz: 3 }, { rateHz: 1.5, hand: "left" as const }, { rateHz: 1.5, noise: 0.006 }, { rateHz: 1.5, coverage: 0.92 },
    ]) {
      const { f, rec } = run({ task: "pronation", seed: 6, ...o });
      expect(Math.abs(f.tapCount - rec.label!.taps!.length)).toBeLessThanOrEqual(1);
    }
  });

  it("still hand -> no cycles", () => {
    expect(run({ task: "pronation", rateHz: 0, seed: 5 }).f.tapCount).toBe(0);
  });

  it("rollAngle tracks a known rotation in degrees", () => {
    const rec = synthRecording({ task: "pronation", rateHz: 1, seed: 1, noise: 0 });
    const a0 = rollAngle(rec.frames[0].hand!.landmarks); // cycle start: -60 deg
    const a1 = rollAngle(rec.frames.find((fr) => fr.t === 500)!.hand!.landmarks); // mid: +60 deg
    let d = ((a1 - a0) * 180) / Math.PI;
    d = Math.abs(((d + 540) % 360) - 180);
    expect(d).toBeGreaterThan(110);
    expect(d).toBeLessThan(130);
  });
});

describe("tremor (rest + postural)", () => {
  for (const hz of [4.5, 5, 6, 8]) {
    it(`rest tremor ${hz} Hz -> peak within 0.3 Hz`, () => {
      const f = analyze(synthRecording({ task: "tremor_rest", tremorHz: hz, seed: 3 })).features as TremorFeatures;
      expect(Math.abs(f.peakHz - hz)).toBeLessThanOrEqual(0.3);
    });
  }

  it("postural 6 Hz has low rest-band share; rest 5 Hz high", () => {
    const post = analyze(synthRecording({ task: "tremor_postural", tremorHz: 7, seed: 3 })).features as TremorFeatures;
    const rest = analyze(synthRecording({ task: "tremor_rest", tremorHz: 5, seed: 3 })).features as TremorFeatures;
    expect(Math.abs(post.peakHz - 7)).toBeLessThanOrEqual(0.3);
    expect(post.restBandShare).toBeLessThan(0.3);
    expect(rest.restBandShare).toBeGreaterThan(0.6);
  });

  it("still hand has much less band power than a tremor; amplitude scales power", () => {
    const still = analyze(synthRecording({ task: "tremor_rest", tremorHz: 0, seed: 3 })).features as TremorFeatures;
    const shaky = analyze(synthRecording({ task: "tremor_rest", tremorHz: 5, seed: 3 })).features as TremorFeatures;
    const half = analyze(synthRecording({ task: "tremor_rest", tremorHz: 5, seed: 3, amplitude: 0.5 })).features as TremorFeatures;
    expect(shaky.bandPower).toBeGreaterThan(5 * still.bandPower);
    expect(half.bandPower).toBeLessThan(0.5 * shaky.bandPower);
    expect(half.bandPower).toBeGreaterThan(0.1 * shaky.bandPower);
  });

  it("short recording (3 s) still finds the peak", () => {
    const f = analyze(synthRecording({ task: "tremor_rest", tremorHz: 5, seed: 3, durationMs: 3000 })).features as TremorFeatures;
    expect(Math.abs(f.peakHz - 5)).toBeLessThanOrEqual(0.5);
  });

  it("is invariant to hand size (hand-scale normalized)", () => {
    const a = analyze(synthRecording({ task: "tremor_rest", tremorHz: 5, seed: 3, noise: 0 })).features as TremorFeatures;
    const b = analyze(synthRecording({ task: "tremor_rest", tremorHz: 5, seed: 3, noise: 0, handScalePx: 60 })).features as TremorFeatures;
    expect(Math.abs(b.bandPower - a.bandPower) / a.bandPower).toBeLessThan(0.05);
  });
});

describe("analyze dispatch", () => {
  const tasks: Task[] = ["tap", "openclose", "pronation", "tremor_rest", "tremor_postural"];
  for (const task of tasks) {
    it(`${task}: hand set, series <= ${MAX_SERIES_POINTS}, finite features, empty input safe`, () => {
      const rec = synthRecording({ task, durationMs: 30000, hand: "left", seed: 2 });
      const a = analyze(rec);
      expect(a.task).toBe(task);
      expect(a.hand).toBe("left");
      expect(a.series.t.length).toBeLessThanOrEqual(MAX_SERIES_POINTS);
      expect(a.series.t.length).toBe(a.series.v.length);
      expect(a.series.t.length).toBeGreaterThan(100);
      expect(a.events.length).toBeLessThanOrEqual(MAX_SERIES_POINTS);
      for (const v of Object.values(a.features)) expect(Number.isFinite(v)).toBe(true);
      const empty: Recording = { version: 1, task, hand: "right", fps: 30, durationMs: 0, frames: [] };
      const e = analyze(empty);
      expect(e.quality.ok).toBe(false);
      expect(e.hand).toBe("right");
      for (const v of Object.values(e.features)) expect(Number.isFinite(v)).toBe(true);
    });
  }

  it("computeQuality(rec) applies the event rule to open-close and pronation", () => {
    expect(computeQuality(synthRecording({ task: "openclose", rateHz: 0 })).ok).toBe(false);
    expect(computeQuality(synthRecording({ task: "openclose", rateHz: 2 })).ok).toBe(true);
    const q = computeQuality(synthRecording({ task: "pronation", rateHz: 0 }));
    expect(q.reasons.some((r) => /turn/i.test(r))).toBe(true);
  });
});

describe("CycleStream (live)", () => {
  const cases: [string, SynthOpts][] = [
    ["openclose 2Hz", { task: "openclose", rateHz: 2 }],
    ["openclose gappy", { task: "openclose", rateHz: 2, coverage: 0.9 }],
    ["pronation 1.5Hz", { task: "pronation", rateHz: 1.5 }],
    ["pronation 3Hz noisy", { task: "pronation", rateHz: 3, noise: 0.006 }],
    ["tap 3Hz", { task: "tap", rateHz: 3 }],
  ];
  for (const [name, o] of cases) {
    it(`agrees with analyze within +/-1 (${name})`, () => {
      const { rec, f } = run({ seed: 8, ...o });
      const s = new CycleStream({ task: rec.task, fps: rec.fps });
      let last = { count: 0, value: null as number | null };
      for (const fr of rec.frames) last = s.push(fr);
      expect(Math.abs(last.count - f.tapCount)).toBeLessThanOrEqual(1);
      expect(s.count).toBe(last.count);
    });
  }

  it("null value without a hand; reset clears", () => {
    const s = new CycleStream({ task: "pronation" });
    expect(s.push({ t: 0 }).value).toBeNull();
    for (const fr of synthRecording({ task: "pronation", rateHz: 1.5 }).frames) s.push(fr);
    expect(s.count).toBeGreaterThan(10);
    s.reset();
    expect(s.count).toBe(0);
  });
});

describe("synthetic benchmark", () => {
  it("runBenchmark sweeps the grid with small error", () => {
    const b = runBenchmark({ rates: [1, 3, 5], fpsList: [30], noises: [0.002], seeds: [1] });
    expect(b.n).toBe(3);
    expect(b.label).toBe(SYNTHETIC_LABEL);
    for (const c of b.cases) expect(c.abs_err).toBe(Math.abs(c.measured_taps - c.true_taps));
    expect(b.mae).toBeLessThanOrEqual(1);
    expect(b.by_fps["30"]).toEqual({ n: 3, mae: b.mae, max_abs_err: b.max_abs_err });
  });

  it("fixtures/benchmark.json exists, has the full grid, < 300 KB; exact at supported fps (>= 30)", () => {
    const fp = resolve(__dirname, "../../../fixtures/benchmark.json");
    expect(existsSync(fp)).toBe(true);
    expect(statSync(fp).size).toBeLessThan(300 * 1024);
    const b = JSON.parse(readFileSync(fp, "utf8"));
    expect(b.label).toBe("Synthetic demo data");
    expect(b.n).toBe(9 * 3 * 2 * 3);
    expect(b.cases.length).toBe(b.n);
    expect(typeof b.generated_at).toBe("string");
    const mae = b.cases.reduce((s: number, c: { abs_err: number }) => s + c.abs_err, 0) / b.n;
    expect(Math.abs(mae - b.mae)).toBeLessThan(1e-9);
    expect(b.max_abs_err).toBe(Math.max(...b.cases.map((c: { abs_err: number }) => c.abs_err)));
    // 15 fps is below the quality minimum (20 fps) and undercounts fast tapping; report, do not hide
    expect(b.by_fps["15"].n).toBe(54);
    for (const fps of ["30", "60"]) {
      expect(b.by_fps[fps].n).toBe(54);
      expect(b.by_fps[fps].mae).toBeLessThanOrEqual(0.1);
      expect(b.by_fps[fps].max_abs_err).toBeLessThanOrEqual(1);
    }
    const supported = b.cases.filter((c: { fps: number }) => c.fps >= 30);
    expect(supported.reduce((s: number, c: { abs_err: number }) => s + c.abs_err, 0) / supported.length).toBeLessThanOrEqual(0.1);
  });
});
