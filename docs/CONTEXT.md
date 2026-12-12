# Context log (newest first)

## 2026-12-12 01:40 EST - build started; motor-core done
- Archived StayCovered `backend/` + plan into `archive/`.
- **`packages/motor-core` done (14/14 tests, typecheck clean):** tap/open-close/pronation analysis (hand-size normalization, gap fill up to 3.5 frames, One-Euro filter, autocorrelation rhythm estimate -> adaptive min peak distance, prominence peaks, sub-frame peak timing), all tap features, tremor (Welch PSD), voice pa-ta-ka onsets, quality gate (fps >= 20, coverage >= 90%, hand size, >= 4 taps), synthetic generator with ground-truth taps, `liveTapCount`/`liveDistance` for the live UI.
- **Stress check:** inside the quality gate's limits F1 >= 0.95 for most conditions. Known weak spots: very noisy landmarks (8% of hand size) at 2 Hz and anything < 20 fps (gate rejects those takes).
- **Running in parallel:** frontend agent (`frontend/`, /test flow first), backend agent (`backend/`, API + Python mirror + benchmark + dose-response + verified report).
- **Next:** integrate frontend with motor-core, check the live test in a real browser before the 3 AM gate.
- **Blocker to watch:** shared 8 GB memory; avoid parallel heavy builds.

## 2026-12-12 00:36 EST - scheduled checks retargeted to MotorPrint
- Scheduled task renamed "MotorPrint build checks and research"; same times (Sat 1:17, 4:17, 7:17 AM, 1:17 PM EST). Reads the MotorPrint plan, runs motor-core/backend/frontend tests if present, checks the 3 AM gate and tiers, and researches MediaPipe tapping accuracy, OFF/ON effect sizes, new competitors, pitch stats. Writes to branch `scheduled-checks` only.
- Standing rule confirmed by user: update context (this file + docs) after every message.
- Next: user starts building; move StayCovered `backend/` to `archive/` first.

## 2026-12-12 00:35 EST - docs synced to MotorPrint 2.0
- CLAUDE.md rewritten for MotorPrint; new plan `docs/superpowers/plans/2026-12-12-motorprint.md` (contracts, API, tiers, schedule).
- Old StayCovered Claude Doc marked as replaced. Strategy doc is the source of truth.
- Still stale: claude.ai Project instructions (user must paste new text); scheduled checks prompt points at the old plan path.
- Next: user starts building; first step is moving `backend/` (StayCovered) to `archive/`.

## 2026-12-12 00:05 EST - MotorPrint 2.0 designed (no code yet)
- **User input:** no patient recordings available; no hardware work (ESP32 idea dropped).
- **Upgraded design (score 9.1, range 8.7-9.2):** camera+voice 3-minute motor exam (tapping, open-close, palm turns, tremor FFT, pa-ta-ka) + medication-response timeline (dose log, per-patient curve, wearing-off estimate) + MDC-based change detector + self-verifying LLM report + offline/multilingual + Huntington's involuntary-movement panel.
- **Validation without hardware:** synthetic benchmark (exact ground truth), 240 fps phone slow-mo reference vs 30 fps webcam, 5x test-retest per teammate (ICC, MDC95).
- **Doc:** "MotorPrint 2.0" section in https://claude.ai/artifact/9D2ajx5CrdXGYjoDWbG3RY (stack, algorithms, tiers, schedule, demo, risks).
- **Next:** user go-ahead to build; then archive StayCovered code and scaffold `packages/motor-core`, `frontend`, `backend` with parallel agents. Gate: live tap count by 3 AM.

## 2026-12-11 23:45 EST - idea pivot under review (StayCovered paused)
- **Why:** judges are global; a NC Medicaid tool is too local. User asked for something ChatGPT can't do, with global impact.
- **Research done:** full strategy doc "SourceHacks V1 winning strategy" (https://claude.ai/artifact/9D2ajx5CrdXGYjoDWbG3RY): 27 ideas scored, 3 parallel research agents checked competitors.
- **Eliminated (incumbents found):** Verified (Google fake-call detection, Trust Onion, BlackCloak), SlopGate (Socket, Aikido, `slopgate-cli`), scam-baiter (Apate.ai, O2 Daisy), stroke check (FAST.AI), Lifeline (RapidSOS, PetaBencana), provenance camera, forecasting arena.
- **Recommended:** MotorPrint (webcam finger-tapping motor exam for Parkinson's + Huntington's, longitudinal, clinician report, on-device). Backup: KidSafe Red Team.
- **Go/no-go gate:** live hand tracking + tap detection in browser by 3 AM.
- **Deadline check:** official deadline is Sat 5 PM EST (4 PM CT); our internal submit target stays 4:30 PM.
- **Waiting on:** user's pick. StayCovered backend code stays in the repo but is paused.

## 2026-12-11 23:00 EST - build kicked off
- **State:** rules engine done (`backend/app/rules`, 20 tests passing). Backend modules written: config, db, vault (encrypted images), extract (Claude vision + demo answer key), services. Not yet: main.py routes, sms.py, packet.py, demo seed.
- **Running in parallel:** frontend agent (`frontend/`), samples agent (`samples/`).
- **Scheduled checks:** Sat Dec 12 at 1:17, 4:17, 7:17 AM and 1:17 PM EST: run tests, review progress against the plan, one expansion-research topic, append findings here on branch `scheduled-checks`.
- **Next (lead):** Task 2 backend API + tests, then integrate with frontend.
- **Blockers:** deploy needs the team's Render/Vercel/Anthropic/Twilio accounts and keys.

## Decisions so far
- Product: StayCovered (repo name `stealth`). Pick over KinCheck and SlopGate; see the Claude Doc.
- Demo clock 2027-04-20; persona Maria Lopez, renewal 2027-07-15 (first enforced renewals after NC's grace period ends June 30, 2027).
- SQLite locally, Postgres-ready via `DATABASE_URL`.
