/**
 * Handedness for recorded frames.
 * MediaPipe labels hands as if the image were mirrored (a selfie view). We pass it the raw, unmirrored camera frame
 * (the mirror is CSS only), so its label is the opposite of the real hand. Frames are therefore labelled from the
 * hand the person selected, and the detected label (inverted) is only used to warn when it disagrees.
 */
export type HandSide = "left" | "right";
export type Label = "Left" | "Right";

export function handLabel(selected: HandSide): Label {
  return selected === "left" ? "Left" : "Right";
}

/** MediaPipe label on an unmirrored frame -> the real hand. */
export function mirrorLabel(mediapipeLabel: string): Label {
  return mediapipeLabel === "Left" ? "Right" : "Left";
}

/** True when most detections (after inverting) say the other hand. Needs a few detections before it warns. */
export function handMismatch(mediapipeLabels: readonly string[], selected: HandSide, minDetections = 5): boolean {
  if (mediapipeLabels.length < minDetections) return false;
  const want = handLabel(selected);
  const agree = mediapipeLabels.filter((l) => mirrorLabel(l) === want).length;
  return agree * 2 < mediapipeLabels.length;
}
