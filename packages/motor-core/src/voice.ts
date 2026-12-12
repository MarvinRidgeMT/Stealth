import { findPeaks, mean, quantile, std } from "./signal";
import type { Quality, VoiceFeatures } from "./types";

/**
 * Diadochokinetic ("pa-ta-ka") syllable rate from raw microphone samples.
 * Each syllable starts with a burst of energy; we find peaks in the short-time energy envelope.
 */
export function analyzeVoice(pcm: Float32Array, sampleRate: number): { quality: Quality; features: VoiceFeatures; events: number[] } {
  const win = Math.round(0.02 * sampleRate);
  const hop = Math.round(0.01 * sampleRate);
  const env: number[] = [];
  for (let s = 0; s + win <= pcm.length; s += hop) {
    let e = 0;
    for (let i = s; i < s + win; i++) e += pcm[i] * pcm[i];
    env.push(Math.sqrt(e / win));
  }
  const logEnv = env.map((e) => Math.log10(e + 1e-6));
  const range = quantile(logEnv, 0.98) - quantile(logEnv, 0.1);
  const peaks = range > 0.3 ? findPeaks(logEnv, 0.35 * range, Math.round(0.06 / 0.01)) : [];
  const events = peaks.map((p) => (p.i * hop + win / 2) / sampleRate * 1000);
  const iv = events.slice(1).map((t, k) => t - events[k]);
  const span = events.length >= 2 ? (events[events.length - 1] - events[0]) / 1000 : 0;
  const first = mean(iv.slice(0, 3));
  const last = mean(iv.slice(-3));
  const features: VoiceFeatures = {
    syllables: events.length,
    rateHz: span > 0 ? (events.length - 1) / span : 0,
    intervalCV: iv.length > 1 ? std(iv) / mean(iv) : 0,
    rateChange: iv.length >= 6 && last > 0 ? first / last - 1 : 0,
  };
  const reasons: string[] = [];
  if (range <= 0.3) reasons.push("We couldn't hear clear syllables. Move closer to the microphone.");
  if (events.length < 5) reasons.push("Too few syllables. Say pa-ta-ka fast and clearly for the whole time.");
  return {
    quality: { fps: 100, coverage: 1, handScalePx: 0, ok: reasons.length === 0, reasons },
    features,
    events,
  };
}
