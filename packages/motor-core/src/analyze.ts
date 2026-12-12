import type { Analysis, Frame, Recording, Task } from "./types";
import { computeQuality, measuredFps } from "./quality";
import { downsample, handScale, sortedFrames } from "./signal";
import { tapAnalysis, type TapResult } from "./tap";
import { openCloseAnalysis, pronationAnalysis } from "./movement";
import { tremorAnalysis } from "./tremor";

export const MAX_SERIES_POINTS = 600;

/** Cycle-based tasks (TapFeatures, tapCount = cycles). */
export const CYCLE_TASKS: readonly Task[] = ["tap", "openclose", "pronation"];

/** Run the cycle pipeline for a cycle task (tap, openclose, pronation). */
export function cycleTaskAnalysis(task: Task, frames: Frame[], scale: number, durationMs: number): TapResult {
  if (task === "openclose") return openCloseAnalysis(frames, scale, durationMs);
  if (task === "pronation") return pronationAnalysis(frames, scale, durationMs);
  return tapAnalysis(frames, scale, durationMs);
}

/** Analyze a recording. Never throws on a structurally valid Recording. */
export function analyze(rec: Recording): Analysis {
  const frames = sortedFrames(rec.frames ?? []);
  const scale = handScale(frames);
  const durationMs = frames.length > 1 ? frames[frames.length - 1].t - frames[0].t : rec.durationMs || 0;
  if (CYCLE_TASKS.includes(rec.task)) {
    const r = cycleTaskAnalysis(rec.task, frames, scale, durationMs);
    const t = r.segments.flatMap((s) => s.t);
    const v = r.segments.flatMap((s) => s.f);
    return {
      task: rec.task,
      hand: rec.hand,
      quality: computeQuality(rec, r.features.tapCount),
      features: r.features,
      events: r.events.slice(0, MAX_SERIES_POINTS),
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
