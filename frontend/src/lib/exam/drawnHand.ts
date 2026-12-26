import type { Pt } from "@motorprint/core";

const FINGERS = [
  [0, 1, 2, 3, 4],
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
];
const PALM = [0, 1, 2, 5, 9, 13, 17];

/** Draws landmarks as a solid hand (for made-up recordings, where there is no video behind them). */
export function drawSolidHand(ctx: CanvasRenderingContext2D, lm: Pt[], w: number, h: number, tips = true) {
  ctx.clearRect(0, 0, w, h);
  // Fit the hand's own box to the canvas. Landmarks are in a 4:3 frame.
  const S = h * 1.95;
  const X = (p: Pt) => w * 0.55 + (p.x - 0.5) * S * (4 / 3);
  const Y = (p: Pt) => h * 0.9 + (p.y - 0.72) * S;
  const unit = Math.hypot(X(lm[9]) - X(lm[0]), Y(lm[9]) - Y(lm[0]));
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.fillStyle = ctx.strokeStyle = "#f7ead6";
  ctx.lineWidth = unit * 0.3;
  ctx.beginPath();
  PALM.forEach((i, k) => (k ? ctx.lineTo(X(lm[i]), Y(lm[i])) : ctx.moveTo(X(lm[i]), Y(lm[i]))));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Heel of the hand and wrist, running off the bottom edge.
  const mid = { x: (X(lm[5]) + X(lm[17])) / 2, y: (Y(lm[5]) + Y(lm[17])) / 2 };
  ctx.lineWidth = unit * 0.62;
  ctx.beginPath();
  ctx.moveTo(mid.x, mid.y + unit * 0.45);
  ctx.lineTo(X(lm[0]) + unit * 0.02, h + unit);
  ctx.stroke();
  FINGERS.forEach((f, n) => {
    ctx.lineWidth = unit * (n === 0 ? 0.27 : 0.23);
    ctx.beginPath();
    f.forEach((i, k) => (k ? ctx.lineTo(X(lm[i]), Y(lm[i])) : ctx.moveTo(X(lm[i]), Y(lm[i]))));
    ctx.stroke();
  });
  if (!tips) return;
  // The two fingertips and the distance between them.
  const a = lm[4];
  const b = lm[8];
  ctx.strokeStyle = "#ff9a5c";
  ctx.lineWidth = unit * 0.05;
  ctx.setLineDash([unit * 0.07, unit * 0.09]);
  ctx.beginPath();
  ctx.moveTo(X(a), Y(a));
  ctx.lineTo(X(b), Y(b));
  ctx.stroke();
  ctx.setLineDash([]);
  for (const p of [a, b]) {
    ctx.beginPath();
    ctx.arc(X(p), Y(p), unit * 0.085, 0, Math.PI * 2);
    ctx.fillStyle = "#ff9a5c";
    ctx.fill();
  }
}
