"use client";
import { analyze, TapStream, type Analysis, type Frame, type Recording } from "@motorprint/core";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Disclaimer } from "@/components/Disclaimer";
import { Alert, Button, Spinner } from "@/components/ui";
import { addDose, ApiError, saveSession } from "@/lib/api";
import { newClientId } from "@/lib/queueClaim";
import { CameraError, openCamera, stopStream } from "@/lib/exam/camera";
import { drawHand, drawTrace, type TracePoint } from "@/lib/exam/drawing";
import { createFrameClock, runFrameLoop } from "@/lib/exam/frameClock";
import { handLabel as frameHandLabel, handMismatch } from "@/lib/exam/handedness";
import { createHandTracker, type Tracker } from "@/lib/exam/handTracker";
import { handScalePx, judge, pinchDistance, type LiveQuality } from "@/lib/exam/quality";
import { unlockVoice, canSpeak, speak, stopSpeaking } from "@/lib/exam/speech";
import { SPEECH_LANG, useI18n } from "@/lib/i18n";
import { localizeProblem } from "@/lib/i18n-errors";
import { MovementDemo } from "./MovementDemo";
import { AfterTest, doseTakenAt } from "./AfterTest";
import { ResultCard } from "./ResultCard";

type Phase = "intro" | "starting" | "error" | "preview" | "countdown" | "recording" | "analyzing" | "result";
type Hand = "left" | "right";

const TRACE_WINDOW_MS = 6000;

type T = ReturnType<typeof useI18n>["t"];

