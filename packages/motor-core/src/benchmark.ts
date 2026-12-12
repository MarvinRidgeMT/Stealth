import { analyze } from "./analyze";
import { synthRecording } from "./synth";
import { SYNTHETIC_LABEL, type TapFeatures } from "./types";

export type BenchmarkCase = { rateHz: number; fps: number; noise: number; seed: number; true_taps: number; measured_taps: number; abs_err: number };
export type BenchmarkSummary = { n: number; mae: number; max_abs_err: number };
export type BenchmarkResult = {
  generated_at: string; label: string; cases: BenchmarkCase[]; mae: number; max_abs_err: number; n: number;
  /** the same summary per camera frame rate (keys are fps as strings) */
  by_fps: Record<string, BenchmarkSummary>;
};
export type BenchmarkGrid = { rates?: number[]; fpsList?: number[]; noises?: number[]; seeds?: number[]; durationMs?: number };

/** Default grid: rateHz 1..5 step 0.5, fps 15/30/60, noise 0.002/0.006, seeds 1..3 (162 tap recordings of 10 s). */
export const BENCHMARK_GRID = {
  rates: [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5],
  fpsList: [15, 30, 60],
  noises: [0.002, 0.006],
  seeds: [1, 2, 3],
  durationMs: 10000,
} as const;

/** Synthetic tap benchmark: true taps = synth label count, measured = analyze().features.tapCount. */
export function runBenchmark(grid: BenchmarkGrid = {}, now: Date = new Date()): BenchmarkResult {
  const rates = grid.rates ?? [...BENCHMARK_GRID.rates];
  const fpsList = grid.fpsList ?? [...BENCHMARK_GRID.fpsList];
  const noises = grid.noises ?? [...BENCHMARK_GRID.noises];
  const seeds = grid.seeds ?? [...BENCHMARK_GRID.seeds];
  const durationMs = grid.durationMs ?? BENCHMARK_GRID.durationMs;
  const cases: BenchmarkCase[] = [];
  for (const rateHz of rates)
    for (const fps of fpsList)
      for (const noise of noises)
        for (const seed of seeds) {
          const rec = synthRecording({ task: "tap", rateHz, fps, noise, seed, durationMs });
          const true_taps = rec.label?.taps?.length ?? 0;
          const measured_taps = (analyze(rec).features as TapFeatures).tapCount;
          cases.push({ rateHz, fps, noise, seed, true_taps, measured_taps, abs_err: Math.abs(measured_taps - true_taps) });
        }
  const summary = (cs: BenchmarkCase[]): BenchmarkSummary => ({
    n: cs.length,
    mae: cs.length ? cs.reduce((s, c) => s + c.abs_err, 0) / cs.length : 0,
    max_abs_err: cs.length ? Math.max(...cs.map((c) => c.abs_err)) : 0,
  });
  const all = summary(cases);
  const by_fps: Record<string, BenchmarkSummary> = {};
  for (const fps of fpsList) by_fps[String(fps)] = summary(cases.filter((c) => c.fps === fps));
  return { generated_at: now.toISOString(), label: SYNTHETIC_LABEL, cases, mae: all.mae, max_abs_err: all.max_abs_err, n: all.n, by_fps };
}
