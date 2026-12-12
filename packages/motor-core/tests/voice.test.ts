import { describe, it, expect } from "vitest";
import { analyzeVoice, synthVoice, resampleTo16k, VOICE } from "../src/index";

describe("voice (pa-ta-ka)", () => {
  for (const rate of [3, 5, 6, 7]) {
    it(`${rate}/s for 5 s at 16 kHz -> ${rate * 5} +/- 2 syllables`, () => {
      const v = analyzeVoice(synthVoice({ rateHz: rate, durationMs: 5000, sampleRate: 16000, seed: 9 }), 16000);
      expect(Math.abs(v.features.syllables - rate * 5)).toBeLessThanOrEqual(2);
      expect(Math.abs(v.features.rateHz - rate)).toBeLessThan(0.5);
      expect(v.quality.ok).toBe(true);
      expect(v.events.length).toBe(v.features.syllables);
    });
  }

  it("48 kHz and 44.1 kHz input give the same count as 16 kHz", () => {
    const base = analyzeVoice(synthVoice({ rateHz: 6, durationMs: 5000, sampleRate: 16000, seed: 9 }), 16000).features.syllables;
    for (const sr of [48000, 44100]) {
      const v = analyzeVoice(synthVoice({ rateHz: 6, durationMs: 5000, sampleRate: sr, seed: 9 }), sr);
      expect(Math.abs(v.features.syllables - base)).toBeLessThanOrEqual(1);
      expect(Math.abs(v.features.syllables - 30)).toBeLessThanOrEqual(2);
    }
  });

  it("silence -> 0 syllables, quality not ok with a plain reason", () => {
    const v = analyzeVoice(new Float32Array(16000 * 3), 16000);
    expect(v.features.syllables).toBe(0);
    expect(v.quality.ok).toBe(false);
    expect(v.quality.reasons.some((r) => /hear/i.test(r))).toBe(true);
    for (const x of Object.values(v.features)) expect(Number.isFinite(x)).toBe(true);
  });

  it("background noise only -> no syllables", () => {
    const v = analyzeVoice(synthVoice({ rateHz: 0, durationMs: 3000, sampleRate: 16000, seed: 2, noise: 0.01 }), 16000);
    expect(v.features.syllables).toBeLessThanOrEqual(1);
    expect(v.quality.ok).toBe(false);
  });

  it("noisier recording still counts within +/-2", () => {
    const v = analyzeVoice(synthVoice({ rateHz: 6, durationMs: 5000, sampleRate: 16000, seed: 4, noise: 0.02 }), 16000);
    expect(Math.abs(v.features.syllables - 30)).toBeLessThanOrEqual(2);
  });

  it("too few syllables -> quality not ok", () => {
    const v = analyzeVoice(synthVoice({ rateHz: 1, durationMs: 3000, sampleRate: 16000, seed: 1 }), 16000);
    expect(v.features.syllables).toBeLessThan(5);
    expect(v.quality.ok).toBe(false);
    expect(v.quality.reasons.some((r) => /syllable/i.test(r))).toBe(true);
  });

  it("slowing speech gives negative rateChange; steady ~0", () => {
    const steady = analyzeVoice(synthVoice({ rateHz: 6, durationMs: 6000, sampleRate: 16000, seed: 3 }), 16000).features;
    expect(Math.abs(steady.rateChange)).toBeLessThan(0.1);
    expect(steady.intervalCV).toBeLessThan(0.15);
    const slowing = analyzeVoice(synthVoice({ rateHz: 6, durationMs: 6000, sampleRate: 16000, seed: 3, rateEndHz: 3.5 }), 16000).features;
    expect(slowing.rateChange).toBeLessThan(-0.2);
  });

  it("empty and tiny inputs do not throw", () => {
    expect(analyzeVoice(new Float32Array(0), 16000).features.syllables).toBe(0);
    expect(analyzeVoice(new Float32Array(10), 48000).quality.ok).toBe(false);
    expect(analyzeVoice(new Float32Array(100), 0).quality.ok).toBe(false);
  });

  it("resampleTo16k keeps duration and is deterministic", () => {
    const x = synthVoice({ rateHz: 6, durationMs: 1000, sampleRate: 48000, seed: 1 });
    const y = resampleTo16k(x, 48000);
    expect(Math.abs(y.length - 16000)).toBeLessThanOrEqual(1);
    expect(resampleTo16k(x, 16000)).toEqual(x);
    expect(VOICE.minGapMs).toBe(60);
  });

  it("synthVoice is deterministic by seed", () => {
    const a = synthVoice({ rateHz: 6, durationMs: 500, sampleRate: 16000, seed: 1 });
    const b = synthVoice({ rateHz: 6, durationMs: 500, sampleRate: 16000, seed: 1 });
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(a.length).toBe(8000);
  });
});
