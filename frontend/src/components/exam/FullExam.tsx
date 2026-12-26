"use client";
import {
  analyze,
  analyzeVoice,
  CycleStream,
  FRAME_WIDTH_PX,
  type Analysis,
  type Frame,
  type Recording,
  type VoiceAnalysis,
} from "@motorprint/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Disclaimer } from "@/components/Disclaimer";
import { Alert, Button, Card, Spinner } from "@/components/ui";
import { ApiError, saveExam } from "@/lib/api";
import { newClientId } from "@/lib/queueClaim";
import { CameraError, openCamera, stopStream } from "@/lib/exam/camera";
import { drawHand } from "@/lib/exam/drawing";
import { createFrameClock, runFrameLoop } from "@/lib/exam/frameClock";
import { handLabel, handMismatch } from "@/lib/exam/handedness";
import { createHandTracker, type Tracker } from "@/lib/exam/handTracker";
import { MicError, startMic, type MicCapture } from "@/lib/exam/microphone";
import { handScalePx, judge, type LiveQuality } from "@/lib/exam/quality";
import { canSpeak, hasVoiceFor, onVoicesChanged, speak, stopSpeaking, unlockVoice } from "@/lib/exam/speech";
import { steadiness, type SteadyLevel, type SteadyPoint } from "@/lib/exam/steadiness";
import { buildSteps, isCycleTask, TASK_SECONDS, VOICE_SECONDS, type Hand, type HandChoice, type Step } from "@/lib/exam/steps";
import { SPEECH_LANG, useI18n } from "@/lib/i18n";
import { localizeProblem } from "@/lib/i18n-errors";
import { ExamSummary } from "./ExamSummary";
import { MovementDemo } from "./MovementDemo";

type Phase = "setup" | "starting" | "ready" | "countdown" | "recording" | "analyzing" | "done" | "summary";
type Problem = { title: string; help: string } | null;

