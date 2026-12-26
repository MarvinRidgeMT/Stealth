"use client";
import { VOICE_LINES } from "./voiceLines";

/** One reused element: phones only let an element play later if it was first started by a press. */
let player: HTMLAudioElement | null = null;
const recorded = (text: string, lang: string) => VOICE_LINES[lang.split("-")[0].toLowerCase()]?.[text];

/** Call from a press (turning the camera on), so the recorded voice may play later without one. */
export function unlockVoice(lang = "en-US") {
  if (typeof Audio === "undefined") return;
  player ??= new Audio();
  const p = player;
  const first = Object.values(VOICE_LINES[lang.split("-")[0].toLowerCase()] ?? {})[0];
  if (!first) return;
  p.muted = true;
  p.src = `/voice/${first}`;
  void p.play().then(() => p.pause(), () => {}).finally(() => { p.muted = false; });
  // Fetch the rest now, so nothing waits on the network mid-test.
  for (const f of Object.values(VOICE_LINES[lang.split("-")[0].toLowerCase()] ?? {})) void fetch(`/voice/${f}`).catch(() => {});
}

export function canSpeak() {
  return typeof window !== "undefined" && ("speechSynthesis" in window || typeof Audio !== "undefined");
}

/** Best installed voice for a BCP-47 tag ("es-ES"), falling back to any voice of the same language ("es-*"). */
export function pickVoice(lang: string): SpeechSynthesisVoice | null {
  if (!canSpeak() || !("speechSynthesis" in window)) return null;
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
  if (VOICE_LINES[lang.split("-")[0].toLowerCase()]) return true;
  if (lang.startsWith("en")) return true;
  return pickVoice(lang) !== null;
}

/** Calls back when the browser's voice list loads (it is often empty on first read). */
export function onVoicesChanged(cb: () => void): () => void {
  if (!canSpeak() || !("speechSynthesis" in window)) return () => {};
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
  const file = recorded(text, lang);
  if (file) return playLine(file, maxMs, () => speakWithDevice(text, maxMs, lang));
  return speakWithDevice(text, maxMs, lang);
}

/** Plays a recorded instruction; if the file can't play, the device's own voice says it instead. */
function playLine(file: string, maxMs: number, fallback: () => Promise<void>): Promise<void> {
  return new Promise((resolve) => {
    player ??= new Audio();
    const p = player;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      p.onended = p.onerror = p.onpause = null;
      resolve();
    };
    const fail = () => {
      if (done) return;
      p.onended = p.onerror = p.onpause = null;
      done = true;
      void fallback().then(resolve);
    };
    p.onended = p.onerror = p.onpause = null;
    p.pause();
    p.muted = false;
    p.src = `/voice/${file}`;
    p.onended = finish;
    p.onerror = fail;
    window.setTimeout(finish, maxMs + 1500);
    p.play().then(() => { if (!done) p.onpause = finish; }, (e: unknown) => ((e as DOMException)?.name === "AbortError" ? finish() : fail()));
  });
}

function speakWithDevice(text: string, maxMs: number, lang: string): Promise<void> {
  if (!("speechSynthesis" in window)) return Promise.resolve();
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
  player?.pause();
  if (canSpeak() && "speechSynthesis" in window) window.speechSynthesis.cancel();
}
