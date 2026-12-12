import type { Analysis, Recording } from "./types";
import { computeQuality, measuredFps } from "./quality";
import { downsample, handScale, sortedFrames } from "./signal";
import { tapAnalysis } from "./tap";
import { tremorAnalysis } from "./tremor";

export const MAX_SERIES_POINTS = 600;

/** Analyze a recording. Never throws on a structurally valid Recording. */
export function analyze(rec: Recording): Analysis {
  const frames = sortedFrames(rec.frames ?? []);
  const scale = handScale(frames);
  const durationMs = frames.length > 1 ? frames[frames.length - 1].t - frames[0].t : rec.durationMs || 0;
  if (rec.task === "tap") {
    const r = tapAnalysis(frames, scale, durationMs);
    const t = r.segments.flatMap((s) => s.t);
    const v = r.segments.flatMap((s) => s.f);
    return {
      task: rec.task,
      hand: rec.hand,
      quality: computeQuality(rec, r.features.tapCount),
      features: r.features,
      events: r.events,
      series: downsample(t, v, MAX_SERIES_POINTS),
    };
  }
  const tr = tremorAnalysis(frames, scale, measuredFps(frames));
  return {
    task: rec.task,
    hand: rec.hand,
    quality: computeQuality(rec, null),
    features: tr.features,
    events: [],
    series: downsample(tr.series.t, tr.series.v, MAX_SERIES_POINTS),
  };
}