export function FullExam() {
  const { t, lang } = useI18n();
  const speechLang = SPEECH_LANG[lang];
  const [choice, setChoice] = useState<HandChoice>("both");
  const [voiceOn, setVoiceOn] = useState(true);
  const [speechOk, setSpeechOk] = useState(false);
  const [heard, setHeard] = useState(false); // the current instruction has been read out
  const [handsFree, setHandsFree] = useState(true); // off after Stop, on again at the next movement
  const [langVoice, setLangVoice] = useState(true);
  const [phase, setPhase] = useState<Phase>("setup");
  const [problem, setProblem] = useState<Problem>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [results, setResults] = useState<Record<string, Analysis | "skipped">>({});
  const [voiceResult, setVoiceResult] = useState<VoiceAnalysis | null>(null);
  const [countdown, setCountdown] = useState(3);
  const [count, setCount] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(TASK_SECONDS);
  const [steady, setSteady] = useState<SteadyLevel | null>(null);
  const [quality, setQuality] = useState<LiveQuality | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  // Steps where the camera mostly saw the other hand than the one selected (R10).
  const [wrongHand, setWrongHand] = useState<Record<string, boolean>>({});

  const steps = useMemo(() => buildSteps(choice), [choice]);
  const step: Step | undefined = steps[stepIdx];

  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<Tracker | null>(null);
  const micRef = useRef<MicCapture | null>(null);
  const loopStopRef = useRef<(() => void) | null>(null);
  const clockRef = useRef(createFrameClock());
  const labelsRef = useRef<string[]>([]);
  const timersRef = useRef<number[]>([]);
  const phaseRef = useRef<Phase>("setup");
  const stepRef = useRef<Step | undefined>(undefined);
  const lastTsRef = useRef(0);
  const fpsRef = useRef(0);
  const seenRef = useRef<{ t: number; seen: boolean }[]>([]);
  const scaleRef = useRef(0);
  const uiAtRef = useRef(0);
  const framesRef = useRef<Frame[]>([]);
  const recStartRef = useRef(0);
  const cycleRef = useRef<CycleStream | null>(null);
  const tipRef = useRef<SteadyPoint[]>([]);
  const lastSecondRef = useRef(-1);
  const lastCountRef = useRef(0);

  useEffect(() => {
    stepRef.current = step;
  }, [step]);

  // Voice availability for the chosen language (voices load late in some browsers).
  useEffect(() => {
    const check = () => {
      setSpeechOk(canSpeak());
      setLangVoice(hasVoiceFor(speechLang));
    };
    check();
    return onVoicesChanged(check);
  }, [speechLang]);

  const go = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);
  const clearTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };
  const say = useCallback((text: string, maxMs = 6000) => speak(text, voiceOn, maxMs, speechLang), [voiceOn, speechLang]);

  const stopCamera = useCallback(() => {
    loopStopRef.current?.();
    loopStopRef.current = null;
    stopStream(streamRef.current);
    streamRef.current = null;
  }, []);

  const stopAll = useCallback(() => {
    clearTimers();
    stopSpeaking();
    stopCamera();
    trackerRef.current?.landmarker.close();
    trackerRef.current = null;
    const mic = micRef.current;
    micRef.current = null;
    void mic?.stop();
  }, [stopCamera]);
  useEffect(() => stopAll, [stopAll]);

  const finishHandTask = useCallback(() => {
    const s = stepRef.current;
    if (!s || s.kind !== "hand") return;
    const frames = framesRef.current;
    const durationMs = Math.round(frames.length ? frames[frames.length - 1].t : TASK_SECONDS * 1000);
    const fps = durationMs > 0 ? Math.round((frames.length / (durationMs / 1000)) * 10) / 10 : 0;
    const rec: Recording = { version: 1, task: s.task, hand: s.hand, fps, durationMs, frames };
    setWrongHand((w) => ({ ...w, [s.key]: handMismatch(labelsRef.current, s.hand) }));
    go("analyzing");
    void say(t("exam.stopNow"), 2500);
    window.setTimeout(() => {
      try {
        const a = analyze(rec);
        setResults((r) => ({ ...r, [s.key]: { ...a, hand: s.hand } }));
      } catch (err) {
        console.error(err);
        setResults((r) => ({ ...r, [s.key]: "skipped" }));
      }
      framesRef.current = [];
      go("done");
    }, 60);
  }, [go, say, t]);

  /** Runs once per new camera frame. captureMs is the frame's capture time (requestVideoFrameCallback) when available. */
  const tick = useCallback((captureMs: number) => {
    const video = videoRef.current;
    const tracker = trackerRef.current;
    if (!video || !tracker || video.readyState < 2) return;
    const now = clockRef.current.map(captureMs);
    if (now == null) return;
    const dt = lastTsRef.current ? now - lastTsRef.current : 0;
    lastTsRef.current = now;
    if (dt > 0 && dt < 1000) fpsRef.current = fpsRef.current ? fpsRef.current * 0.9 + (1000 / dt) * 0.1 : 1000 / dt;

    let result;
    try {
      result = tracker.landmarker.detectForVideo(video, now);
    } catch {
      return;
    }
    const raw = result.landmarks?.[0];
    const cat = result.handedness?.[0]?.[0];
    const lm = raw ? raw.map((p) => ({ x: p.x, y: p.y, z: p.z })) : null;

    const seen = seenRef.current;
    seen.push({ t: now, seen: !!lm });
    while (seen.length && now - seen[0].t > 1000) seen.shift();
    if (lm) scaleRef.current = scaleRef.current ? scaleRef.current * 0.8 + handScalePx(lm) * 0.2 : handScalePx(lm);
    const q = judge(seen.filter((s) => s.seen).length / Math.max(seen.length, 1), lm ? scaleRef.current : 0, fpsRef.current);

    const overlay = overlayRef.current;
    if (overlay) {
      if (overlay.width !== video.videoWidth) overlay.width = video.videoWidth;
      if (overlay.height !== video.videoHeight) overlay.height = video.videoHeight;
      drawHand(overlay, lm, q.ok);
    }

    const s = stepRef.current;
    const tremor = s?.kind === "hand" && !isCycleTask(s.task);
    if (lm && tremor) {
      const tip = tipRef.current;
      tip.push({ t: now, x: lm[8].x, y: lm[8].y });
      while (tip.length && now - tip[0].t > 2000) tip.shift();
    }

    const ui = now - uiAtRef.current > 250;
    if (ui) {
      uiAtRef.current = now;
      setQuality(q);
      if (tremor) setSteady(steadiness(tipRef.current, scaleRef.current / FRAME_WIDTH_PX).level);
    }

    if (phaseRef.current === "recording" && s?.kind === "hand") {
      if (recStartRef.current < 0) recStartRef.current = now; // first recorded frame, on the frame timeline
      const tm = now - recStartRef.current;
      // Handedness comes from the hand the person selected (selectedHand); MediaPipe's own label is for
      // a mirrored image and we pass unmirrored frames, so it is only kept to warn on a mismatch.
      if (cat) labelsRef.current.push(cat.categoryName);
      const frame: Frame = {
        t: Math.round(tm * 10) / 10,
        ...(lm && cat ? { hand: { landmarks: lm, handedness: handLabel(s.hand), score: cat.score } } : {}),
      };
      framesRef.current.push(frame);
      if (cycleRef.current) {
        const out = cycleRef.current.push(frame);
        if (out.count !== lastCountRef.current) {
          lastCountRef.current = out.count;
          setCount(out.count);
        }
      }
      const left = Math.max(0, Math.ceil((TASK_SECONDS * 1000 - tm) / 1000));
      if (left !== lastSecondRef.current) {
        lastSecondRef.current = left;
        setSecondsLeft(left);
      }
      if (tm >= TASK_SECONDS * 1000) finishHandTask();
    }
  }, [finishHandTask]);

  const startCamera = useCallback(async () => {
    setProblem(null);
    unlockVoice(speechLang);
    go("starting");
    try {
      const [stream, tracker] = await Promise.all([
        openCamera(),
        trackerRef.current ? Promise.resolve(trackerRef.current) : createHandTracker(),
      ]);
      streamRef.current = stream;
      trackerRef.current = tracker;
      const video = videoRef.current;
      if (!video) throw new Error("video element missing");
      video.srcObject = stream;
      await video.play();
      clockRef.current.reset();
      loopStopRef.current?.();
      loopStopRef.current = runFrameLoop(video, tick);
      // Only move on if nothing else changed the phase meanwhile (never cancel a step silently).
      if (phaseRef.current === "starting") go("ready");
    } catch (err) {
      console.error(err);
      stopCamera();
      setProblem(
        err instanceof CameraError
          ? { title: err.title, help: err.help }
          : { title: "The hand tracker didn't load.", help: "Check your internet connection (the tracker downloads once), then try again." },
      );
      go("setup");
    }
  }, [go, stopCamera, tick, speechLang]);

  // Read each new step's instruction aloud once it is on screen.
  useEffect(() => {
    if (phase !== "ready" || !step) return;
    headingRef.current?.focus();
    const key = step.kind === "voice" ? "task.voice.say" : (`task.${step.task}.say` as const);
    let live = true;
    setHeard(false);
    void say(t(key as Parameters<typeof t>[0]), 9000).then(() => live && setHeard(true));
    return () => {
      live = false;
    };
  }, [phase, step, say, t]);

  const finishVoice = useCallback(async () => {
    const mic = micRef.current;
    micRef.current = null;
    if (!mic) return;
    go("analyzing");
    const pcm = await mic.stop();
    void say(t("exam.stopNow"), 2500);
    window.setTimeout(() => {
      try {
        setVoiceResult(analyzeVoice(pcm, mic.sampleRate));
      } catch (err) {
        console.error(err);
        setVoiceResult(null);
      }
      pcm.fill(0); // drop the sound as soon as it is measured
      go("done");
    }, 60);
  }, [go, say, t]);

  const beginRecording = useCallback(() => {
    const s = stepRef.current;
    if (!s) return;
    lastSecondRef.current = -1;
    lastCountRef.current = 0;
    setCount(0);
    recStartRef.current = -1;
    labelsRef.current = [];
    if (s.kind === "hand") {
      framesRef.current = [];
      tipRef.current = [];
      cycleRef.current = isCycleTask(s.task) ? new CycleStream({ task: s.task, fps: Math.round(fpsRef.current) || 30 }) : null;
      setSecondsLeft(TASK_SECONDS);
      go("recording");
      return;
    }
    // Voice: a 1-second timer drives the countdown and the level meter.
    setSecondsLeft(VOICE_SECONDS);
    go("recording");
    const started = performance.now();
    const pump = () => {
      if (phaseRef.current !== "recording") return;
      const el = performance.now() - started;
      setMicLevel(micRef.current?.level() ?? 0);
      setSecondsLeft(Math.max(0, Math.ceil((VOICE_SECONDS * 1000 - el) / 1000)));
      if (el >= VOICE_SECONDS * 1000) void finishVoice();
      else timersRef.current.push(window.setTimeout(pump, 100));
    };
    pump();
  }, [finishVoice, go]);

  const startStep = useCallback(async () => {
    const s = stepRef.current;
    if (!s) return;
    setProblem(null);
    if (s.kind === "voice" && !micRef.current) {
      try {
        micRef.current = await startMic();
      } catch (err) {
        setProblem(err instanceof MicError ? { title: err.title, help: err.help } : { title: "The microphone didn't start.", help: "Reload the page and try again." });
        return;
      }
    }
    setCountdown(3);
    go("countdown");
    await say(t("exam.startingIn"), 3000);
    const stepDown = (n: number) => {
      if (phaseRef.current !== "countdown") return;
      if (n === 0) {
        void say(t("exam.go"), 1000);
        beginRecording();
        return;
      }
      setCountdown(n);
      timersRef.current.push(window.setTimeout(() => stepDown(n - 1), 1000));
    };
    stepDown(3);
  }, [beginRecording, go, say, t]);

  // Hands-free: after the instruction, a hand held in good view for two and a half seconds starts the countdown.
  const inView = !!quality?.ok;
  useEffect(() => {
    if (phase !== "ready" || step?.kind !== "hand" || !heard || !handsFree || !inView) return;
    const id = window.setTimeout(() => void startStep(), 2500);
    return () => window.clearTimeout(id);
  }, [phase, step, heard, handsFree, inView, startStep]);

  const cancel = useCallback(() => {
    setHandsFree(false);
    clearTimers();
    stopSpeaking();
    const mic = micRef.current;
    micRef.current = null;
    void mic?.stop();
    go("ready");
  }, [go]);

  const next = useCallback(() => {
    clearTimers();
    stopSpeaking();
    const n = stepIdx + 1;
    if (n >= steps.length) {
      stopCamera();
      go("summary");
      return;
    }
    if (steps[n].kind === "voice") stopCamera(); // the camera is not needed for the voice task
    setCount(0);
    setSteady(null);
    setStepIdx(n);
    setHandsFree(true);
    go("ready");
  }, [go, stepIdx, steps, stopCamera]);

  const skip = useCallback(() => {
    if (step?.kind === "hand") setResults((r) => ({ ...r, [step.key]: "skipped" }));
    next();
  }, [next, step]);

  const restart = useCallback(() => {
    stopAll();
    setResults({});
    setVoiceResult(null);
    setStepIdx(0);
    go("setup");
  }, [go, stopAll]);

  const analyses = useMemo(
    () => steps.flatMap((s) => (s.kind === "hand" && results[s.key] && results[s.key] !== "skipped" ? [results[s.key] as Analysis] : [])),
    [results, steps],
  );

  // One idempotency key per finished exam: a retried save after a lost response is not stored twice (N5).
  const saveClientId = useMemo(() => (analyses.length || voiceResult ? newClientId() : ""), [analyses, voiceResult]);
  const save = useCallback(async () => {
    const r = await saveExam({
      kind: "full",
      recorded_at: new Date().toISOString(),
      analyses,
      ...(voiceResult ? { voice: voiceResult } : {}),
      ...(saveClientId ? { client_id: saveClientId } : {}),
    });
    return r;
  }, [analyses, voiceResult, saveClientId]);

  const handName = (h: Hand) => t(h === "right" ? "exam.right" : "exam.left");
  const shownProblem = problem ? localizeProblem(problem, t) : null;
  const handResult = (key: string, hand: Hand, r: Analysis | "skipped" | undefined) => {
    if (!r) return "";
    if (r === "skipped") return t("exam.skipped");
    const line = resultLine(r, t);
    return wrongHand[key] ? `${line} ${t("exam.wrongHand", { seen: handName(hand === "right" ? "left" : "right"), selected: handName(hand) })}` : line;
  };
  const stepTitle = step ? (step.kind === "voice" ? t("task.voice") : `${t(`task.${step.task}` as Parameters<typeof t>[0])}, ${handName(step.hand)}`) : "";
  const stepSay = step ? t((step.kind === "voice" ? "task.voice.say" : `task.${step.task}.say`) as Parameters<typeof t>[0]) : "";
  const cameraStep = step?.kind === "hand" && phase !== "setup" && phase !== "summary";
  const cycle = step?.kind === "hand" && isCycleTask(step.task);
  const active = phase === "countdown" || phase === "recording";
  const current = step?.kind === "hand" ? results[step.key] : undefined;

  if (phase === "summary") {
    return (
      <ExamSummary
        steps={steps}
        results={results}
        voice={voiceResult}
        onSave={save}
        onRestart={restart}
        errorText={(e) => (e instanceof ApiError ? e.message : t("exam.saveFail"))}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {phase === "setup" || phase === "starting" ? (
        <Card labelledBy="setup-title" className="grid gap-6 md:grid-cols-[1.2fr_1fr]">
          <div className="flex flex-col gap-4">
            <h2 id="setup-title" className="text-2xl font-normal">
              {t("exam.hands")}
            </h2>
            <fieldset className="flex flex-col gap-2">
              <legend className="sr-only">{t("exam.hands")}</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {(["both", "right", "left"] as const).map((h) => (
                  <label key={h} className={PILL}>
                    <input type="radio" name="hands" value={h} checked={choice === h} onChange={() => setChoice(h)} className="sr-only" />
                    {t(`exam.hands.${h}`)}
                  </label>
                ))}
              </div>
            </fieldset>
            {speechOk ? (
              <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <input type="checkbox" checked={voiceOn} onChange={(e) => setVoiceOn(e.target.checked)} className="h-5 w-5 accent-pen" />
                {t("exam.voiceToggle")}
              </label>
            ) : null}
            {voiceOn && speechOk && !langVoice ? <p className="text-sm text-slate">{t("exam.noVoice")}</p> : null}
            <ol className="grid gap-2 text-slate sm:grid-cols-2">
              {(["tap", "openclose", "pronation", "tremor_rest", "tremor_postural", "voice"] as const).map((k, i) => (
                <li key={k} className="flex gap-3 border-t border-line pt-2">
                  <span className="font-mono font-medium text-pen" aria-hidden="true">
                    {i + 1}
                  </span>
                  {t(`task.${k}`)}
                </li>
              ))}
            </ol>
          </div>
          <div className="flex flex-col justify-between gap-4">
            <MovementDemo task="tap" hand={choice === "left" ? "left" : "right"} />
            {shownProblem ? (
              <Alert title={shownProblem.title} action={<Button onClick={startCamera}>{t("common.tryAgain")}</Button>}>
                {shownProblem.help}
              </Alert>
            ) : null}
            {phase === "starting" ? (
              <Spinner label={t("exam.cameraReady")} />
            ) : !problem ? (
              <Button onClick={startCamera} className="w-full">
                {t("exam.start")}
              </Button>
            ) : null}
            <p className="text-sm text-slate">{t("exam.permission")}</p>
          </div>
        </Card>
      ) : null}

      {phase !== "setup" && phase !== "starting" && step ? (
        <div className="flex flex-col gap-2">
          <p className="font-semibold text-slate">{t("exam.step", { n: stepIdx + 1, total: steps.length })}</p>
          <h2 ref={headingRef} tabIndex={-1} className="text-2xl font-normal sm:text-3xl">
            {stepTitle}
          </h2>
          <p className="max-w-2xl text-lg">{stepSay}</p>
          <progress className="sr-only" max={steps.length} value={stepIdx}>
            {t("exam.step", { n: stepIdx + 1, total: steps.length })}
          </progress>
        </div>
      ) : null}

      {/* Camera stage: always mounted so the video element exists when the stream starts. */}
      <div className={cameraStep || phase === "starting" ? "grid gap-5 lg:grid-cols-[1.35fr_1fr]" : "hidden"}>
        <div className="on-panel relative self-start overflow-hidden rounded-[var(--radius-panel)] bg-panel">
          <div className="relative aspect-[4/3] w-full">
            <video ref={videoRef} playsInline muted aria-label={t("exam.videoLabel")} className="absolute inset-0 h-full w-full -scale-x-100 object-cover" />
            <canvas ref={overlayRef} aria-hidden="true" className="absolute inset-0 h-full w-full -scale-x-100 object-cover" />
            {phase === "ready" && step?.kind === "hand" && handsFree ? <p role="status" className="absolute inset-x-0 bottom-0 bg-panel/85 px-5 py-4 text-center text-xl font-semibold text-white">{t(inView ? "auto.hold" : "auto.show")}</p> : null}
            {phase === "countdown" ? <Countdown n={countdown} /> : null}
            {phase === "analyzing" ? (
              <div className="absolute inset-0 flex items-center justify-center bg-panel/75 text-white">
                <p className="text-xl font-bold" role="status">
                  {t("exam.measuring")}
                </p>
              </div>
            ) : null}
          </div>
        </div>
        <div className="flex flex-col gap-4">
          {phase === "ready" && step?.kind === "hand" ? <MovementDemo task={step.task} hand={step.hand} /> : null}
          {phase === "ready" ? null : <LivePanel
            cycle={!!cycle}
            count={count}
            steady={steady}
            secondsLeft={phase === "recording" ? secondsLeft : TASK_SECONDS}
            recording={phase === "recording"}
            labels={{ count: t("exam.count"), seconds: t("exam.secondsLeft"), steadiness: t("exam.steadiness"), steady: t("exam.steady"), some: t("exam.someMovement"), more: t("exam.moreMovement") }}
            soFar={(n) => t("exam.soFar", { n })}
          />}
          {quality && (phase === "ready" || active) ? (
            <p aria-live="polite" className={`rounded-[var(--radius-control)] border-l-4 px-4 py-3 font-semibold ${quality.ok ? "border-pen bg-wash" : "border-signal bg-signal-soft"}`}>
              {t(`quality.${quality.code}`, { fps: Math.round(quality.fps) })}
            </p>
          ) : null}
          {cameraStep || phase === "starting" ? (
            <StepActions
              phase={phase}
              done={!!current}
              onStart={startStep}
              onCancel={cancel}
              onNext={next}
              onSkip={skip}
              t={t}
              resultText={step?.kind === "hand" ? handResult(step.key, step.hand, current) : ""}
            />
          ) : null}
        </div>
      </div>

      {step?.kind === "voice" && phase !== "setup" && phase !== "starting" ? (
        <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
          <div className="on-panel flex flex-col justify-center gap-4 rounded-[var(--radius-panel)] bg-panel p-6 text-white">
            <p className="text-[0.95rem] text-white/80">{phase === "recording" ? t("voice.listening") : t("task.voice")}</p>
            <div className="h-6 w-full overflow-hidden rounded-full bg-white/15" aria-hidden="true">
              <div className="h-full rounded-full bg-signal transition-[width] duration-100" style={{ width: `${Math.round((phase === "recording" ? micLevel : 0) * 100)}%` }} />
            </div>
            <div className="flex items-end justify-between">
              <p className="font-mono text-6xl font-medium leading-none text-signal">pa-ta-ka</p>
              <div className="text-right">
                <p className="text-[0.95rem] text-white/80">{t("exam.secondsLeft")}</p>
                <p className="font-display text-5xl font-normal tracking-tight leading-none">{phase === "recording" ? secondsLeft : VOICE_SECONDS}</p>
              </div>
            </div>
            {phase === "countdown" ? (
              <p className="font-mono text-6xl font-medium text-signal" aria-hidden="true">
                {countdown}
              </p>
            ) : null}
            <p className="text-sm text-white/75">{t("voice.private")}</p>
          </div>
          <div className="flex flex-col gap-4">
            {shownProblem ? <Alert title={shownProblem.title}>{shownProblem.help}</Alert> : null}
            {phase === "analyzing" ? <Spinner label={t("exam.measuring")} /> : null}
            <StepActions
              phase={phase}
              done={phase === "done"}
              onStart={startStep}
              onCancel={cancel}
              onNext={next}
              onSkip={next}
              t={t}
              startLabel={t("voice.mic")}
              resultText={phase === "done" ? (voiceResult ? voiceLine(voiceResult, t) : t("exam.voiceFail")) : ""}
            />
          </div>
        </div>
      ) : null}

      <p className="sr-only" aria-live="assertive">
        {phase === "countdown" ? `${countdown}` : phase === "recording" ? t("exam.go") : ""}
      </p>
      <Disclaimer />
    </div>
  );
}

