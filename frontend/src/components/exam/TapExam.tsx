"use client";
import { analyze, TapStream, type Analysis, type Frame, type Recording } from "@motorprint/core";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Disclaimer } from "@/components/Disclaimer";
import { Alert, Button, Spinner } from "@/components/ui";
import { ApiError, saveSession } from "@/lib/api";
import { CameraError, openCamera, stopStream } from "@/lib/exam/camera";
import { drawHand, drawTrace, type TracePoint } from "@/lib/exam/drawing";
import { createHandTracker, type Tracker } from "@/lib/exam/handTracker";
import { handScalePx, judge, pinchDistance, type LiveQuality } from "@/lib/exam/quality";
import { canSpeak, speak, stopSpeaking } from "@/lib/exam/speech";
import { ResultCard } from "./ResultCard";

type Phase = "intro" | "starting" | "error" | "preview" | "countdown" | "recording" | "analyzing" | "result";
type Hand = "left" | "right";

const INSTRUCTION = "Tap your index finger and thumb together, as fast and as wide as you can.";
const TRACE_WINDOW_MS = 6000;

export function TapExam() {
  const [phase, setPhase] = useState<Phase>("intro");
  const [error, setError] = useState<{ title: string; help: string } | null>(null);
  const [hand, setHand] = useState<Hand>("right");
  const [durationS, setDurationS] = useState<10 | 20>(10);
  const [voice, setVoice] = useState(true);
  const [speechOk, setSpeechOk] = useState(false);
  const [quality, setQuality] = useState<LiveQuality | null>(null);
  const [delegate, setDelegate] = useState<string>("");
  const [countdown, setCountdown] = useState(3);
  const [tapCount, setTapCount] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(10);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [save, setSave] = useState<{ state: "idle" | "saving" | "saved" | "error"; msg?: string; patientId?: string }>({
    state: "idle",
  });

  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const traceRef = useRef<HTMLCanvasElement>(null);
  const resultHeadingRef = useRef<HTMLDivElement>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<Tracker | null>(null);
  const rafRef = useRef<number | null>(null);
  const phaseRef = useRef<Phase>("intro");
  const handRef = useRef<Hand>("right");
  const durationRef = useRef(10000);
  const lastVideoTimeRef = useRef(-1);
  const lastTsRef = useRef(0);
  const fpsRef = useRef(0);
  const seenRef = useRef<{ t: number; seen: boolean }[]>([]);
  const scaleRef = useRef(0);
  const qualityAtRef = useRef(0);
  const framesRef = useRef<Frame[]>([]);
  const recStartRef = useRef(0);
  const tapStreamRef = useRef<TapStream | null>(null);
  const tracePtsRef = useRef<TracePoint[]>([]);
  const tapTimesRef = useRef<number[]>([]);
  const lastCountRef = useRef(0);
  const lastSecondRef = useRef(-1);
  const timersRef = useRef<number[]>([]);

  const go = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);

  const voiceRef = useRef(true);
  useEffect(() => {
    handRef.current = hand;
  }, [hand]);
  useEffect(() => {
    voiceRef.current = voice;
  }, [voice]);
  useEffect(() => {
    setSpeechOk(canSpeak());
  }, []);
  useEffect(() => {
    durationRef.current = durationS * 1000;
  }, [durationS]);

  const clearTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  const finishRecording = useCallback(() => {
    const frames = framesRef.current;
    const durationMs = Math.round(frames.length ? frames[frames.length - 1].t : durationRef.current);
    const fps = durationMs > 0 ? Math.round((frames.length / (durationMs / 1000)) * 10) / 10 : 0;
    const rec: Recording = { version: 1, task: "tap", hand: handRef.current, fps, durationMs, frames };
    go("analyzing");
    void speak("Stop. Well done.", voiceRef.current, 2500);
    // Let the "Measuring" state paint before running the analysis.
    window.setTimeout(() => {
      try {
        const a = analyze(rec);
        setRecording(rec);
        setAnalysis(a);
        go("result");
      } catch (err) {
        console.error(err);
        setRecording(rec);
        setError({ title: "The recording couldn't be measured.", help: "Try the test again with your whole hand in view." });
        go("error");
      }
    }, 60);
  }, [go]);

  /** Per-video-frame work: detect, draw, quality, and (while recording) collect frames + live taps. */
  const tick = useCallback(() => {
    rafRef.current = requestAnimationFrame(tick);
    const video = videoRef.current;
    const tracker = trackerRef.current;
    if (!video || !tracker || video.readyState < 2) return;
    if (video.currentTime === lastVideoTimeRef.current) return;
    lastVideoTimeRef.current = video.currentTime;

    let now = performance.now();
    if (now <= lastTsRef.current) now = lastTsRef.current + 0.01;
    const dt = lastTsRef.current ? now - lastTsRef.current : 0;
    lastTsRef.current = now;
    if (dt > 0 && dt < 1000) {
      const inst = 1000 / dt;
      fpsRef.current = fpsRef.current ? fpsRef.current * 0.9 + inst * 0.1 : inst;
    }

    let result;
    try {
      result = tracker.landmarker.detectForVideo(video, now);
    } catch (err) {
      console.warn("detectForVideo failed", err);
      return;
    }
    const raw = result.landmarks?.[0];
    const cat = result.handedness?.[0]?.[0];
    const lm = raw ? raw.map((p) => ({ x: p.x, y: p.y, z: p.z })) : null;

    // Rolling one-second visibility window and hand size.
    const seen = seenRef.current;
    seen.push({ t: now, seen: !!lm });
    while (seen.length && now - seen[0].t > 1000) seen.shift();
    if (lm) scaleRef.current = scaleRef.current ? scaleRef.current * 0.8 + handScalePx(lm) * 0.2 : handScalePx(lm);
    const seenFrac = seen.filter((s) => s.seen).length / Math.max(seen.length, 1);
    const q = judge(seenFrac, lm ? scaleRef.current : 0, fpsRef.current);

    const overlay = overlayRef.current;
    if (overlay) {
      if (overlay.width !== video.videoWidth) overlay.width = video.videoWidth;
      if (overlay.height !== video.videoHeight) overlay.height = video.videoHeight;
      drawHand(overlay, lm, q.ok);
    }

    if (now - qualityAtRef.current > 250) {
      qualityAtRef.current = now;
      setQuality(q);
    }

    const p = phaseRef.current;
    let distance: number | null = null;
    let traceT = now;
    if (p === "recording") {
      const t = now - recStartRef.current;
      traceT = t;
      const frame: Frame = {
        t: Math.round(t * 10) / 10,
        ...(lm && cat
          ? { hand: { landmarks: lm, handedness: cat.categoryName === "Left" ? "Left" : "Right", score: cat.score } }
          : {}),
      };
      framesRef.current.push(frame);
      const out = tapStreamRef.current?.push(frame) ?? { tapCount: 0, distance: null };
      distance = out.distance;
      if (out.tapCount !== lastCountRef.current) {
        lastCountRef.current = out.tapCount;
        tapTimesRef.current.push(t);
        setTapCount(out.tapCount);
      }
      const left = Math.max(0, Math.ceil((durationRef.current - t) / 1000));
      if (left !== lastSecondRef.current) {
        lastSecondRef.current = left;
        setSecondsLeft(left);
      }
      if (t >= durationRef.current) {
        finishRecording();
      }
    } else {
      distance = lm ? pinchDistance(lm) : null;
    }

    const pts = tracePtsRef.current;
    pts.push({ t: traceT, d: distance });
    while (pts.length && traceT - pts[0].t > TRACE_WINDOW_MS) pts.shift();
    if (traceRef.current) drawTrace(traceRef.current, pts, tapTimesRef.current, traceT, TRACE_WINDOW_MS);
  }, [finishRecording]);

  const stopAll = useCallback(() => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    clearTimers();
    stopSpeaking();
    stopStream(streamRef.current);
    streamRef.current = null;
    trackerRef.current?.landmarker.close();
    trackerRef.current = null;
  }, []);

  useEffect(() => stopAll, [stopAll]);

  const startCamera = useCallback(async () => {
    setError(null);
    go("starting");
    try {
      const [stream, tracker] = await Promise.all([
        openCamera(),
        trackerRef.current ? Promise.resolve(trackerRef.current) : createHandTracker(),
      ]);
      streamRef.current = stream;
      trackerRef.current = tracker;
      setDelegate(tracker.delegate);
      const video = videoRef.current;
      if (!video) throw new Error("video element missing");
      video.srcObject = stream;
      await video.play();
      go("preview");
      if (rafRef.current == null) rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      console.error(err);
      stopStream(streamRef.current);
      streamRef.current = null;
      if (err instanceof CameraError) setError({ title: err.title, help: err.help });
      else
        setError({
          title: "The hand tracker didn't load.",
          help: "Check your internet connection (the tracker downloads once), then select Try again.",
        });
      go("error");
    }
  }, [go, tick]);

  const beginRecording = useCallback(() => {
    framesRef.current = [];
    tapStreamRef.current = new TapStream({ fps: Math.round(fpsRef.current) || 30 });
    tracePtsRef.current = [];
    tapTimesRef.current = [];
    lastCountRef.current = 0;
    lastSecondRef.current = -1;
    setTapCount(0);
    setSecondsLeft(durationRef.current / 1000);
    recStartRef.current = performance.now();
    go("recording");
  }, [go]);

  const startCountdown = useCallback(async () => {
    setAnalysis(null);
    setRecording(null);
    setSave({ state: "idle" });
    setCountdown(3);
    go("countdown");
    await speak(`${INSTRUCTION} Starting in three.`, voice, 7000);
    if (phaseRef.current !== "countdown") return;
    const step = (n: number) => {
      if (phaseRef.current !== "countdown") return;
      if (n === 0) {
        void speak("Go", voice, 1000);
        beginRecording();
        return;
      }
      setCountdown(n);
      if (n < 3) void speak(String(n), voice, 900);
      timersRef.current.push(window.setTimeout(() => step(n - 1), 1000));
    };
    step(3);
  }, [beginRecording, go, voice]);

  const cancel = useCallback(() => {
    clearTimers();
    stopSpeaking();
    go("preview");
  }, [go]);

  useEffect(() => {
    if (phase === "result") resultHeadingRef.current?.querySelector<HTMLElement>("#result-title")?.focus();
  }, [phase]);

  const exportJson = useCallback(() => {
    if (!recording) return;
    const blob = new Blob([JSON.stringify(recording)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    a.href = url;
    a.download = `motorprint-tap-${recording.hand}-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [recording]);

  const saveToRecord = useCallback(async () => {
    if (!analysis) return;
    setSave({ state: "saving" });
    try {
      const { patientId } = await saveSession(analysis, durationS === 20 ? "quick" : "full");
      setSave({ state: "saved", patientId });
    } catch (err) {
      setSave({
        state: "error",
        msg: err instanceof ApiError ? err.message : "Saving didn't work. Your result is still on this page.",
      });
    }
  }, [analysis, durationS]);

  const cameraOn = phase !== "intro" && phase !== "starting" && !(phase === "error" && !streamRef.current);
  const recordingNow = phase === "recording";
  const handLabel = hand === "right" ? "right hand" : "left hand";

  return (
    <div className="flex flex-col gap-6">
      {phase === "intro" || phase === "starting" || (phase === "error" && !streamRef.current) ? (
        <section aria-labelledby="setup-title" className="grid gap-6 rounded-[var(--radius-panel)] border border-line bg-card p-5 sm:p-7 md:grid-cols-[1.2fr_1fr]">
          <div className="flex flex-col gap-4">
            <h2 id="setup-title" className="text-2xl font-extrabold">Before you start</h2>
            <ul className="flex list-disc flex-col gap-2 pl-5 text-slate">
              <li>Sit in good light, facing the screen, with your elbow resting if you can.</li>
              <li>Hold the hand you are testing up to the camera, palm facing it.</li>
              <li>The camera picture stays on this device. Nothing is recorded or uploaded.</li>
            </ul>
            <Options
              hand={hand}
              setHand={setHand}
              durationS={durationS}
              setDurationS={setDurationS}
              voice={voice}
              setVoice={setVoice}
              speechOk={speechOk}
            />
          </div>
          <div className="flex flex-col justify-end gap-4">
            {phase === "error" && error ? (
              <Alert title={error.title} action={<Button onClick={startCamera}>Try again</Button>}>
                {error.help}
              </Alert>
            ) : null}
            {phase === "starting" ? (
              <Spinner label="Starting the camera and hand tracker…" />
            ) : phase !== "error" ? (
              <Button onClick={startCamera} className="w-full sm:w-auto">
                Turn on camera
              </Button>
            ) : null}
            <p className="text-sm text-slate">Your browser will ask for permission to use the camera.</p>
          </div>
        </section>
      ) : null}

      {/* Camera stage: always mounted so the video element exists when the stream starts. */}
      <div className={cameraOn || phase === "starting" ? "grid gap-5 lg:grid-cols-[1.35fr_1fr]" : "hidden"}>
        <div className="on-panel relative overflow-hidden rounded-[var(--radius-panel)] bg-panel">
          <div className="relative aspect-[4/3] w-full">
            <video
              ref={videoRef}
              playsInline
              muted
              aria-label="Your camera picture, shown as a mirror"
              className="absolute inset-0 h-full w-full -scale-x-100 object-cover"
            />
            <canvas ref={overlayRef} aria-hidden="true" className="absolute inset-0 h-full w-full -scale-x-100 object-cover" />
            <FramingGuide ok={!!quality?.ok} active={!recordingNow} />
            {phase === "countdown" ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-panel/70 p-6 text-center text-white">
                <p className="max-w-md text-xl font-bold sm:text-2xl">{INSTRUCTION}</p>
                <p className="font-mono text-8xl font-medium text-signal" aria-hidden="true">
                  {countdown}
                </p>
              </div>
            ) : null}
            {phase === "analyzing" ? (
              <div className="absolute inset-0 flex items-center justify-center bg-panel/75 text-white">
                <p className="text-xl font-bold" role="status">Measuring your taps…</p>
              </div>
            ) : null}
          </div>
          <p className="sr-only" aria-live="assertive">
            {phase === "countdown" ? `Starting in ${countdown}` : phase === "recording" ? "Recording. Start tapping." : ""}
          </p>
        </div>

        <div className="flex flex-col gap-4">
          <div className="on-panel flex flex-col gap-3 rounded-[var(--radius-panel)] bg-panel p-5 text-white">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-[0.95rem] text-white/80">Taps counted</p>
                <p aria-live="polite" aria-atomic="true" className="font-mono text-7xl font-medium leading-none text-signal sm:text-8xl">
                  <span key={tapCount} className={`inline-block ${tapCount ? "count-pop" : ""}`}>
                    {tapCount}
                  </span>
                </p>
              </div>
              <div className="text-right">
                <p className="text-[0.95rem] text-white/80">{recordingNow ? "Seconds left" : "Test length"}</p>
                <p className="font-mono text-4xl font-medium leading-none">{recordingNow ? secondsLeft : durationS}</p>
              </div>
            </div>
            <canvas ref={traceRef} aria-hidden="true" className="h-28 w-full rounded-lg" />
            <p className="text-sm text-white/75">Live distance between your thumb and index finger. Lines mark counted taps.</p>
          </div>

          {phase === "preview" || phase === "countdown" || phase === "recording" ? (
            <QualityPanel quality={quality} delegate={delegate} />
          ) : null}

          {phase === "preview" ? (
            <div className="flex flex-col gap-3">
              <Options
                hand={hand}
                setHand={setHand}
                durationS={durationS}
                setDurationS={setDurationS}
                voice={voice}
                setVoice={setVoice}
              speechOk={speechOk}
                compact
              />
              <Button onClick={startCountdown} disabled={!quality?.ok} className="w-full">
                Start {durationS}-second test, {handLabel}
              </Button>
              {!quality?.ok ? (
                <Button variant="ghost" onClick={startCountdown} className="self-start">
                  Start anyway
                </Button>
              ) : null}
            </div>
          ) : null}

          {phase === "countdown" || phase === "recording" ? (
            <Button variant="secondary" onClick={cancel}>
              Stop and go back
            </Button>
          ) : null}

          {phase === "error" && streamRef.current && error ? (
            <Alert title={error.title} action={<Button onClick={() => go("preview")}>Try again</Button>}>
              {error.help}
            </Alert>
          ) : null}
        </div>
      </div>

      {phase === "result" && analysis ? (
        <div ref={resultHeadingRef}>
          <ResultCard
            analysis={analysis}
            handLabel={handLabel}
            actions={
              <>
                <Button onClick={saveToRecord} disabled={save.state === "saving" || save.state === "saved"}>
                  {save.state === "saving" ? "Saving…" : save.state === "saved" ? "Saved to my record" : "Save to my record"}
                </Button>
                <Button variant="secondary" onClick={exportJson}>
                  Export recording JSON
                </Button>
                <Button variant="secondary" onClick={() => go("preview")}>
                  Test again
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setHand(hand === "right" ? "left" : "right");
                    go("preview");
                  }}
                >
                  Test {hand === "right" ? "left" : "right"} hand
                </Button>
              </>
            }
          />
          <div aria-live="polite" className="mt-4">
            {save.state === "saved" && save.patientId ? (
              <p className="rounded-[var(--radius-control)] bg-mist px-4 py-3">
                Saved. Only the measurements were sent, never the video.{" "}
                <Link className="font-semibold text-teal underline underline-offset-4" href={`/patients/${save.patientId}`}>
                  Open my record
                </Link>
              </p>
            ) : null}
            {save.state === "error" ? (
              <Alert title="Your result wasn't saved." action={<Button onClick={saveToRecord}>Try saving again</Button>}>
                {save.msg} You can also export the recording and keep the file.
              </Alert>
            ) : null}
          </div>
        </div>
      ) : null}

      {phase !== "result" ? <Disclaimer /> : null}
    </div>
  );
}

function QualityPanel({ quality, delegate }: { quality: LiveQuality | null; delegate: string }) {
  const ok = !!quality?.ok;
  return (
    <div
      className={`rounded-[var(--radius-control)] border-l-4 px-4 py-3 ${ok ? "border-teal bg-mist" : "border-signal bg-signal-soft"}`}
    >
      <p className="font-semibold" aria-live="polite">
        {quality ? quality.message : "Looking for your hand…"}
      </p>
      {quality ? (
        <dl className="mt-2 grid grid-cols-3 gap-2 text-sm text-slate">
          <div>
            <dt>Hand in view</dt>
            <dd className="font-mono text-base text-ink">{Math.round(quality.handSeen * 100)}%</dd>
          </div>
          <div>
            <dt>Hand size</dt>
            <dd className="font-mono text-base text-ink">{Math.round(quality.scalePx)} px</dd>
          </div>
          <div>
            <dt>Frame rate</dt>
            <dd className="font-mono text-base text-ink">{Math.round(quality.fps)}/s</dd>
          </div>
        </dl>
      ) : null}
      {delegate ? <p className="mt-2 text-xs text-slate">Hand tracking runs on this device ({delegate === "GPU" ? "graphics chip" : "processor"}).</p> : null}
    </div>
  );
}

function FramingGuide({ ok, active }: { ok: boolean; active: boolean }) {
  if (!active) return null;
  return (
    <svg aria-hidden="true" viewBox="0 0 400 300" className="pointer-events-none absolute inset-0 h-full w-full" preserveAspectRatio="none">
      <rect
        x="110"
        y="40"
        width="180"
        height="220"
        rx="28"
        fill="none"
        stroke={ok ? "#5fd3b5" : "#ffffff"}
        strokeOpacity={ok ? 0.95 : 0.7}
        strokeWidth="3"
        strokeDasharray={ok ? "0" : "10 8"}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Options({
  hand,
  setHand,
  durationS,
  setDurationS,
  voice,
  setVoice,
  speechOk,
  compact = false,
}: {
  hand: Hand;
  setHand: (h: Hand) => void;
  durationS: 10 | 20;
  setDurationS: (d: 10 | 20) => void;
  voice: boolean;
  setVoice: (v: boolean) => void;
  speechOk: boolean;
  compact?: boolean;
}) {
  const pill =
    "flex min-h-11 cursor-pointer items-center justify-center rounded-lg border-2 border-line bg-card px-3 font-semibold text-ink has-[:checked]:border-teal has-[:checked]:bg-mist has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-teal";
  return (
    <div className={`flex flex-col ${compact ? "gap-3" : "gap-4"}`}>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">Which hand are you testing?</legend>
        <div className="grid grid-cols-2 gap-2">
          {(["left", "right"] as const).map((h) => (
            <label key={h} className={pill}>
              <input type="radio" name={compact ? "hand-c" : "hand"} value={h} checked={hand === h} onChange={() => setHand(h)} className="sr-only" />
              {h === "left" ? "Left hand" : "Right hand"}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">How long?</legend>
        <div className="grid grid-cols-2 gap-2">
          {([10, 20] as const).map((d) => (
            <label key={d} className={pill}>
              <input
                type="radio"
                name={compact ? "dur-c" : "dur"}
                value={d}
                checked={durationS === d}
                onChange={() => setDurationS(d)}
                className="sr-only"
              />
              {d === 10 ? "Standard, 10 s" : "Quick check, 20 s"}
            </label>
          ))}
        </div>
      </fieldset>
      {speechOk ? (
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} className="h-5 w-5 accent-teal" />
          Read the instructions out loud
        </label>
      ) : null}
    </div>
  );
}
