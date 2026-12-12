import type { Key } from "./i18n-strings";

/** Camera and microphone errors carry English text; this maps each known title to its translated title and help. */
const BY_TITLE: Record<string, [Key, Key]> = {
  "The camera needs a secure page.": ["err.secure.t", "err.secure.h"],
  "This browser can't use the camera.": ["err.noBrowserCam.t", "err.noBrowserCam.h"],
  "Camera access is turned off for this page.": ["err.camOff.t", "err.camOff.h"],
  "No camera was found.": ["err.noCam.t", "err.noCam.h"],
  "Another app is using the camera.": ["err.camBusy.t", "err.camBusy.h"],
  "The camera didn't start.": ["err.camFail.t", "err.reload"],
  "Microphone access is turned off for this page.": ["err.micOff.t", "err.micOff.h"],
  "No microphone was found.": ["err.noMic.t", "err.noMic.h"],
  "Another app is using the microphone.": ["err.micBusy.t", "err.micBusy.h"],
  "The microphone didn't start.": ["err.micFail.t", "err.reload"],
  "This browser can't use the microphone.": ["err.noBrowserMic.t", "err.noBrowserCam.h"],
  "The hand tracker didn't load.": ["err.tracker.t", "err.tracker.h"],
};

export function localizeProblem(
  p: { title: string; help: string },
  t: (k: Key, v?: Record<string, string | number>) => string,
): { title: string; help: string } {
  const k = BY_TITLE[p.title];
  return k ? { title: t(k[0]), help: t(k[1]) } : p;
}