export function TapExam() {
  const { t, lang } = useI18n();
  const speechLang = SPEECH_LANG[lang];
  const tRef = useRef(t);
  const langRef = useRef(speechLang);
  useEffect(() => {
    tRef.current = t;
    langRef.current = speechLang;
  }, [t, speechLang]);
  const [wrongHand, setWrongHand] = useState(false);
  const [phase, setPhase] = useState<Phase>("intro");
  const [error, setError] = useState<{ title: string; help: string } | null>(null);
  const [hand, setHand] = useState<Hand>("right");
  const [durationS, setDurationS] = useState<10 | 20>(10);
  const [voice, setVoice] = useState(true);
  const [speechOk, setSpeechOk] = useState(false);
  const [quality, setQuality] = useState<LiveQuality | null>(null);
  const [handsFree, setHandsFree] = useState(true); // off after Stop, until the camera or a button is used again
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
  const startBtnRef = useRef<HTMLButtonElement>(null);
  const stopBtnRef = useRef<HTMLButtonElement>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<Tracker | null>(null);
  const loopStopRef = useRef<(() => void) | null>(null);
  const clockRef = useRef(createFrameClock());
  const labelsRef = useRef<string[]>([]);
  const phaseRef = useRef<Phase>("intro");
  const handRef = useRef<Hand>("right");
  const durationRef = useRef(10000);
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
    setWrongHand(handMismatch(labelsRef.current, handRef.current));
    go("analyzing");
    void speak(tRef.current("test.stopWell"), voiceRef.current, 2500, langRef.current);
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
        setError({ title: tRef.current("test.cantMeasure.t"), help: tRef.current("test.cantMeasure.h") });
        go("error");
      }
    }, 60);
  }, [go]);

  /**
   * Per-video-frame work: detect, draw, quality, and (while recording) collect frames + live taps.
   * captureMs is the frame's capture time from requestVideoFrameCallback when the browser has it.
   */
  const tick = useCallback((captureMs: number) => {
    const video = videoRef.current;
    const tracker = trackerRef.current;
    if (!video || !tracker || video.readyState < 2) return;
    const now = clockRef.current.map(captureMs);
    if (now == null) return;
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
      if (recStartRef.current < 0) recStartRef.current = now;
      const t = now - recStartRef.current;
      traceT = t;
      // Handedness from the selected hand (selectedHand): MediaPipe's label assumes a mirrored image and these
      // frames are unmirrored. The raw label is kept only to warn when it disagrees.
      if (cat) labelsRef.current.push(cat.categoryName);
      const frame: Frame = {
        t: Math.round(t * 10) / 10,
        ...(lm && cat ? { hand: { landmarks: lm, handedness: frameHandLabel(handRef.current), score: cat.score } } : {}),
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
    loopStopRef.current?.();
    loopStopRef.current = null;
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
    unlockVoice(speechLang);
    setHandsFree(true);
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
      clockRef.current.reset();
      loopStopRef.current?.();
      loopStopRef.current = runFrameLoop(video, tick);
      if (phaseRef.current === "starting") go("preview");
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
  }, [go, tick, speechLang]);

  const beginRecording = useCallback(() => {
    framesRef.current = [];
    tapStreamRef.current = new TapStream({ fps: Math.round(fpsRef.current) || 30 });
    tracePtsRef.current = [];
    tapTimesRef.current = [];
    lastCountRef.current = 0;
    lastSecondRef.current = -1;
    labelsRef.current = [];
    setTapCount(0);
    setSecondsLeft(durationRef.current / 1000);
    recStartRef.current = -1;
    go("recording");
  }, [go]);

  const startCountdown = useCallback(async () => {
    setAnalysis(null);
    setRecording(null);
    setSave({ state: "idle" });
    setCountdown(3);
    go("countdown");
    await speak(`${t("task.tap.say")} ${t("exam.startingIn")}`, voice, 7000, speechLang);
    if (phaseRef.current !== "countdown") return;
    const step = (n: number) => {
      if (phaseRef.current !== "countdown") return;
      if (n === 0) {
        void speak(t("test.go"), voice, 1000, speechLang);
        beginRecording();
        return;
      }
      setCountdown(n);
      if (n < 3) void speak(String(n), voice, 900, speechLang);
      timersRef.current.push(window.setTimeout(() => step(n - 1), 1000));
    };
    step(3);
  }, [beginRecording, go, voice, t, speechLang]);

  // Hands-free: once the hand has been in good view for two seconds, the countdown starts by itself,
  // so nobody has to reach for a button and then get back into position.
  const inView = !!quality?.ok;
  useEffect(() => {
    if (phase !== "preview" || !handsFree || !inView) return;
    const id = window.setTimeout(() => void startCountdown(), 2000);
    return () => window.clearTimeout(id);
  }, [phase, handsFree, inView, startCountdown]);

  const cancel = useCallback(() => {
    setHandsFree(false);
    clearTimers();
    stopSpeaking();
    go("preview");
  }, [go]);

  // Focus follows the phase, so keyboard users never land on <body> when a button is replaced.
  useEffect(() => {
    if (phase === "result") resultHeadingRef.current?.querySelector<HTMLElement>("#result-title")?.focus();
    if (phase === "countdown") stopBtnRef.current?.focus();
    if (phase === "preview" && document.activeElement === document.body) startBtnRef.current?.focus();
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

  // One idempotency key per take: pressing save again after a lost response does not store the take twice (N5).
  const saveClientId = useMemo(() => (analysis ? newClientId() : ""), [analysis]);
  const [doseH, setDoseH] = useState<number | null>(null);
  const [doseFailed, setDoseFailed] = useState(false);
  const saveToRecord = useCallback(async () => {
    if (!analysis) return;
    setSave({ state: "saving" });
    try {
      const { patientId } = await saveSession(analysis, durationS === 20 ? "quick" : "full", saveClientId);
      // The medicine time is a second, smaller save: if it fails, the test itself is still kept.
      if (doseH != null) await addDose(patientId, doseTakenAt(doseH)).then(() => setDoseFailed(false), () => setDoseFailed(true));
      setSave({ state: "saved", patientId });
    } catch (err) {
      setSave({
        state: "error",
        msg: err instanceof ApiError ? err.message : t("test.saveFail"),
      });
    }
  }, [analysis, durationS, saveClientId, t, doseH]);

  const cameraOn = phase !== "intro" && phase !== "starting" && !(phase === "error" && !streamRef.current);
  const recordingNow = phase === "recording";
  const handLabel = t(hand === "right" ? "exam.right" : "exam.left");
  const otherHandLabel = t(hand === "right" ? "exam.left" : "exam.right");
  const shownError = error ? localizeProblem(error, t) : null;

  return (
    <div className="flex flex-col gap-6">
      {phase === "intro" || phase === "starting" || (phase === "error" && !streamRef.current) ? (
        <section aria-labelledby="setup-title" className="grid gap-6 rounded-[var(--radius-panel)] border border-line bg-card p-5 sm:p-7 md:grid-cols-[1.2fr_1fr]">
          <div className="flex flex-col gap-4">
            <h2 id="setup-title" className="text-2xl font-normal">{t("test.before")}</h2>
            <ul className="flex list-disc flex-col gap-2 pl-5 text-slate">
              <li>{t("test.tip1")}</li>
              <li>{t("test.tip2")}</li>
              <li>{t("test.tip3")}</li>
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
          <div className="flex flex-col justify-between gap-4">
            <MovementDemo task="tap" hand={hand} />
            {phase === "error" && shownError ? (
              <Alert title={shownError.title} action={<Button onClick={startCamera}>{t("common.tryAgain")}</Button>}>
                {shownError.help}
              </Alert>
            ) : null}
            {phase === "starting" ? (
              <Spinner label={t("exam.cameraReady")} />
            ) : phase !== "error" ? (
              <Button onClick={startCamera} className="w-full">
                {t("test.turnOn")}
              </Button>
            ) : null}
            <p className="text-sm text-slate">{t("test.permission")}</p>
          </div>
        </section>
      ) : null}

      {/* Camera stage: always mounted so the video element exists when the stream starts. */}
      <div className={cameraOn || phase === "starting" ? "grid gap-5 lg:grid-cols-[1.35fr_1fr]" : "hidden"}>
        <div className="on-panel relative self-start overflow-hidden rounded-[var(--radius-panel)] bg-panel">
          <div className="relative aspect-[4/3] w-full">
            <video
              ref={videoRef}
              playsInline
              muted
              aria-label={t("exam.videoLabel")}
              className="absolute inset-0 h-full w-full -scale-x-100 object-cover"
            />
            <canvas ref={overlayRef} aria-hidden="true" className="absolute inset-0 h-full w-full -scale-x-100 object-cover" />
            <FramingGuide ok={!!quality?.ok} active={!recordingNow} />
            {phase === "preview" && handsFree ? <p role="status" className="absolute inset-x-0 bottom-0 bg-panel/85 px-5 py-4 text-center text-xl font-semibold text-white">{t(inView ? "auto.hold" : "auto.show")}</p> : null}
            {phase === "countdown" ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-panel/70 p-6 text-center text-white">
                <p className="max-w-md text-xl font-bold sm:text-2xl">{t("task.tap.say")}</p>
                <p className="font-display text-9xl font-normal tracking-tight text-signal" aria-hidden="true">
                  {countdown}
                </p>
              </div>
            ) : null}
            {phase === "analyzing" ? (
              <div className="absolute inset-0 flex items-center justify-center bg-panel/75 text-white">
                <p className="text-xl font-bold" role="status">
                  {t("test.measuring")}
                </p>
              </div>
            ) : null}
          </div>
          <p className="sr-only" aria-live="assertive">
            {phase === "countdown" ? t("test.startingIn", { n: countdown }) : phase === "recording" ? t("test.recordingNow") : ""}
          </p>
        </div>

        <div className="flex flex-col gap-4">
          <div className="on-panel flex flex-col gap-3 rounded-[var(--radius-panel)] bg-panel p-5 text-white">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-[0.95rem] text-white/80">{t("test.tapsCounted")}</p>
                {/* Not a live region: it changes several times a second. A throttled summary is announced instead. */}
                <p aria-live="off" className="font-display text-8xl font-normal tracking-tight leading-none text-signal sm:text-9xl">
                  <span key={tapCount} className={`inline-block ${tapCount ? "count-pop" : ""}`}>
                    {tapCount}
                  </span>
                </p>
                <p className="sr-only" aria-live="polite" aria-atomic="true">
                  {recordingNow && tapCount >= 5 ? t("test.tapsSoFar", { n: Math.floor(tapCount / 5) * 5 }) : ""}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[0.95rem] text-white/80">{recordingNow ? t("exam.secondsLeft") : t("test.length")}</p>
                <p className="font-display text-5xl font-normal tracking-tight leading-none">{recordingNow ? secondsLeft : durationS}</p>
              </div>
            </div>
            <canvas ref={traceRef} aria-hidden="true" className="h-28 w-full rounded-lg" />
            <p className="text-sm text-white/75">{t("test.traceNote")}</p>
          </div>

          {phase === "preview" || phase === "countdown" || phase === "recording" ? (
            <QualityPanel quality={quality} delegate={delegate} t={t} />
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
              <Button ref={startBtnRef} onClick={startCountdown} disabled={!quality?.ok} className="w-full">
                {t("test.start", { s: durationS, hand: handLabel })}
              </Button>
              {!quality?.ok ? (
                <Button variant="ghost" onClick={startCountdown} className="self-start">
                  {t("test.startAnyway")}
                </Button>
              ) : null}
            </div>
          ) : null}

          {phase === "countdown" || phase === "recording" ? (
            <Button ref={stopBtnRef} variant="secondary" onClick={cancel}>
              {t("exam.stop")}
            </Button>
          ) : null}

          {phase === "error" && streamRef.current && shownError ? (
            <Alert title={shownError.title} action={<Button onClick={() => go("preview")}>{t("common.tryAgain")}</Button>}>
              {shownError.help}
            </Alert>
          ) : null}
        </div>
      </div>

      {phase === "result" && analysis ? (
        <div ref={resultHeadingRef}>
          <ResultCard
            analysis={analysis}
            handLabel={handLabel}
            notice={wrongHand ? t("exam.wrongHand", { seen: otherHandLabel, selected: handLabel }) : undefined}
            next={<>
              <AfterTest key={saveClientId} analysis={analysis} dose={doseH} setDose={setDoseH} locked={save.state === "saving" || save.state === "saved"} />
              {doseFailed && save.state === "saved" ? <p role="status" className="font-semibold">{t("after.doseFailed")}</p> : null}
            </>}
            actions={
              <>
                <Button onClick={saveToRecord} disabled={save.state === "saving" || save.state === "saved"}>
                  {save.state === "saving" ? t("test.saving") : save.state === "saved" ? t("test.saved") : t("test.save")}
                </Button>
                <Button variant="secondary" onClick={exportJson}>
                  {t("test.export")}
                </Button>
                <Button variant="secondary" onClick={() => { setHandsFree(true); go("preview"); }}>
                  {t("test.again")}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setHand(hand === "right" ? "left" : "right");
                    setHandsFree(true);
                    go("preview");
                  }}
                >
                  {t("test.otherHand", { hand: otherHandLabel })}
                </Button>
              </>
            }
          />
          <div aria-live="polite" className="mt-4">
            {save.state === "saved" && save.patientId ? (
              <p className="rounded-[var(--radius-control)] bg-wash px-4 py-3">
                {t("test.savedNote")}{" "}
                <Link className="font-semibold text-pen underline underline-offset-4" href={`/patients/${encodeURIComponent(save.patientId)}`}>
                  {t("test.openRecord")}
                </Link>
              </p>
            ) : null}
            {save.state === "error" ? (
              <Alert title={t("test.notSaved")} action={<Button onClick={saveToRecord}>{t("summary.saveAgain")}</Button>}>
                {save.msg} {t("test.notSavedHelp")}
              </Alert>
            ) : null}
          </div>
        </div>
      ) : null}

      {phase !== "result" ? <Disclaimer /> : null}
    </div>
  );
}

