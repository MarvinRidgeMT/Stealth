import { test } from "node:test";
import assert from "node:assert/strict";
import { steadiness } from "../src/lib/exam/steadiness.ts";

const gen = (ampl: number, hz: number, fps = 30, ms = 2000) =>
  Array.from({ length: Math.round((ms / 1000) * fps) }, (_, i) => {
    const t = (i * 1000) / fps;
    return { t, x: 0.5 + ampl * Math.sin((2 * Math.PI * hz * t) / 1000), y: 0.5 };
  });

test("a still hand is steady", () => {
  const r = steadiness(gen(0, 5), 0.2);
  assert.equal(r.level, "steady");
  assert.ok(r.jitter < 0.01);
});

test("a 5 Hz shake of 3% of the frame on a 0.2 hand scale is more shaking", () => {
  const r = steadiness(gen(0.03, 5), 0.2);
  assert.equal(r.level, "more");
});

test("a small 5 Hz shake is some shaking", () => {
  const r = steadiness(gen(0.01, 5), 0.2);
  assert.equal(r.level, "some");
});

test("a slow drift is not shaking", () => {
  const pts = Array.from({ length: 60 }, (_, i) => ({ t: (i * 1000) / 30, x: 0.4 + i * 0.002, y: 0.5 }));
  assert.equal(steadiness(pts, 0.2).level, "steady");
});

test("landmark jitter on a still hand (0.2% of frame, random) stays steady", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const pts = Array.from({ length: 60 }, (_, i) => ({ t: (i * 1000) / 30, x: 0.5 + 0.002 * rnd(), y: 0.5 + 0.002 * rnd() }));
  assert.equal(steadiness(pts, 0.19).level, "steady");
});

test("too few points or no scale returns null level", () => {
  assert.equal(steadiness([], 0.2).level, null);
  assert.equal(steadiness(gen(0.02, 5), 0).level, null);
});
