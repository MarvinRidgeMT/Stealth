"use client";
import { TapStream, type Recording } from "@motorprint/core";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { drawSolidHand } from "@/lib/exam/drawnHand";
import { drawTrace, fitCanvas, type TracePoint } from "@/lib/exam/drawing";

/** Plays a made-up recording in real time through the same live counter the camera test uses. Loops. */
export function useReplay(rec: Recording, hand: RefObject<HTMLCanvasElement | null>, trace: RefObject<HTMLCanvasElement | null>) {
  const [count, setCount] = useState(0);
  const [playing, setPlaying] = useState(true);
  const playingRef = useRef(true);
  const toggle = useCallback(() => {
    playingRef.current = !playingRef.current;
    setPlaying(playingRef.current);
  }, []);

  useEffect(() => {
    const frames = rec.frames;
    const windowMs = rec.durationMs;
    let stream = new TapStream({ fps: rec.fps });
    let i = 0;
    let clock = 0;
    let last = 0;
    let hold = 0;
    let shown = 0;
    let points: TracePoint[] = [];
    let taps: number[] = [];
    let raf = 0;

    const reset = () => {
      stream = new TapStream({ fps: rec.fps });
      i = 0;
      clock = 0;
      hold = 0;
      shown = 0;
      points = [];
      taps = [];
      setCount(0);
    };
    const feed = (until: number) => {
      let landmarks = null;
      while (i < frames.length && frames[i].t <= until) {
        const f = frames[i++];
        const out = stream.push(f);
        points.push({ t: f.t, d: out.distance });
        if (out.tapCount !== shown) {
          shown = out.tapCount;
          taps.push(f.t);
          setCount(shown);
        }
        if (f.hand) landmarks = f.hand.landmarks;
      }
      return landmarks;
    };
    const paint = (lm: ReturnType<typeof feed>) => {
      if (hand.current && lm) {
        const { w, h } = fitCanvas(hand.current);
        const ctx = hand.current.getContext("2d");
        if (ctx) drawSolidHand(ctx, lm, w, h);
      }
      if (trace.current) drawTrace(trace.current, points, taps, windowMs, windowMs);
    };

    reset();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      // No movement: show the finished recording instead.
      playingRef.current = false;
      setPlaying(false);
      paint(feed(windowMs));
    }
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = last ? Math.min(now - last, 100) : 0;
      last = now;
      if (!playingRef.current) return;
      if (i >= frames.length) {
        hold += dt;
        if (hold > 2200) reset();
        return;
      }
      clock += dt;
      paint(feed(clock));
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [rec, hand, trace]);

  return { count, playing, toggle };
}