function QualityPanel({ quality, delegate, t }: { quality: LiveQuality | null; delegate: string; t: T }) {
  const ok = !!quality?.ok;
  return (
    <div
      className={`rounded-[var(--radius-control)] border-l-4 px-4 py-3 ${ok ? "border-pen bg-wash" : "border-signal bg-signal-soft"}`}
    >
      <p className="font-semibold" aria-live="polite">
        {quality ? t(`quality.${quality.code}`, { fps: Math.round(quality.fps) }) : t("quality.looking")}
      </p>
      {quality ? (
        <details className="mt-1 text-sm text-slate">
        <summary className="flex min-h-11 cursor-pointer items-center underline underline-offset-4">{t("quality.details")}</summary>
        <dl className="mt-2 grid grid-cols-3 gap-2 text-sm text-slate">
          <div>
            <dt>{t("quality.inView")}</dt>
            <dd className="font-mono text-base text-ink">{Math.round(quality.handSeen * 100)}%</dd>
          </div>
          <div>
            <dt>{t("quality.size")}</dt>
            <dd className="font-mono text-base text-ink">{Math.round(quality.scalePx)} px</dd>
          </div>
          <div>
            <dt>{t("quality.fps")}</dt>
            <dd className="font-mono text-base text-ink">{Math.round(quality.fps)}/s</dd>
          </div>
        </dl>
        {delegate ? <p className="mt-2 text-xs text-slate">{t(delegate === "GPU" ? "quality.gpu" : "quality.cpu")}</p> : null}
        </details>
      ) : null}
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
        stroke={ok ? "#ff9a5c" : "#ffffff"}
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
  const { t } = useI18n();
  const pill =
    "flex min-h-14 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border-2 border-line bg-card px-3 font-semibold text-ink has-[:checked]:border-pen has-[:checked]:bg-pen has-[:checked]:text-white has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-pen";
  return (
    <div className={`flex flex-col ${compact ? "gap-3" : "gap-4"}`}>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">{t("test.whichHand")}</legend>
        <div className="grid grid-cols-2 gap-2">
          {(["left", "right"] as const).map((h) => (
            <label key={h} className={pill}>
              <input type="radio" name={compact ? "hand-c" : "hand"} value={h} checked={hand === h} onChange={() => setHand(h)} className="sr-only" />
              {h === "left" ? t("test.leftHand") : t("test.rightHand")}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">{t("test.howLong")}</legend>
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
              {d === 10 ? t("test.standard") : t("test.quick20")}
            </label>
          ))}
        </div>
      </fieldset>
      {speechOk ? (
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} className="h-5 w-5 accent-pen" />
          {t("exam.voiceToggle")}
        </label>
      ) : null}
    </div>
  );
}
