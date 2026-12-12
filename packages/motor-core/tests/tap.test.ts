import { describe, it, expect } from "vitest";
import { analyze, computeQuality, synthRecording, TapStream, DISCLAIMER, SYNTHETIC_LABEL } from "../src/index";
import type { Recording, TapFeatures, TremorFeatures } from "../src/index";

const tap = (o: Parameters<typeof synthRecording>[0] = {}) => {
  const rec = synthRecording({ task: "tap", seed: 11, ...o });
  const a = analyze(rec);
  return { rec, a, f: a.features as TapFeatures };
};

describe("plan's six required cases", () => {
  it("3 Hz taps for 10 s at 30 fps -> 30 +/- 1 taps", () => {
    const { f, a } = tap({ rateHz: 3, durationMs: 10000, fps: 30 });
    expect(Math.abs(f.tapCount - 30)).toBeLessThanOrEqual(1);
    expect(f.rateHz).toBeGreaterThan(2.7);
    expect(f.rateHz).toBeLessThan(3.3);
    expect(a.quality.ok).toBe(true);
  });

  it("shrinking amplitude -> decrementSlopePct < -2 and decrementRatio < 0.8", () => {
    const { f } = tap({ decrementPerTap: 0.025 });
    expect(f.decrementSlopePct).toBeLessThan(-2);
    expect(f.decrementRatio).toBeLessThan(0.8);
    const base = tap().f;
    expect(base.decrementRatio).toBeGreaterThan(0.9);
    expect(Math.abs(base.decrementSlopePct)).toBeLessThan(1);
  });

  it("jittered ITIs -> higher itiCV", () => {
    const base = tap().f;
    const jit = tap({ itiJitter: 0.4 }).f;
    expect(jit.itiCV).toBeGreaterThan(base.itiCV + 0.05);
  });

  it("coverage 0.5 -> quality.ok false with a plain-language reason", () => {
    const { a } = tap({ coverage: 0.5 });
    expect(a.quality.coverage).toBeLessThan(0.6);
    expect(a.quality.ok).toBe(false);
    expect(a.quality.reasons.some((r) => /hand/i.test(r))).toBe(true);
  });

  it("half-size hand -> same normalized amplitude +/- 5%", () => {
    const base = tap().f;
    const half = tap({ handScalePx: 60 });
    expect(Math.abs(half.a.quality.handScalePx - 60)).toBeLessThan(3);
    expect(Math.abs(half.f.meanAmplitude - base.meanAmplitude) / base.meanAmplitude).toBeLessThanOrEqual(0.05);
  });

  it("15 fps still detects 3 Hz taps (but quality flags low fps)", () => {
    const { f, a } = tap({ fps: 15 });
    expect(Math.abs(f.tapCount - 30)).toBeLessThanOrEqual(1);
    expect(a.quality.fps).toBeCloseTo(15, 0);
    expect(a.quality.ok).toBe(false);
  });
});

