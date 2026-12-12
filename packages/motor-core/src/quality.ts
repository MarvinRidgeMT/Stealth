import type { Frame, Quality, Recording } from "./types";
import { FRAME_WIDTH_PX, handScale, sortedFrames } from "./signal";
import { tapAnalysis } from "./tap";

export const QUALITY = { minFps: 20, minCoverage: 0.9, minScalePx: 40, maxScalePx: 400, minEvents: 3 } as const;

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

export function measuredFps(frames: readonly Frame[]): number {
  if (frames.length < 2) return 0;
  const span = frames[frames.length - 1].t - frames[0].t;
  return span > 0 ? ((frames.length - 1) * 1000) / span : 0;
}

/**
 * Recording quality. `events` is the number of detected events (taps). When omitted it is
 * computed with tapAnalysis for task "tap"; pass null (or use a non-tap task) to skip the event rule.
 */
export function computeQuality(rec: Recording, events?: number | null): Quality {
  const frames = sortedFrames(rec.frames ?? []);
  if (events === undefined) {
    events = rec.task === "tap"
      ? tapAnalysis(frames, handScale(frames), frames.length > 1 ? frames[frames.length - 1].t - frames[0].t : 0).features.tapCount
      : null;
  }
  const fps = measuredFps(frames);
  const withHand = frames.filter((f) => f.hand && f.hand.landmarks.length >= 21).length;
  const coverage = frames.length ? withHand / frames.length : 0;
  const handScalePx = handScale(frames) * FRAME_WIDTH_PX;
  const reasons: string[] = [];
  if (frames.length === 0) reasons.push("No video frames were recorded. Please try again.");
  else {
    if (fps < QUALITY.minFps)
      reasons.push(`The camera was too slow (${round(fps, 1)} frames per second; at least ${QUALITY.minFps} needed). Try more light or close other apps.`);
    if (coverage < QUALITY.minCoverage)
      reasons.push(`Your hand was only seen in ${Math.round(coverage * 100)}% of the recording. Keep your whole hand inside the frame.`);
    if (withHand > 0 && handScalePx < QUALITY.minScalePx)
      reasons.push("Your hand looks too small. Move a little closer to the camera.");
    if (withHand > 0 && handScalePx > QUALITY.maxScalePx)
      reasons.push("Your hand looks too big. Move a little further from the camera.");
    if (events !== null && events < QUALITY.minEvents)
      reasons.push(`Too few taps were found (${events}). Tap your thumb and index finger together, as big and fast as you can.`);
  }
  return { fps: round(fps, 2), coverage: round(coverage, 4), handScalePx: round(handScalePx, 1), ok: reasons.length === 0, reasons };
}