const PILL =
  "flex min-h-14 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border-2 border-line bg-card px-3 text-center font-semibold text-ink has-[:checked]:border-pen has-[:checked]:bg-pen has-[:checked]:text-white has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-pen";

function resultLine(a: Analysis, t: T): string {
  const f = a.features as unknown as Record<string, number>;
  if (typeof f.tapCount === "number")
    return `${t("exam.resultCount", { n: f.tapCount, rate: f.rateHz.toFixed(1) })}${a.quality.ok ? "" : ` ${t("exam.resultLow")}`}`;
  return `${t("exam.resultMeasured")}${a.quality.ok ? "" : ` ${t("exam.resultNotInView")}`}`;
}

function voiceLine(v: VoiceAnalysis, t: T): string {
  return `${t("exam.voiceResult", { n: v.features.syllables, rate: v.features.rateHz.toFixed(1) })}${v.quality.ok ? "" : ` ${t("exam.voiceLow")}`}`;
}

function Countdown({ n }: { n: number }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-panel/70 text-white">
      <p className="font-display text-9xl font-normal tracking-tight text-signal" aria-hidden="true">
        {n}
      </p>
    </div>
  );
}

type T = ReturnType<typeof useI18n>["t"];

function StepActions({
  phase,
  done,
  onStart,
  onCancel,
  onNext,
  onSkip,
  t,
  resultText,
  startLabel,
}: {
  phase: Phase;
  done: boolean;
  onStart: () => void;
  onCancel: () => void;
  onNext: () => void;
  onSkip: () => void;
  t: T;
  resultText: string;
  startLabel?: string;
}) {
  const primaryRef = useRef<HTMLButtonElement>(null);
  const showDone = phase === "done" || (done && phase !== "starting" && phase !== "countdown" && phase !== "recording" && phase !== "analyzing");
  // Keep keyboard focus on the control that replaces the one just pressed (Start -> Stop -> Next step).
  // On "ready" the step heading takes focus instead (see FullExam).
  useEffect(() => {
    if (phase === "countdown" || phase === "done") primaryRef.current?.focus();
  }, [phase]);
  if (phase === "starting")
    return (
      <div className="flex flex-col gap-3">
        <Button disabled aria-describedby="camera-getting-ready" className="w-full">
          {startLabel ?? t("exam.begin")}
        </Button>
        {/* Visible next to the disabled button; the setup card's spinner is the live status, so this is plain text. */}
        <p id="camera-getting-ready" className="text-slate">
          {t("exam.cameraReady")}
        </p>
      </div>
    );
  if (phase === "countdown" || phase === "recording")
    return (
      <Button ref={primaryRef} variant="secondary" onClick={onCancel}>
        {t("exam.stop")}
      </Button>
    );
  if (phase === "analyzing") return null;
  if (showDone)
    return (
      <div className="flex flex-col gap-3">
        <p role="status" className="rounded-[var(--radius-control)] bg-wash px-4 py-3">
          {resultText}
        </p>
        <Button ref={primaryRef} onClick={onNext} className="w-full">
          {t("exam.next")}
        </Button>
        <Button variant="secondary" onClick={onStart}>
          {t("exam.redo")}
        </Button>
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      <Button onClick={onStart} className="w-full">
        {startLabel ?? t("exam.begin")}
      </Button>
      <Button variant="ghost" onClick={onSkip} className="self-start">
        {t("exam.skip")}
      </Button>
    </div>
  );
}

