"use client";
import { analyze, synthRecording, TapStream, type Pt } from "@motorprint/core";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { fitCanvas } from "@/lib/exam/drawing";
import { drawSolidHand } from "@/lib/exam/drawnHand";
import { tapFeatures } from "@/lib/format";
import { createHand, type Look } from "./hand3d";
import { MOMENTS, VIEW_TALL, VIEW_WIDE } from "./moments";

const DUR = 10_000;
const ease = (a: number, b: number, k: number) => a + (b - a) * k;
const easeV = (a: number[], b: number[], k: number) => a.map((v, i) => ease(v, b[i], k)) as [number, number, number];

/** Recordings for the four moments and what the real analysis measures in each. */
export function useMoments() {
  return useMemo(
    () =>
      MOMENTS.map((m) => {
        const rec = synthRecording({ task: "tap", durationMs: DUR, fps: 60, noise: 0.0015, ...m.hand });
        const analysis = analyze(rec);
        return { ...m, rec, analysis, f: tapFeatures(analysis) };
      }),
    [],
  );
}

type Refs = { stage: RefObject<HTMLElement | null>; hand: RefObject<HTMLCanvasElement | null>; rings: RefObject<HTMLCanvasElement | null>; trace: RefObject<HTMLCanvasElement | null> };

