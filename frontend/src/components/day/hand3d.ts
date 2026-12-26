import type { Pt } from "@motorprint/core";
import { fitCanvas } from "@/lib/exam/drawing";
import { drawSolidHand } from "@/lib/exam/drawnHand";
import { FRAG, handJoints, rawJoints, VERT } from "./handShader";

export type Look = {
  night: number; // 0 = ink on paper, 1 = lit lines on a dark hand
  sun: [number, number, number];
  glow: [number, number, number];
  paper: [number, number, number];
  body: [number, number, number];
};
export type View = { turn: number; yaw: number; pitch: number; size: number; x: number; y: number };

const LINE_DAY = [0.075, 0.115, 0.23];
const LINE_NIGHT = [0.97, 0.9, 0.8];

const cache = new WeakMap<HTMLCanvasElement, ReturnType<typeof build>>();

/** One renderer per canvas, kept for the canvas's life: a lost context can't be reopened on the same element. */
export function createHand(canvas: HTMLCanvasElement) {
  if (!cache.has(canvas)) cache.set(canvas, build(canvas));
  return cache.get(canvas)!;
}

const NIGHT: Look = { night: 1, sun: [-0.6, 0.45, 0.6], glow: [1, 0.56, 0.3], paper: [0.985, 0.95, 0.885], body: [0.045, 0.07, 0.155] };

const calm = new WeakMap<HTMLCanvasElement, Pt[]>();

/** The hand for tool pages, on a night panel. Falls back to a flat hand without WebGL2. */
export function paintHand(canvas: HTMLCanvasElement, points: Pt[], left = false, tapping = true) {
  // Camera noise belongs in the measurement, not in the picture: only the picture is smoothed.
  const prev = calm.get(canvas);
  const lm = prev && prev.length === points.length ? points.map((p, i) => { const k = tapping && (i === 4 || i === 8) ? 0.6 : 0.14; return { ...p, x: prev[i].x + (p.x - prev[i].x) * (tapping ? k : 0.8), y: prev[i].y + (p.y - prev[i].y) * (tapping ? k : 0.8) }; }) : points;
  calm.set(canvas, lm);
  const gl = createHand(canvas);
  if (!gl) {
    const { w, h } = fitCanvas(canvas);
    const ctx = canvas.getContext("2d");
    if (ctx) drawSolidHand(ctx, lm, w, h);
    return;
  }
  // The model is a right hand; a left hand is its mirror image.
  canvas.style.transform = left ? "scaleX(-1)" : "";
  const pts = left ? lm.map((p) => ({ ...p, x: 1 - p.x })) : lm;
  const view = tapping ? { turn: 0.5, yaw: -0.5, pitch: 0.12, size: 2.7, x: -0.36, y: 0.92 } : { turn: 0.18, yaw: -0.25, pitch: 0.08, size: 3, x: -0.12, y: 0.75 };
  gl.draw(pts, NIGHT, view, gl.software ? 1 : Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2), !tapping);
}

/** Small WebGL2 renderer for the hand. Returns null where WebGL2 is missing, so the caller can draw a flat hand. */
function build(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: "high-performance" });
  if (!gl) return null;
  const make = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.warn("hand shader:", gl.getProgramInfoLog(prog));
    return null;
  }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(prog, 0, "p");
  gl.vertexAttribPointer(gl.getAttribLocation(prog, "p"), 2, gl.FLOAT, false, 0, 0);
  const u = (n: string) => gl.getUniformLocation(prog, n);
  const at = Object.fromEntries(["J", "R", "C", "S", "night", "touch", "F", "M", "L", "lineDay", "paper", "lineNight", "body", "glow"].map((n) => [n, u(n)]));
  const joints = new Float32Array(63);
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const software = /swiftshader|llvmpipe|software|basic render/i.test(info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "");

  return {
    software,
    draw(lm: Pt[], look: Look, view: View, scale: number, raw = false) {
      const w = Math.max(1, Math.round(canvas.clientWidth * scale));
      const h = Math.max(1, Math.round(canvas.clientHeight * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const gap = raw ? rawJoints(lm, joints) : handJoints(lm, joints);
      gl.viewport(0, 0, w, h);
      gl.uniform3fv(at.J, joints);
      gl.uniform2f(at.R, w, h);
      gl.uniform2f(at.C, view.x, view.y);
      gl.uniform1f(at.S, view.size);
      gl.uniform1f(at.F, 25 * Math.min(1, Math.max(0.5, (canvas.clientHeight / 700) * (3 / view.size)))); // fewer lines on small canvases, so they stay crisp
      gl.uniform1f(at.night, look.night);
      gl.uniform1f(at.touch, Math.max(0, 1 - gap / 0.42));
      // Column-major rotation from view space to hand space: roll, then turn about the forearm, then tilt.
      const [cr, sr, cy, sy, cp, sp] = [Math.cos(view.turn), Math.sin(view.turn), Math.cos(view.yaw), Math.sin(view.yaw), Math.cos(view.pitch), Math.sin(view.pitch)];
      const rot = (v: number[]) => {
        const [x, y0, z0] = v;
        const y = y0 * cp - z0 * sp;
        const z = y0 * sp + z0 * cp;
        const x1 = x * cr + y * sr;
        const y1 = -x * sr + y * cr;
        return [x1 * cy + z * sy, y1, -x1 * sy + z * cy];
      };
      gl.uniformMatrix3fv(at.M, false, new Float32Array([...rot([1, 0, 0]), ...rot([0, 1, 0]), ...rot([0, 0, 1])]));
      gl.uniform3fv(at.L, look.sun);
      gl.uniform3fv(at.lineDay, LINE_DAY);
      gl.uniform3fv(at.lineNight, LINE_NIGHT);
      gl.uniform3fv(at.paper, look.paper);
      gl.uniform3fv(at.body, look.body);
      gl.uniform3fv(at.glow, look.glow);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
