"use client";
import { synthRecording, type Task } from "@motorprint/core";
import { useEffect, useMemo, useRef } from "react";
import { fitCanvas } from "@/lib/exam/drawing";
import { drawSolidHand } from "@/lib/exam/drawnHand";
import { useI18n } from "@/lib/i18n";
import type { Key } from "@/lib/i18n-strings";

const SPEED: Record<Task, number> = { tap: 1.6, openclose: 0.9, pronation: 0.8, tremor_rest: 0, tremor_postural: 0 };

/** A drawn hand doing the movement, at an easy speed, so the person sees what to do before the camera counts it. */
export function MovementDemo({ task, hand, className = "" }: { task: Task; hand: "left" | "right"; className?: string }) {
  const { t } = useI18n();
  const ref = useRef<HTMLCanvasElement>(null);
  const still = SPEED[task] === 0;
  const frames = useMemo(
    () =>
      still
        ? synthRecording({ task, hand, durationMs: 200, fps: 30, noise: 0, amplitude: 0 }).frames
        : synthRecording({ task, hand, durationMs: Math.round((4 * 1000) / SPEED[task]), fps: 60, rateHz: SPEED[task], noise: 0 }).frames,
    [task, hand, still],
  );
  useEffect(() => {
    let raf = 0;
    const paint = (i: number) => {
      const c = ref.current;
      const lm = frames[i]?.hand?.landmarks;
      const ctx = c?.getContext("2d");
      if (!c || !lm || !ctx) return;
      const { w, h } = fitCanvas(c);
      drawSolidHand(ctx, lm, w, h, task === "tap");
    };
    if (still || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      raf = requestAnimationFrame(() => paint(Math.min(frames.length - 1, still ? 0 : Math.round(frames.length / 8))));
      return () => cancelAnimationFrame(raf);
    }
    const t0 = performance.now();
    const loop = (now: number) => {
      paint(Math.floor(((now - t0) / 1000) * 60) % frames.length);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [frames, still, task]);
  return (
    <figure className={`rounded-[var(--radius-panel)] bg-panel px-5 pt-4 text-white ${className}`}>
      <figcaption className="text-lg font-bold">{t("demoMove.title")}</figcaption>
      <canvas ref={ref} role="img" aria-label={t(`task.${task}.say` as Key)} className="h-56 w-full" />
    </figure>
  );
}
