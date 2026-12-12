import { test } from "node:test";
import assert from "node:assert/strict";
import { handLabel, mirrorLabel, handMismatch } from "../src/lib/exam/handedness.ts";

test("frame handedness comes from the selected hand", () => {
  assert.equal(handLabel("right"), "Right");
  assert.equal(handLabel("left"), "Left");
});

test("MediaPipe labels assume a mirrored image, so raw-frame labels are inverted", () => {
  assert.equal(mirrorLabel("Left"), "Right");
  assert.equal(mirrorLabel("Right"), "Left");
});

test("mismatch when most detected (inverted) labels disagree with the selected hand", () => {
  // Real right hand, unmirrored frames: MediaPipe says "Left" most of the time.
  assert.equal(handMismatch(["Left", "Left", "Left", "Right", "Left", "Left"], "right"), false);
  assert.equal(handMismatch(["Right", "Right", "Right", "Right", "Left", "Right"], "right"), true);
  assert.equal(handMismatch(["Right", "Right", "Right", "Right", "Right", "Right"], "left"), false);
});

test("no warning with too few detections", () => {
  assert.equal(handMismatch(["Right", "Right"], "right"), false);
  assert.equal(handMismatch([], "left"), false);
});
