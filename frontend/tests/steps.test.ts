import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSteps, HAND_TASKS, isCycleTask } from "../src/lib/exam/steps.ts";

test("both hands: 5 tasks per hand, right first, then voice last", () => {
  const s = buildSteps("both");
  assert.equal(s.length, 11);
  assert.deepEqual(s.slice(0, 5).map((x) => x.kind === "hand" && x.hand), Array(5).fill("right"));
  assert.deepEqual(s.slice(5, 10).map((x) => x.kind === "hand" && x.hand), Array(5).fill("left"));
  assert.deepEqual(s.slice(0, 5).map((x) => x.kind === "hand" && x.task), [...HAND_TASKS]);
  assert.equal(s[10].kind, "voice");
});

test("one hand: 5 tasks then voice", () => {
  const s = buildSteps("left");
  assert.equal(s.length, 6);
  assert.ok(s.slice(0, 5).every((x) => x.kind === "hand" && x.hand === "left"));
});

test("cycle tasks are tap, openclose, pronation", () => {
  assert.deepEqual(HAND_TASKS.filter(isCycleTask), ["tap", "openclose", "pronation"]);
});