describe("features and outputs", () => {
  it("1.5 Hz -> 15 +/- 1 taps and events match labels", () => {
    const { f, a, rec } = tap({ rateHz: 1.5 });
    expect(Math.abs(f.tapCount - 15)).toBeLessThanOrEqual(1);
    const truth = rec.label!.taps!;
    expect(truth.length).toBe(15);
    // each detected event within 70 ms of a true tap
    for (const e of a.events) expect(Math.min(...truth.map((t) => Math.abs(t - e.t)))).toBeLessThan(70);
  });

  it("amplitude scales with synth amplitude", () => {
    const small = tap({ amplitude: 0.4 }).f.meanAmplitude;
    const big = tap({ amplitude: 1.0 }).f.meanAmplitude;
    expect(small / big).toBeGreaterThan(0.33);
    expect(small / big).toBeLessThan(0.47);
    expect(big).toBeGreaterThan(0.85);
    expect(big).toBeLessThan(1.1);
  });

  it("speeds are positive and plausible; hesitations counted", () => {
    const f = tap().f;
    // raised-cosine peak velocity = A * pi * rate ~ 9.4 hand-scales/s
    expect(f.openSpeed).toBeGreaterThan(5);
    expect(f.openSpeed).toBeLessThan(14);
    expect(f.closeSpeed).toBeGreaterThan(5);
    expect(f.hesitations).toBe(0);
    expect(f.itiMeanMs).toBeGreaterThan(300);
    expect(f.itiMeanMs).toBeLessThan(366);
    expect(f.extraneousMotion).toBeGreaterThanOrEqual(0);
  });

  it("all 12 tap features are finite and events match tapCount", () => {
    const { f, a } = tap();
    for (const v of Object.values(f)) expect(Number.isFinite(v)).toBe(true);
    expect(Object.keys(f).length).toBe(12);
    expect(a.events.length).toBe(f.tapCount);
  });

  it("noise 0.01 still counts 30 +/- 2", () => {
    expect(Math.abs(tap({ noise: 0.01 }).f.tapCount - 30)).toBeLessThanOrEqual(2);
  });

  it("series is capped at 600 points", () => {
    const { a } = tap({ durationMs: 40000, fps: 30 });
    expect(a.series.t.length).toBeLessThanOrEqual(600);
    expect(a.series.t.length).toBe(a.series.v.length);
    expect(a.series.t.length).toBeGreaterThan(500);
    const short = tap().a;
    expect(short.series.t.length).toBe(300);
  });

  it("is deterministic by seed", () => {
    const a = synthRecording({ seed: 5, itiJitter: 0.3 });
    const b = synthRecording({ seed: 5, itiJitter: 0.3 });
    const c = synthRecording({ seed: 6, itiJitter: 0.3 });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
  });

  it("synthetic hands have 21 landmarks with plausible geometry", () => {
    const rec = synthRecording({ handScalePx: 120, hand: "left" });
    const fr = rec.frames.find((f) => f.hand)!;
    expect(fr.hand!.landmarks.length).toBe(21);
    expect(fr.hand!.handedness).toBe("Left");
    const [w, m] = [fr.hand!.landmarks[0], fr.hand!.landmarks[9]];
    expect(Math.hypot(w.x - m.x, w.y - m.y) * 640).toBeGreaterThan(110);
    for (const p of fr.hand!.landmarks) {
      expect(p.x).toBeGreaterThan(0); expect(p.x).toBeLessThan(1);
      expect(p.y).toBeGreaterThan(0); expect(p.y).toBeLessThan(1);
    }
    expect(rec.label?.condition).toBe("normal");
    expect(rec.frames.length).toBe(300);
  });

  it("no-hand and empty recordings do not throw", () => {
    const none = synthRecording({ coverage: 0 });
    expect(none.frames.every((f) => !f.hand)).toBe(true);
    const a = analyze(none);
    expect((a.features as TapFeatures).tapCount).toBe(0);
    expect(a.quality.ok).toBe(false);
    for (const v of Object.values(a.features)) expect(Number.isFinite(v)).toBe(true);
    const empty: Recording = { version: 1, task: "tap", hand: "right", fps: 30, durationMs: 0, frames: [] };
    expect(() => analyze(empty)).not.toThrow();
    expect(() => analyze({ ...empty, task: "tremor_rest" })).not.toThrow();
  });

  it("tremor tasks return finite TremorFeatures near the synth frequency", () => {
    const rec = synthRecording({ task: "tremor_rest", tremorHz: 5, seed: 3 });
    const a = analyze(rec);
    const f = a.features as TremorFeatures;
    expect(Math.abs(f.peakHz - 5)).toBeLessThan(0.75);
    expect(f.bandPower).toBeGreaterThan(0);
    expect(f.restBandShare).toBeGreaterThan(0.5);
    expect(a.series.t.length).toBeLessThanOrEqual(600);
  });

  it("computeQuality(rec) alone applies the >= 3 taps rule for tap recordings", () => {
    const still = synthRecording({ rateHz: 0 });
    const q = computeQuality(still);
    expect(q.ok).toBe(false);
    expect(q.reasons.some((r) => /taps/i.test(r))).toBe(true);
    expect(computeQuality(synthRecording({})).ok).toBe(true);
  });

  it("exports disclaimer and synthetic label", () => {
    expect(DISCLAIMER).toMatch(/does not diagnose/);
    expect(SYNTHETIC_LABEL).toBe("Synthetic demo data");
  });
});

describe("TapStream (live)", () => {
  const cases: [string, Parameters<typeof synthRecording>[0]][] = [
    ["normal", {}],
    ["slow", { rateHz: 1.5 }],
    ["decrement", { decrementPerTap: 0.025 }],
    ["jitter", { itiJitter: 0.4 }],
    ["15fps", { fps: 15 }],
    ["noisy", { noise: 0.01 }],
    ["gappy", { coverage: 0.9 }],
  ];
  for (const [name, o] of cases) {
    it(`agrees with analyze within +/-1 (${name})`, () => {
      const { rec, f } = tap(o);
      const s = new TapStream({ fps: rec.fps });
      let last = { tapCount: 0, distance: null as number | null };
      for (const fr of rec.frames) last = s.push(fr);
      expect(Math.abs(last.tapCount - f.tapCount)).toBeLessThanOrEqual(1);
    });
  }

  it("reports null distance without a hand and resets", () => {
    const s = new TapStream();
    expect(s.push({ t: 0 }).distance).toBeNull();
    const rec = synthRecording({});
    for (const fr of rec.frames) s.push(fr);
    expect(s.push({ t: 99999 }).tapCount).toBeGreaterThan(25);
    s.reset();
    expect(s.push({ t: 0 }).tapCount).toBe(0);
  });
});
