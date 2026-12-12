import { FRAME_WIDTH_PX, QUALITY, type Pt } from "@motorprint/core";

/** Hand size: wrist (0) to middle-finger knuckle (9), computed exactly as motor-core's quality check does. */
export function handScalePx(lm: Pt[]): number {
  const a = lm[0];
  const b = lm[9];
  if (!a || !b) return 0;
  return Math.hypot(a.x - b.x, a.y - b.y) * FRAME_WIDTH_PX;
}

/** Thumb tip (4) to index tip (8), divided by hand size so it does not depend on distance from the camera. */
export function pinchDistance(lm: Pt[]): number | null {
  const t = lm[4];
  const i = lm[8];
  const a = lm[0];
  const b = lm[9];
  if (!t || !i || !a || !b) return null;
  const scale = Math.hypot(a.x - b.x, a.y - b.y);
  if (scale <= 0) return null;
  return Math.hypot(t.x - i.x, t.y - i.y) / scale;
}

export type LiveQuality = {
  handSeen: number; // fraction of the last second with a hand
  scalePx: number;
  fps: number;
  ok: boolean;
  /** Which message applies; pages translate it with the `quality.<code>` string. */
  code: "ok" | "slow" | "noHand" | "closer" | "further";
  message: string;
};

// Same thresholds the final quality check in motor-core uses.
export const MIN_SCALE = QUALITY.minScalePx;
export const MAX_SCALE = QUALITY.maxScalePx;
export const MIN_FPS = QUALITY.minFps;

export function judge(handSeen: number, scalePx: number, fps: number): LiveQuality {
  let message = "Ready. Your hand is clearly in view.";
  let ok = true;
  let code: LiveQuality["code"] = "ok";
  if (fps > 0 && fps < MIN_FPS) {
    ok = false;
    code = "slow";
    message = `The camera is running slowly (${Math.round(fps)} frames a second). Close other tabs or apps.`;
  }
  if (handSeen < 0.8) {
    ok = false;
    code = "noHand";
    message = "Hold one hand up inside the outline, palm facing the camera.";
  } else if (scalePx < MIN_SCALE) {
    ok = false;
    code = "closer";
    message = "Move your hand a little closer to the camera.";
  } else if (scalePx > MAX_SCALE) {
    ok = false;
    code = "further";
    message = "Move your hand a little further from the camera.";
  }
  return { handSeen, scalePx, fps, ok, code, message };
}
