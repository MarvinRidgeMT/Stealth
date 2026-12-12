"use client";
import type { HandLandmarker, HandLandmarkerResult } from "@mediapipe/tasks-vision";

/** Keep in sync with the installed @mediapipe/tasks-vision version (package.json). */
export const MEDIAPIPE_VERSION = "0.10.35";
const WASM_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

export type Tracker = {
  landmarker: HandLandmarker;
  delegate: "GPU" | "CPU";
};

/** Loads MediaPipe HandLandmarker in VIDEO mode, GPU first with a CPU fallback. Runs fully on-device. */
export async function createHandTracker(): Promise<Tracker> {
  const { FilesetResolver, HandLandmarker } = await import("@mediapipe/tasks-vision");
  const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
  const make = (delegate: "GPU" | "CPU") =>
    HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: "VIDEO",
      numHands: 1,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  try {
    return { landmarker: await make("GPU"), delegate: "GPU" };
  } catch (gpuErr) {
    console.warn("MotorPrint: GPU delegate unavailable, using CPU", gpuErr);
    return { landmarker: await make("CPU"), delegate: "CPU" };
  }
}

export type { HandLandmarkerResult };

/** MediaPipe hand skeleton (21 landmarks). */
export const HAND_EDGES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];
