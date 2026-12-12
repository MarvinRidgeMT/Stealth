/**
 * Turns per-frame capture times (requestVideoFrameCallback captureTime / mediaTime, or performance.now() as a
 * fallback) into one strictly increasing timeline in milliseconds, which MediaPipe's detectForVideo needs.
 * Spacing between frames is kept exactly; when a new stream starts (reset) or its clock jumps back, the
 * timeline is re-anchored one frame after the last timestamp.
 */
export function createFrameClock(frameMs = 1000 / 30) {
  let last = 0;
  let lastCapture = Number.NEGATIVE_INFINITY;
  let offset: number | null = null;
  return {
    reset() {
      offset = null;
      lastCapture = Number.NEGATIVE_INFINITY;
    },
    /** Returns the timeline time for this frame, or null if it is the same frame again. */
    map(capture: number): number | null {
      if (capture === lastCapture) return null;
      if (offset === null || capture < lastCapture) offset = last + frameMs - capture;
      lastCapture = capture;
      let t = capture + offset;
      if (t <= last) t = last + 0.01;
      last = t;
      return t;
    },
  };
}

type VfcVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number; captureTime?: number }) => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

/**
 * Calls onFrame once per new video frame with its capture time in ms. Uses requestVideoFrameCallback when the
 * browser has it (capture time, not paint time), otherwise requestAnimationFrame + currentTime de-duplication.
 * Returns a stop function.
 */
export function runFrameLoop(video: HTMLVideoElement, onFrame: (captureMs: number) => void): () => void {
  const v = video as VfcVideo;
  let stopped = false;
  let id = 0;
  if (typeof v.requestVideoFrameCallback === "function") {
    const step = (_now: number, meta: { mediaTime: number; captureTime?: number }) => {
      if (stopped) return;
      id = v.requestVideoFrameCallback!(step);
      onFrame(meta.captureTime ?? meta.mediaTime * 1000);
    };
    id = v.requestVideoFrameCallback(step);
    return () => {
      stopped = true;
      v.cancelVideoFrameCallback?.(id);
    };
  }
  let lastVideoTime = -1;
  const tick = () => {
    if (stopped) return;
    id = requestAnimationFrame(tick);
    if (v.readyState < 2 || v.currentTime === lastVideoTime) return;
    lastVideoTime = v.currentTime;
    onFrame(performance.now());
  };
  id = requestAnimationFrame(tick);
  return () => {
    stopped = true;
    cancelAnimationFrame(id);
  };
}
