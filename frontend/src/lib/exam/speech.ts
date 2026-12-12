"use client";

export function canSpeak() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/** Speaks a short instruction. Resolves when finished, or after a timeout if the voice never ends. */
export function speak(text: string, enabled: boolean, maxMs = 6000): Promise<void> {
  if (!enabled || !canSpeak()) return Promise.resolve();
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.95;
    u.lang = "en-US";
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
