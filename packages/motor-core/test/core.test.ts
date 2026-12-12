import { describe, expect, it } from "vitest";
import { analyze, analyzeVoice, liveTapCount, synthRecording, type TapFeatures, type TremorFeatures } from "../src/index";

const tap = (a: ReturnType<typeof analyze>) => a.features as TapFeatures;

describe("finger tapping", () => {
  it("counts 3 Hz taps over 10 s at 30 fps", () => {
    const rec = synthRecording({ task: "tap", rateHz: 3, durationS: 10, fps: 30, seed: 1 });
    const a = analyze(rec);
    expect(Math.abs(tap(a).tapCount - 30)).toBeLessThanOrEqual(1);
    expect(tap(a).rateHz).toBeGreaterThan(2.8);
    expect(tap(a).rateHz).toBeLessThan(3.2);
    expect(a.quality.ok).toBe(true);
  });

  it("detects shrinking amplitude (decrement)", () => {
    const steady = tap(analyze(synthRecording({ task: "tap", rateHz: 3, durationS: 10, fps: 30, decrement: 0, seed: 2 })));
    const shrinking = tap(analyze(synthRecording({ task: "tap", rateHz: 3, durationS: 10, fps: 30, decrement: 0.5, seed: 2 })));
    // 50% loss over ~30 taps = about -1.7% of the opening size per tap
    expect(shrinking.decrementSlopePct).toBeLessThan(-1.2);
    expect(shrinking.decrementRatio).toBeLessThan(0.8);
    expect(Math.abs(steady.decrementSlopePct)).toBeLessThan(1);
  });

  it("measures rhythm irregularity", () => {
    const regular = tap(analyze(synthRecording({ task: "tap", rateHz: 3, durationS: 10, fps: 60, itiJitter: 0, seed: 3 })));
    const irregular = tap(analyze(synthRecording({ task: "tap", rateHz: 3, durationS: 10, fps: 60, itiJitter: 0.35, seed: 3 })));
    expect(irregular.itiCV).toBeGreaterThan(regular.itiCV * 2);
  });

  it("fails quality when the hand is missing in many frames", () => {
    const a = analyze(synthRecording({ task: "tap", rateHz: 3, durationS: 10, fps: 30, dropout: 0.5, seed: 4 }));
    expect(a.quality.ok).toBe(false);
    expect(a.quality.reasons.join(" ")).toMatch(/hand/i);
  });

  it("is scale invariant", () => {
    const big = tap(analyze(synthRecording({ task: "tap", rateHz: 3, durationS: 10, fps: 30, handScale: 1, seed: 5 })));
    const small = tap(analyze(synthRecording({ task: "tap", rateHz: 3, durationS: 10, fps: 30, handScale: 0.5, seed: 5 })));
    expect(Math.abs(small.meanAmplitude - big.meanAmplitude) / big.meanAmplitude).toBeLessThan(0.05);
  });

  it("still detects taps at 15 fps", () => {
    const a = analyze(synthRecording({ task: "tap", rateHz: 3, durationS: 10, fps: 15, seed: 6 }));
    expect(Math.abs(tap(a).tapCount - 30)).toBeLessThanOrEqual(2);
  });

  it("counts hesitations (long pauses)", () => {
    const a = tap(analyze(synthRecording({ task: "tap", rateHz: 3, durationS: 10, fps: 30, pauses: [3000, 6500], seed: 7 })));
    expect(a.hesitations).toBeGreaterThanOrEqual(2);
  });

  it("detected tap times match ground truth within 60 ms", () => {
    const rec = synthRecording({ task: "tap", rateHz: 4, durationS: 10, fps: 30, landmarkNoise: 0.01, seed: 8 });
    const a = analyze(rec);
    const truth = rec.label!.taps!;
    const errs = a.events.map((e) => Math.min(...truth.map((t) => Math.abs(t - e.t))));
    const median = errs.sort((x, y) => x - y)[Math.floor(errs.length / 2)];
    expect(median).toBeLessThan(60);
  });

  it("stays accurate at the quality gate's limits (20 fps, 10% dropped frames)", () => {
    for (const seed of [11, 12, 13]) {
      const a = analyze(synthRecording({ task: "tap", rateHz: 4, durationS: 10, fps: 20, dropout: 0.1, seed }));
      expect(Math.abs(tap(a).tapCount - 40)).toBeLessThanOrEqual(2);
    }
  });

  it("rejects takes below the gate (15 fps)", () => {
    const a = analyze(synthRecording({ task: "tap", rateHz: 3, durationS: 10, fps: 15, seed: 14 }));
    expect(a.quality.ok).toBe(false);
  });

  it("ignores jitter peaks during slow, noisy tapping", () => {
    const a = analyze(synthRecording({ task: "tap", rateHz: 2, durationS: 10, fps: 30, landmarkNoise: 0.08, amplitude: 0.6, seed: 12 }));
    expect(Math.abs(tap(a).tapCount - 20)).toBeLessThanOrEqual(1);
  });

  it("liveTapCount works on a partial stream", () => {
    const rec = synthRecording({ task: "tap", rateHz: 3, durationS: 4, fps: 30, seed: 9 });
    expect(Math.abs(liveTapCount(rec.frames) - 12)).toBeLessThanOrEqual(1);
  });
});

describe("tremor", () => {
  it("finds a 5 Hz rest tremor", () => {
    const a = analyze(synthRecording({ task: "tremor_rest", durationS: 10, fps: 30, tremorHz: 5, tremorAmp: 0.02, seed: 10 }));
    const f = a.features as TremorFeatures;
    expect(Math.abs(f.peakHz - 5)).toBeLessThan(0.5);
    expect(f.restBandShare).toBeGreaterThan(0.5);
  });
});

describe("voice pa-ta-ka", () => {
  it("counts syllable bursts at 6 per second", () => {
    const sr = 16000;
    const pcm = new Float32Array(sr * 5);
    let s = 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let k = 0; k < 30; k++) {
      const start = Math.floor((0.2 + k / 6) * sr);
      for (let i = 0; i < 0.06 * sr; i++) pcm[start + i] = rnd() * 0.6 * Math.exp(-i / (0.02 * sr));
    }
    for (let i = 0; i < pcm.length; i++) pcm[i] += rnd() * 0.005;
    const v = analyzeVoice(pcm, sr);
    expect(Math.abs(v.features.syllables - 30)).toBeLessThanOrEqual(1);
    expect(Math.abs(v.features.rateHz - 6)).toBeLessThan(0.3);
  });
});
