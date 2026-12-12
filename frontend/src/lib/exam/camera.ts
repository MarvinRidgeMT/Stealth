"use client";

export class CameraError extends Error {
  constructor(readonly title: string, readonly help: string) {
    super(title);
  }
}

/** Opens the front camera. Video only: audio is never requested, and nothing is recorded. */
export async function openCamera(): Promise<MediaStream> {
  if (typeof window !== "undefined" && !window.isSecureContext) {
    throw new CameraError(
      "The camera needs a secure page.",
      "Open MotorPrint over https, or at http://localhost on this computer.",
    );
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new CameraError(
      "This browser can't use the camera.",
      "Try a recent version of Chrome, Edge, Safari or Firefox.",
    );
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: "user",
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 30, min: 15 },
      },
    });
  } catch (err) {
    throw cameraError(err);
  }
}

export function cameraError(err: unknown): CameraError {
  const name = err instanceof DOMException || err instanceof Error ? err.name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return new CameraError(
        "Camera access is turned off for this page.",
        "Select the camera icon in your browser's address bar, choose Allow, then select Try again.",
      );
    case "NotFoundError":
    case "OverconstrainedError":
      return new CameraError(
        "No camera was found.",
        "Connect a camera, or open MotorPrint on a phone or laptop with a front camera.",
      );
    case "NotReadableError":
    case "AbortError":
      return new CameraError(
        "Another app is using the camera.",
        "Close video calls or other camera apps, then select Try again.",
      );
    default:
      return new CameraError("The camera didn't start.", "Reload the page and try again.");
  }
}

export function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}