/** Runs the stage: plays the current moment's recording through the live counter and draws hand, rings and trace. */
export function useDay(moments: ReturnType<typeof useMoments>, active: number, { stage, hand, rings, trace }: Refs) {
  const [count, setCount] = useState(0);
  const [playing, setPlaying] = useState(true);
  const live = useRef({ active, playing: true });
  live.current.active = active;
  const toggle = useCallback(() => {
    live.current.playing = !live.current.playing;
    setPlaying(live.current.playing);
  }, []);

  useEffect(() => {
    const canvas = hand.current;
    if (!canvas) return;
    const gl = createHand(canvas);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      live.current.playing = false;
      setPlaying(false);
    }
    let raf = 0;
    let seen = true;
    let last = 0;
    let shown = -1;
    let i = 0;
    let clock = 0;
    let hold = 0;
    let stream = new TapStream({ fps: 60 });
    let pts: { t: number; d: number | null }[] = [];
    let taps: number[] = [];
    let lm: Pt[] = moments[0].rec.frames[0].hand!.landmarks;
    let look: Look = { ...moments[live.current.active].look };
    let scale = Math.min(window.devicePixelRatio || 1, 1.5);
    let slow = 0;
    let skip = 0;
    const aim = { x: 0, y: 0, tx: 0, ty: 0 };

    const restart = (which: number) => {
      shown = which;
      i = clock = hold = 0;
      stream = new TapStream({ fps: 60 });
      pts = [];
      taps = [];
      setCount(0);
    };
    const feed = (until: number) => {
      const frames = moments[shown].rec.frames;
      while (i < frames.length && frames[i].t <= until) {
        const f = frames[i++];
        const out = stream.push(f);
        pts.push({ t: f.t, d: out.distance });
        if (out.tapCount !== taps.length) {
          taps.push(f.t);
          setCount(out.tapCount);
        }
        if (f.hand) lm = f.hand.landmarks;
      }
    };
    const paintTrace = () => {
      const c = trace.current;
      const ctx = c?.getContext("2d");
      if (!c || !ctx) return;
      const { w, h } = fitCanvas(c);
      ctx.clearRect(0, 0, w, h);
      const css = getComputedStyle(c);
      ctx.strokeStyle = css.color;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = Math.max(1, h / 70);
      for (const t of taps) {
        ctx.beginPath();
        ctx.moveTo((t / DUR) * w, h * 0.08);
        ctx.lineTo((t / DUR) * w, h);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = css.getPropertyValue("--stage-accent") || css.color;
      ctx.lineWidth = Math.max(2, h / 28);
      ctx.lineJoin = "round";
      ctx.beginPath();
      let on = false;
      for (const p of pts) {
        if (p.d == null) {
          on = false;
          continue;
        }
        const x = (p.t / DUR) * w;
        const y = h * 0.96 - Math.min(1, p.d / 1.25) * h * 0.86;
        if (on) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        on = true;
      }
      ctx.stroke();
    };
    /** Every counted tap sends one ring out from the fingertips, behind the hand. */
    const paintRings = () => {
      const c = rings.current;
      const ctx = c?.getContext("2d");
      if (!c || !ctx) return;
      const { w, h } = fitCanvas(c);
      ctx.clearRect(0, 0, w, h);
      const box = c.getBoundingClientRect();
      const hb = canvas.getBoundingClientRect();
      const k = w / Math.max(1, box.width);
      const cx = (hb.left - box.left + hb.width * 0.5 + hb.height * -0.24) * k;
      const cy = (hb.top - box.top + hb.height * 0.45) * k;
      ctx.strokeStyle = getComputedStyle(c).color;
      for (const t of taps) {
        const age = (clock - t) / 1000;
        if (age < 0) continue;
        const r = (0.05 + age * 0.17) * h;
        ctx.globalAlpha = 0.42 * Math.exp(-age * 0.36);
        ctx.lineWidth = Math.max(1, h * 0.0022);
        ctx.beginPath();
        for (let a = 0; a <= 90; a++) {
          const th = (a / 90) * Math.PI * 2;
          const q = r * (1 + 0.055 * Math.sin(2 * th + 0.6) + 0.022 * Math.sin(3 * th - 0.9));
          if (a) ctx.lineTo(cx + q * 0.95 * Math.cos(th), cy + q * Math.sin(th));
          else ctx.moveTo(cx + q * 0.95 * Math.cos(th), cy + q * Math.sin(th));
        }
        ctx.stroke();
      }
    };
    const paintHand = () => {
      if (gl) {
        const tall = canvas.clientWidth < canvas.clientHeight * 0.95 || window.innerWidth < 900;
        const v = tall ? VIEW_TALL : VIEW_WIDE;
        gl.draw(lm, look, { ...v, yaw: v.yaw + aim.x * 0.22, pitch: v.pitch + aim.y * 0.12 }, gl.software ? 0.5 : scale);
      } else {
        const { w, h } = fitCanvas(canvas);
        const ctx = canvas.getContext("2d");
        if (ctx) drawSolidHand(ctx, lm, w, h);
      }
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!seen) return;
      const dt = last ? Math.min(now - last, 120) : 16;
      last = now;
      const which = live.current.active;
      const changed = which !== shown;
      if (changed) {
        restart(which);
        // Without movement, show the finished recording at a wide-open tap.
        if (!live.current.playing) {
          feed(DUR);
          clock = DUR;
          const ev = moments[which].analysis.events[2];
          const at = moments[which].rec.frames.find((f) => f.t >= (ev?.t ?? 0));
          if (at?.hand) lm = at.hand.landmarks;
        }
      }
      const to = moments[which].look;
      const k = reduced ? 1 : 1 - Math.exp(-dt / 260);
      const far = Math.abs(look.night - to.night) + Math.abs(look.sun[0] - to.sun[0]) + Math.abs(look.body[0] - to.body[0]);
      look = { night: ease(look.night, to.night, k), sun: easeV(look.sun, to.sun, k), glow: easeV(look.glow, to.glow, k), paper: to.paper, body: easeV(look.body, to.body, k) };
      aim.x = ease(aim.x, aim.tx, 0.06);
      aim.y = ease(aim.y, aim.ty, 0.06);
      const moving = Math.abs(aim.x - aim.tx) + Math.abs(aim.y - aim.ty) > 0.002;
      if (live.current.playing) {
        if (i >= moments[shown].rec.frames.length) {
          hold += dt;
          clock += dt;
          if (hold > 1800) restart(which);
        } else {
          clock += dt;
          feed(clock);
        }
      } else if (!changed && far < 0.004 && !moving) return;
      // Slow graphics: fewer pixels first, then fewer frames.
      if (gl && !gl.software) {
        slow = dt > 27 ? slow + 1 : Math.max(0, slow - 0.25);
        if (slow > 14 && scale > 0.5) {
          scale = Math.max(0.5, scale * 0.8);
          slow = 0;
        }
      }
      paintRings();
      paintTrace();
      if (gl?.software && !changed && skip++ % 12) return;
      paintHand();
    };
    raf = requestAnimationFrame(loop);

    const io = new IntersectionObserver(([e]) => (seen = e.isIntersecting));
    if (stage.current) io.observe(stage.current);
    const move = (e: PointerEvent) => {
      if (reduced || e.pointerType !== "mouse") return;
      aim.tx = (e.clientX / window.innerWidth) * 2 - 1;
      aim.ty = (e.clientY / window.innerHeight) * 2 - 1;
    };
    const redraw = () => {
      if (!live.current.playing) shown = -1;
    };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("resize", redraw);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("resize", redraw);
    };
  }, [moments, stage, hand, rings, trace]);

  return { count, playing, toggle };
}
