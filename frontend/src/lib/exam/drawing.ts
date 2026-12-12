import type { Pt } from "@motorprint/core";
import { HAND_EDGES } from "./handTracker";

const SIGNAL = "#e0a526";
const PANEL = "#0c2a31";

/** Draws the hand skeleton on the overlay canvas (same pixel size as the video). */
export function drawHand(canvas: HTMLCanvasElement, lm: Pt[] | null, ok: boolean) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  if (!lm) return;
  const lw = Math.max(2, w / 220);
  ctx.lineCap = "round";
  ctx.strokeStyle = ok ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.6)";
  ctx.lineWidth = lw;
  ctx.beginPath();
  for (const [a, b] of HAND_EDGES) {
    ctx.moveTo(lm[a].x * w, lm[a].y * h);
    ctx.lineTo(lm[b].x * w, lm[b].y * h);
  }
  ctx.stroke();
  for (let i = 0; i < lm.length; i++) {
    const key = i === 4 || i === 8;
    ctx.beginPath();
    ctx.arc(lm[i].x * w, lm[i].y * h, key ? lw * 3 : lw * 1.6, 0, Math.PI * 2);
    ctx.fillStyle = key ? SIGNAL : "#ffffff";
    ctx.fill();
  }
  // Thumb–index line: the distance being measured.
  ctx.strokeStyle = SIGNAL;
  ctx.lineWidth = lw * 1.4;
  ctx.setLineDash([lw * 2, lw * 2]);
  ctx.beginPath();
  ctx.moveTo(lm[4].x * w, lm[4].y * h);
  ctx.lineTo(lm[8].x * w, lm[8].y * h);
  ctx.stroke();
  ctx.setLineDash([]);
}

export type TracePoint = { t: number; d: number | null };

/** Sizes a canvas to its CSS box at device pixel ratio. Returns the CSS size. */
export function fitCanvas(canvas: HTMLCanvasElement) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return { w, h, dpr };
}

/**
 * Lightweight live line chart of thumb–index distance over the last `windowMs`.
 * `taps` are times (same clock as points) where a tap was counted.
 */
export function drawTrace(canvas: HTMLCanvasElement, points: TracePoint[], taps: number[], now: number, windowMs = 6000) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { w, h, dpr } = fitCanvas(canvas);
  ctx.fillStyle = PANEL;
  ctx.fillRect(0, 0, w, h);
  const pad = 8 * dpr;
  const t0 = now - windowMs;
  let max = 1.2;
  for (const p of points) if (p.d != null && p.d > max) max = p.d;
  const x = (t: number) => pad + ((t - t0) / windowMs) * (w - pad * 2);
  const y = (d: number) => h - pad - (d / max) * (h - pad * 2);

  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = dpr;
  ctx.beginPath();
  ctx.moveTo(pad, h - pad);
  ctx.lineTo(w - pad, h - pad);
  ctx.stroke();

  ctx.strokeStyle = "rgba(224,165,38,0.45)";
  for (const t of taps) {
    if (t < t0) continue;
    ctx.beginPath();
    ctx.moveTo(x(t), pad);
    ctx.lineTo(x(t), h - pad);
    ctx.stroke();
  }

  ctx.strokeStyle = SIGNAL;
  ctx.lineWidth = 2.5 * dpr;
  ctx.lineJoin = "round";
  ctx.beginPath();
  let pen = false;
  for (const p of points) {
    if (p.t < t0 || p.d == null) {
      pen = false;
      continue;
    }
    if (!pen) ctx.moveTo(x(p.t), y(p.d));
    else ctx.lineTo(x(p.t), y(p.d));
    pen = true;
  }
  ctx.stroke();
}
