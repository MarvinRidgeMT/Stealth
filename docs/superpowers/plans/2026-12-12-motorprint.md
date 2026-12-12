# MotorPrint 2.0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A 3-minute camera + voice motor exam in the browser that measures Parkinson's/Huntington's motor features, tracks them against medication timing (medication-response timeline), flags only real change, and produces a verified clinician report. Software only. Video never leaves the device.

**Architecture:** `getUserMedia` camera -> MediaPipe Hand Landmarker (on-device, 21 3D points/frame) -> `packages/motor-core` (pure TS: signals, detectors, features, quality, synthetic generator) -> Next.js UI. Microphone -> Web Audio AudioWorklet -> onset detection (pa-ta-ka). Only features + downsampled series + dose times go to FastAPI, which stores sessions, computes baseline/MDC change detection and the dose-response curve, and writes an LLM summary that a verifier checks against the numbers before rendering the PDF.

**Tech Stack:** `@mediapipe/tasks-vision` HandLandmarker; Next.js 15 + TypeScript + Tailwind + shadcn/ui; uPlot (live), Recharts/visx (dashboards); Serwist + idb (offline); Web Speech API (spoken instructions); Vitest + Playwright. Python 3.13, FastAPI, SQLAlchemy 2 (SQLite, Postgres-ready), NumPy/SciPy, pingouin (ICC), statsmodels (LOWESS), ReportLab + Matplotlib, Claude API (`claude-sonnet-5-5`) or Ollama local model, pytest. Deploy: Vercel + Render/Fly.

