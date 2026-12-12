"use client";

export function canSpeak() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/** Best installed voice for a BCP-47 tag ("es-ES"), falling back to any voice of the same language ("es-*"). */
export function pickVoice(lang: string): SpeechSynthesisVoice | null {
  if (!canSpeak()) return null;
  const voices = window.speechSynthesis.getVoices();
  const lower = lang.toLowerCase();
  const base = lower.split("-")[0];
  return (
    voices.find((v) => v.lang.toLowerCase() === lower) ??
    voices.find((v) => v.lang.toLowerCase().replace("_", "-").startsWith(`${base}-`) || v.lang.toLowerCase() === base) ??
    null
  );
}

/** Whether this device can speak the language. English is assumed available wherever speech exists. */
export function hasVoiceFor(lang: string): boolean {
  if (!canSpeak()) return false;
  if (lang.startsWith("en")) return true;
  return pickVoice(lang) !== null;
}

/** Calls back when the browser's voice list loads (it is often empty on first read). */
export function onVoicesChanged(cb: () => void): () => void {
  if (!canSpeak()) return () => {};
  const synth = window.speechSynthesis;
  synth.addEventListener?.("voiceschanged", cb);
  return () => synth.removeEventListener?.("voiceschanged", cb);
}

/**
 * Speaks a short instruction. Resolves when finished, or after a timeout if the voice never ends.
 * With no installed voice for a non-English language it stays silent (the instruction is on screen).
 */
export function speak(text: string, enabled: boolean, maxMs = 6000, lang = "en-US"): Promise<void> {
  if (!enabled || !canSpeak()) return Promise.resolve();
  const voice = pickVoice(lang);
  if (!voice && !lang.startsWith("en")) return Promise.resolve();
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.95;
    u.lang = lang;
    if (voice) u.voice = voice;
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    u.onend = finish;
    u.onerror = finish;
    window.setTimeout(finish, maxMs);
    synth.speak(u);
  });
}

export function stopSpeaking() {
  if (canSpeak()) window.speechSynthesis.cancel();
}
