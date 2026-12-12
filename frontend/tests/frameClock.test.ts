import { test } from "node:test";
import assert from "node:assert/strict";
import { createFrameClock } from "../src/lib/exam/frameClock.ts";

test("keeps capture-time spacing and is strictly increasing", () => {
  const c = createFrameClock();
  const a = c.map(1000)!;
  const b = c.map(1033.3)!;
  const d = c.map(1066.6)!;
  assert.ok(Math.abs(b - a - 33.3) < 1e-6);
  assert.ok(Math.abs(d - b - 33.3) < 1e-6);
});

test("a repeated frame time is skipped", () => {
  const c = createFrameClock();
  c.map(500);
  assert.equal(c.map(500), null);
});

test("a new stream whose clock restarts stays monotonic", () => {
  const c = createFrameClock();
  c.map(10_000);
  const last = c.map(10_033)!;
  c.reset();
  const first = c.map(0)!;
  assert.ok(first > last);
  const next = c.map(33)!;
  assert.ok(Math.abs(next - first - 33) < 1e-6);
});

test("time going backwards without reset re-anchors instead of breaking order", () => {
  const c = createFrameClock();
  const a = c.map(5000)!;
  const b = c.map(10)!;
  assert.ok(b > a);
});