**Spec:** Claude Doc "SourceHacks V1 winning strategy" -> section "MotorPrint 2.0: the upgraded design" (https://claude.ai/artifact/9D2ajx5CrdXGYjoDWbG3RY).

**Deadline:** hard close Sat Dec 12, 5:00 PM EST (4 PM CT); internal submit 4:30 PM. **Go/no-go 3:00 AM:** live tap count in browser within +/-1 of manual count on 3 takes, else switch to KidSafe Red Team.

## Global Constraints

- Not a medical device. Every result/report: "MotorPrint measures movement. It does not diagnose or give medication advice. Share results with your clinician." Never output an MDS-UPDRS score, diagnosis or dosing advice.
- Video/audio never leave the browser. Upload only features, quality, downsampled series (<= 600 points), dose timestamps.
- Synthetic demo patient is labeled "Synthetic demo data" everywhere it appears (UI, PDF, video).
- No hardware. Validation = synthetic benchmark + 240 fps phone slow-motion reference + 5x test-retest per teammate.
- Test protocol: each task 10 s per hand; quick check = finger tapping 20 s.
- Amplitudes normalized by hand scale = median distance(landmark 0 wrist, landmark 9 middle MCP). Time in ms.
- Plain language; WCAG AA; keyboard operable; spoken + on-screen instructions; mobile + laptop.

## Shared contract

```ts
type Pt = { x: number; y: number; z: number };
type Frame = { t: number; hand?: { landmarks: Pt[]; handedness: "Left" | "Right"; score: number } };
type Task = "tap" | "openclose" | "pronation" | "tremor_rest" | "tremor_postural";
type Recording = { version: 1; task: Task; hand: "left" | "right"; fps: number; durationMs: number; frames: Frame[];
  label?: { taps?: number[]; condition?: "normal" | "slowed" | "small" | "irregular" } };
type Quality = { fps: number; coverage: number; handScalePx: number; ok: boolean; reasons: string[] };
type TapFeatures = { tapCount: number; rateHz: number; meanAmplitude: number; amplitudeCV: number;
  decrementSlopePct: number; decrementRatio: number; itiMeanMs: number; itiCV: number; hesitations: number;
  openSpeed: number; closeSpeed: number; extraneousMotion: number };
type TremorFeatures = { peakHz: number; bandPower: number; restBandShare: number };
type VoiceFeatures = { syllables: number; rateHz: number; intervalCV: number; rateChange: number };
type Analysis = { task: Task; quality: Quality; features: TapFeatures | TremorFeatures; events: { t: number; amplitude: number }[];
  series: { t: number[]; v: number[] } };
function analyze(rec: Recording): Analysis;          // motor-core
function analyzeVoice(pcm: Float32Array, sampleRate: number): { quality: Quality; features: VoiceFeatures; events: number[] };
function synthRecording(opts: SynthOpts): Recording;  // known ground truth for tests/benchmark/demo
```

Algorithms: One-Euro filter; gap interpolation <= 100 ms; peak detection with hysteresis (prominence >= 25% of p5-p95 range, min separation 80 ms); open-close = mean fingertip-to-palm-center distance; pronation = palm-normal roll angle from landmarks 0/5/17 (unwrapped); tremor = Welch PSD 3-12 Hz on detrended positions; voice = 16 kHz energy + spectral-flux onsets, min 60 ms gap. Quality ok if fps >= 20, coverage >= 0.9, hand scale in range, enough events.

### Backend API (base `NEXT_PUBLIC_API_URL`, default http://localhost:8000)
| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | /api/health | - | `{ok}` |
| POST | /api/patients | `{display_name, condition?: "PD"|"HD"|"other", language?}` | Patient |
| POST | /api/patients/{id}/sessions | `{kind: "full"|"quick", recorded_at, analyses: Analysis[], voice?}` | Session |
| GET | /api/patients/{id}/sessions | - | Session[] newest first |
| POST | /api/patients/{id}/doses | `{taken_at, label?}` | Dose |
| GET | /api/patients/{id}/summary | - | `{baseline, mdc, latest, changes:[{feature, hand, delta, exceeds_mdc}], index_series}` |
| GET | /api/patients/{id}/dose-response | - | `{points:[{hours_since_dose, index}], curve:[{h, fit, lo, hi}], time_to_on_h, wearing_off_h}` |
| GET | /api/patients/{id}/report | - | `{summary_patient, summary_clinician, claims:[{text, feature, value, verified}], verified_count, total_claims}` |
| GET | /api/patients/{id}/report.pdf | - | PDF |
| GET | /api/patients/{id}/fhir | - | FHIR R4 Bundle of Observations |
| POST | /api/demo/seed | - | `{patient_id}` synthetic 2-week PD patient with doses + quick checks |
| GET | /api/validation | - | benchmark + slow-mo + test-retest results |
| DELETE | /api/patients/{id} | - | `{deleted:true}` |

Change detector: personal z-scores vs baseline (first 3 full sessions), MDC95 = 1.96 x sqrt(2) x SEM, SEM from ICC(3,1) on test-retest; flag only |delta| > MDC95 sustained over a 2-week robust trend. Dose-response: index vs hours since last dose; LOWESS + rise/plateau/decline fit; bootstrap 95% band; time_to_on/wearing_off where fit crosses baseline +/- MDC.

Report verifier: LLM gets only the summary JSON; must tag each claim with a feature id; code extracts every number/direction and checks against JSON (within rounding); banned phrases (diagnos*, "you have", dose/medication advice); on failure regenerate (max 2) then template fallback.

---

## Tier 1: core exam (done by 6 AM)
### Task 1: motor-core (packages/motor-core)
- [ ] Vitest first: synthetic 3 Hz taps 10 s @30 fps -> tapCount 30 +/-1; shrinking amplitude -> decrementSlopePct < -2 and decrementRatio < 0.8; jittered ITIs -> higher itiCV; coverage 0.5 -> quality.ok false; half-size hand -> same normalized amplitude +/-5%; 15 fps still detects 3 Hz taps.
- [ ] Implement analyze (tap), quality, synthRecording; export index.ts.
### Task 2: backend core (backend/ — new; StayCovered code is archived)
- [ ] pytest first: patients/sessions API; Python mirror of tap features matches TS on shared fixtures (`fixtures/*.json`); synthetic benchmark writes `validation/results.json`.
### Task 3: frontend core (frontend/)
- [ ] /test: camera permission, framing guide + quality gate, countdown, live landmark overlay, live uPlot distance graph, live tap counter, result card, "export recording JSON".
- [ ] /patients/[id]: sessions + trend chart; /validation page.

## Tier 2: differentiator (done by 11 AM)
- [ ] Dose log + quick-check prompts (frontend); doses API; dose-response endpoint + timeline chart with band and markers.
- [ ] Test-retest ingestion -> ICC/SEM/MDC; change detector + flags on dashboard.
- [ ] Report: LLM summary + verifier + claims panel ("N of N claims verified") + PDF + FHIR export.
- [ ] /api/demo/seed synthetic patient; /demo page.

## Tier 3: breadth (until noon freeze)
- [ ] Open-close, pronation, tremor (rest + postural), voice pa-ta-ka, HD extraneous-motion panel.
- [ ] Offline install (Serwist), spoken instructions in EN/ES/HI.

## Validation runs (lead + product person, from 6 AM)
- [ ] 240 fps slow-mo + 30 fps webcam simultaneous takes (clap sync), 10+ takes incl. slowed/small; label subset manually.
- [ ] 5x test-retest per teammate per hand.

## Schedule (EST)
| When | Milestone | Gate |
| --- | --- | --- |
| 12:45-1:30 AM | Scaffolds: motor-core + tests, Next.js shell, API shell | All run locally |
| 1:30-3 AM | Live tracking + tap detection | **Go/no-go 3 AM** |
| 3-6 AM | Tier 1 complete | |
| 6-8 AM | Sleep in shifts; recordings | |
| 8-11 AM | Tier 2 complete | |
| 11 AM-12 PM | Tier 3; accessibility; **freeze 12 PM** | |
| 12-2 PM | Deploy, e2e on 2 phones + 2 laptops, README with validation numbers | |
| 2-3:30 PM | Video | |
| 3:30-4:30 PM | Devpost + submit | |