function LivePanel({
  cycle,
  count,
  steady,
  secondsLeft,
  recording,
  labels,
  soFar,
}: {
  cycle: boolean;
  count: number;
  steady: SteadyLevel | null;
  secondsLeft: number;
  recording: boolean;
  labels: { count: string; seconds: string; steadiness: string; steady: string; some: string; more: string };
  soFar: (n: number) => string;
}) {
  // The big counter updates on every movement but is not a live region (it would flood a screen reader).
  // A separate, throttled summary is announced every 5 movements; the final count is read from the result.
  const announced = recording && count >= 5 ? Math.floor(count / 5) * 5 : 0;
  const steps: SteadyLevel[] = ["steady", "some", "more"];
  const idx = steady ? steps.indexOf(steady) : -1;
  return (
    <div className="on-panel flex flex-col gap-3 rounded-[var(--radius-panel)] bg-panel p-5 text-white">
      <div className="flex items-end justify-between gap-4">
        {cycle ? (
          <div>
            <p className="text-[0.95rem] text-white/80">{labels.count}</p>
            <p aria-live="off" className="font-display text-8xl font-normal tracking-tight leading-none text-signal sm:text-9xl">
              <span key={count} className={`inline-block ${count ? "count-pop" : ""}`}>
                {count}
              </span>
            </p>
            <p className="sr-only" aria-live="polite" aria-atomic="true">
              {announced ? soFar(announced) : ""}
            </p>
          </div>
        ) : (
          <div className="flex-1">
            <p className="text-[0.95rem] text-white/80">{labels.steadiness}</p>
            <p aria-live="polite" aria-atomic="true" className="mt-1 text-3xl font-bold text-signal">
              {steady ? labels[steady === "steady" ? "steady" : steady === "some" ? "some" : "more"] : "–"}
            </p>
            <div className="mt-3 grid grid-cols-3 gap-1" aria-hidden="true">
              {steps.map((s, i) => (
                <span key={s} className={`h-3 rounded-full ${i <= idx ? "bg-signal" : "bg-white/15"}`} />
              ))}
            </div>
          </div>
        )}
        <div className="text-right">
          <p className="text-[0.95rem] text-white/80">{labels.seconds}</p>
          <p className="font-display text-5xl font-normal tracking-tight leading-none">{recording ? secondsLeft : TASK_SECONDS}</p>
        </div>
      </div>
    </div>
  );
}

