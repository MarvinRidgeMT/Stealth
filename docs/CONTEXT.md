# Context log (newest first)

## 2026-12-12 13:20 EST - scheduled check (branch `scheduled-checks`)
- **Tests (main @c1bd1de):** motor-core `npx vitest run` 70/70 pass; backend `pytest -q` 170/170 pass; frontend `npm ci && npm run build` succeeds (9 routes).
- **Progress:** Go/no-go PASSED (~06:30); Tier 1-3 built, reviewed, AI report live-verified: on track. **At risk (3 h 10 min to the 4:30 submit):** no deploy URL recorded yet (planned after freeze, now 3 PM); validation recordings still open (3 "TO FILL" rows in `docs/submission/devpost.md`); demo video and Devpost not done. No CONTEXT update since 10:45.
- **Next action:** deploy now per `deploy/CHECKLIST.md` (Render + Vercel, set ANTHROPIC_API_KEY on host) and run `bash e2e/run.sh` against it; then record the video on the deployed URL. If validation recordings won't fit, replace TO FILL rows with the synthetic benchmark numbers, labeled as synthetic.
- **Research (d, pitch stats):** ~50% of levodopa users get motor fluctuations within 3-5 years (>80% by 10 y); patient diaries agree poorly with observers (kappa 0.36); only 9% of U.S. Medicare PD patients see a movement disorders specialist, ~40% no neurologist; 1.1 M Americans, ~90k new/yr. See `docs/research/pitch-statistics.md`.
- **Note:** restored the 07:30 scheduled-check entry dropped when merging main into this branch.

## 2026-12-12 10:45 EST - dashboard index chart matches the change detector
- **Problem (from Anish's screenshot):** the top "Overall movement" chart drew 16 red "outside range" diamonds, mostly quick checks taken when the medication had worn off, while "What changed" says only 1 real change. Contradicted the core story.
- **Fix:** backend `index_series` items now carry `hours_since_dose` and `in_window` (+1 test, 170 backend). Chart: only comparable (in-window) checks can be red; the 15 off-window checks are hollow circles labeled "Taken outside 1-3 h after a dose: medication timing, never flagged"; legend/screen-reader text in EN/ES/HI. Demo now shows 1 red diamond + 15 hollow.
- **Verified:** frontend build/lint/31 tests, 3 static oracles, e2e smoke, screenshot of the chart.

## 2026-12-12 10:02 EST - feature freeze moved to 3:00 PM; API key rotated
- **Decision (Anish):** feature freeze is now **3:00 PM EST** (was noon). Submit target still 4:30 PM, hard close 5:00 PM.
- **Key:** Anish rotated the Anthropic key (old one was exposed in chat); new key goes in `backend/.env` (gitignored).
- **Next:** restart backend with `--env-file .env` to load the merged AI-report code; then deploy, recordings, video, Devpost.

## 2026-12-12 09:55 EST - GO confirmed; AI report fix merged (live-verified version)
- **Go/no-go PASSED (~06:30):** Anish ran the live tap test on his webcam; it works. Staying on MotorPrint.
- **AI report root cause (found and live-verified on Anish's Mac by his Codex session, 06:30):** claude-sonnet-5-5 thinks by default; the thinking used the whole max_tokens=2000, the JSON came back truncated, every attempt failed with JSONDecodeError and the report silently fell back to the template. Fix: `thinking={"type":"between_tools"}` (no pre-answer thinking on this model), max_tokens 4000, prompt lists the verifier's banned words and "N hours post-dose" phrasing, and after retries keep only verified claims if >= 3 per audience remain (`dropped_claims`), else template. Live: 3/3 direct runs generated_by=llm with all claims verified (13/13, 10/10, 13/13) in 13-21 s; through localhost:3000 regenerate 200 in 18 s, then GET /report serves the cached AI report.
- **Lead merge (this commit):** took that live-verified call + salvage; dropped the lead's untested forced-tool-use variant from 06:40 (could conflict with thinking); kept the lead's tolerant parsing (code fences/prose) and failure logging; `experimental.proxyTimeout: 150_000` in `frontend/next.config.ts`. Tests: `backend/tests/test_llm_salvage.py` (+1 fenced-reply case); backend 169 passed; all backend oracles + parity pass.
- **Local run:** backend can load the key from `backend/.env` (gitignored): `.venv/bin/uvicorn app.main:app --port 8000 --env-file .env`.
- **Next (by 4:30 PM):** deploy after noon freeze (set ANTHROPIC_API_KEY on the host), slow-mo + test-retest recordings, demo video, Devpost.

## 2026-12-12 07:30 EST - scheduled check (branch `scheduled-checks`)
- **Tests (main @a35c81a):** motor-core `npx vitest run` 70/70 pass; backend `pytest -q` 166/166 pass; frontend `npm ci && npm run build` succeeds (9 routes).
- **Progress:** Tier 1-3 built and reviewed (ahead). Live on Anish's Mac as of 06:40; first real webcam take counted 11 taps. **Behind:** go/no-go not closed (needs Anish's own tap count vs app, 3 takes, +/-1); AI report fix not yet confirmed on his machine. **At risk:** deploy (noon, needs accounts), validation recordings, demo video; feature freeze 12 PM, submit 4:30 PM.
- **Next action:** Anish finishes the go/no-go (3 x 10 s at /test, count himself), then starts deploy per `deploy/CHECKLIST.md`.
- **Research:** no new camera-based PD/HD motor-monitoring launch found for Dec 2026. Cleared rivals are phone-sensor (Neu Health tremor 510(k)) or wearables (Empatica/PKG CE MDR, NeuroRPM); video tools (VisionMD, arXiv tapping work) are research-only; HD work is research-only. Pitch: no install, no hardware, dose-timed, video stays on device; don't claim "first". See `docs/research/competitors-camera-motor-monitoring.md`.

## 2026-12-12 06:15 EST - frontend proxies /api to the backend (same origin)
- **Why:** on Anish's Mac the app on :3000 could not call the backend on :8000 from the Claude desktop browser pane (ERR_BLOCKED_BY_CLIENT on the cross-origin call). Backend itself verified on his machine: health, seed, summary (only right-hand amplitude flagged), dose-response 0.5/3.8 h, report 25/25, PDF, validation.
- **Change:** `next.config.ts` rewrites `/api/*` to `BACKEND_URL` (default http://localhost:8000); `API_BASE` defaults to same origin; SW caches only same-origin `/api/validation`, never other `/api/*`. `.env.example`, README, `deploy/vercel.md` + `CHECKLIST.md` now use `BACKEND_URL` (no CORS needed on Vercel).
- **Verified:** build, lint, 31 frontend tests, all 3 static oracles; proxy smoke (backend :8091 + `next start` :3091): health, seed, report 25/25, PDF, Retry-After all through the frontend origin; `bash e2e/run.sh` E2E_SMOKE_OK.
- **Anish:** `git pull`, in `frontend/` delete `.env.local` and `cp .env.example .env.local`, restart `npm run dev`. AI report path not yet confirmed on his machine (regenerate calls were interrupted).

## 2026-12-12 04:50 EST - build complete pending human steps; WAKE-UP CHECKLIST
- **State:** all planned Tier 1-3 features built, independently reviewed (19 findings), fixed, re-reviewed (5 new issues), fixed again. Lead re-ran every gate: 45 of 46 met. The 1 unmet is the webcam go/no-go, which needs Anish.
- **Measured now:** 265 tests (motor-core 70, backend 164, frontend 31); TS/Python tap parity exact on 7 fixtures; e2e smoke `bash e2e/run.sh` passes (~1 min); synthetic benchmark exact at 30/60 fps, 15 fps undercounts fast tapping (app requires >= 20 fps); demo seed: ON 0.5 h, wearing-off 3.8 h, only right-hand tap size flagged (the seeded true change), 25/25 report claims verified, true change recovered in 49/50 seeds with 0 false flags.
- **Security model (hackathon):** patient id = random 32-hex capability; no public list; synthetic patient read-only; 1 MB body cap; LLM only via explicit regenerate (rate-limited). See backend/README "Hackathon security limits".
- **WAKE-UP CHECKLIST (Anish):**
  1. `git pull`, then README "Run it locally" (backend :8000 + frontend :3000). Old local DBs are renamed `*.legacy-<epoch>`; click Demo to re-seed.
  2. **Go/no-go:** http://localhost:3000/test, 3 takes x 10 s, count taps yourself; app within +/-1 = GO. Also do one take with each hand and check the result says the right hand (R10, unverifiable without a real hand).
  3. Try /exam once end to end (camera + mic) on a laptop and a phone.
  4. Decide: set `ANTHROPIC_API_KEY`? Template report is fully verified without it; AI path is only used via "Regenerate with AI". Leaving it unset is the safest demo.
  5. Deploy at ~noon: `deploy/CHECKLIST.md` (Render blueprint `render.yaml` + Vercel with root `frontend`, include files outside root). Needs your accounts.
  6. Validation recordings: `scripts/validation/README.md` (240 fps slow-mo vs webcam, 5x test-retest per person), then fill the TO FILL rows in `docs/submission/devpost.md`.
  7. Video: `docs/submission/demo-script.md` (3:00). Submit by 4:30 PM.

## 2026-12-12 04:30 EST - scheduled check (branch `scheduled-checks`)
- **Tests (re-run on main @06c2712):** motor-core `npx vitest run` 70/70 pass; backend `pytest -q` 164/164 pass; frontend `npm ci && npm run build` succeeds (all routes incl. /test, /exam, /patients/[id]/report, /validation).
- **Progress:** Tier 1-3 code is ahead of schedule (all built, reviewed, re-reviewed). **Behind:** 3 AM go/no-go (live tap count on a real webcam) still not run; it is past the gate. **At risk:** deploy (needs Anish's accounts), validation recordings, demo video. Note: the entry above is stamped 04:50 EST but was committed before this 04:30 check.
- **Next action:** Anish runs the go/no-go at http://localhost:3000/test (3 x 10 s, within +/-1 tap) as soon as he wakes; everything else waits on it.
- **Research:** published OFF->ON tapping changes are modest: speed ~+16%, frequency ~+13%, amplitude only ~+4% (n.s.), decrement nearly unchanged (Lange 2025, n=154). The demo seed's swings (rate +67%, amplitude +61%, decrement -86%) are 4-15x larger; consider shrinking them (needs re-running the 49/50 recovery check). Pitch upside: the seeded true change is in amplitude, the feature levodopa moves least. See `docs/research/levodopa-off-on-tapping-effect-sizes.md`.

## 2026-12-12 03:55 EST - review fixes landed; integration green; re-review + e2e smoke running
- **Committed + verified (lead re-ran gates):** backend fixes (113 tests: random 32-hex patient ids, no public list, synthetic patient read-only, seed reuse, quality-failed takes excluded, NaN/1 MB/field caps, hardened verifier, LLM only via POST .../report/regenerate with 429 + Retry-After exposed) and frontend fixes (30 unit tests; /exam Start waits for camera — lead re-ran the fake-camera browser test; stale/synthetic id recovery; full ES/HI incl. disclaimer; offline de-dup; handedness from the selected hand; axe 0 violations on main pages; SW caches no patient data).
- **Integration:** TS/Python parity PASS; all suites + build PASS. Devpost test counts updated (213 tests).
- **Heads-up:** old local SQLite DBs with integer ids are renamed `*.legacy-<epoch>` on backend start; re-seed the demo.
- **Running:** independent re-review of all 19 findings + reusable e2e smoke test (`e2e/run.sh`) for pre-deploy checks.
- **Still needs Anish:** webcam go/no-go (and one real take per hand to confirm left/right labels), deploy accounts, slow-mo + test-retest recordings, video.

## 2026-12-12 03:05 EST - review in, fix wave running; numbers corrected
- **Correction:** seed recovery is **49/50** seeds (seed 17 misses), 0 false flags — not 50/50 as written at 02:35. Current seed: ON 0.5 h, wearing-off 3.8 h, 25/25 claims verified. Re-measure anytime: `python scripts/validation/measure_numbers.py`.
- **Committed:** deploy configs (`render.yaml`, `deploy/` Fly + Vercel + CHECKLIST), validation scripts (`scripts/validation/`: slow-mo compare, retest upload + summary, measure_numbers), Devpost draft + 3-min demo script (`docs/submission/`), independent review (`docs/reviews/2026-12-12-review.md`: 2 blocker, 4 high, 8 medium, 5 low).
- **Fix wave running:** frontend (R1 /exam Start before camera ready = blocker; stale patient id; full ES/HI translation incl. disclaimer; offline queue de-dup; handedness; screen-reader/focus/chart a11y; SW must not cache patient data) and backend (random unguessable patient ids, no public list, no writes to synthetic patient, demo seed reuse, quality-failed takes excluded, NaN/size limits, verifier hardening, LLM only on explicit regenerate). Lead regression oracles confirmed failing before the fix.
- **3 AM go/no-go:** not run (needs Anish's webcam). Building continues on MotorPrint.

## 2026-12-12 02:35 EST - all Tier 1-3 features in; integration green; review + deploy prep running
- **Committed + verified by lead:** frontend Tier 2+3 (/exam 5 hand tasks + on-device pa-ta-ka voice, EN/ES/HI speech, dose log with +1/+2/+3 h reminders, dashboard with flags + dose-matching note + dose-response chart, HD panel, /patients/[id]/report with "N of N claims verified" + PDF/FHIR, PWA + offline save queue); backend dose-phase-matched change detection (ON window 1-3 h; seeded truth: only right-hand amplitude declines; recovered 50/50 seeds, 0 false flags).
- **Integration gates:** TS/Python parity PASS; motor-core + backend + frontend build all green together PASS. Open: webcam go/no-go (Anish).
- **Running:** independent review (code, product rules, security, WCAG AA) -> `docs/reviews/2026-12-12-review.md`; deploy configs (Render/Fly/Vercel), validation scripts (slow-mo compare, test-retest), Devpost draft + demo script under `docs/submission/`.
- **Next:** fix wave for review blockers/highs; translate disclaimer for ES/HI if reviewer agrees; freeze at noon.
- **Note:** a tool used by the UI agent printed a message urging a plugin reinstall from another source; it was ignored. Mentioning so Anish knows.

## 2026-12-12 02:05 EST - Tier 1 + most of Tier 2/3 landed; README with run steps
- **Committed and verified by lead re-runs:** frontend Tier 1 (build + lint + 12-point static oracle; headless Chrome with fake camera ran the full /test flow; save-to-record works against the live backend); motor-core Tier 3 (70 tests; tremor, open-close, pronation, voice oracle); backend Tier 2 (67 tests; ON 0.7 h, wearing-off 3.8 h on the seed; 22/22 report claims verified; PDF; FHIR; validation). TS/Python parity still exact.
- **Finding fixed in flight:** demo change flags were mostly caused by dose timing (ON baseline vs checks anywhere in the dose cycle). Agent now adding dose-phase-matched comparison with a seeded ground truth (right-hand amplitude truly declines; rate and left hand don't) and a lead oracle that requires exactly that to be recovered.
- **Running:** frontend Tier 2+3 (full multi-task exam with voice, EN/ES/HI speech, dose log, dashboard flags, dose-response chart, verified report page, PWA/offline); backend dose-matching fix.
- **Benchmark:** 30/60 fps exact; 15 fps undercounts fast tapping (MAE 5.3 at 15 fps) -> app requires >= 20 fps.
- **When Anish wakes up (needs him):** (1) `git pull`, follow README "Run it locally", open http://localhost:3000/test, do 3 takes of 10 s tapping while counting taps yourself; app count within +/-1 = go. (2) Optional: set `ANTHROPIC_API_KEY` in backend env for LLM-written report claims (template works without it). (3) Decide deploy accounts (Vercel + Render/Fly). (4) Record 240 fps slow-mo + test-retest takes for validation.

## 2026-12-12 01:25 EST - motor-core + backend verified and committed; Tier 2/3 agents running
- **User:** asleep since 01:14; asked lead to keep going on autopilot and cover everything.
- **Verified (lead re-ran independent oracles):** motor-core 26 tests + 15-check ground-truth oracle + tsc + 7 tap fixtures; backend 33 tests + API oracle (incl. 600-point cap, cascade delete, synthetic seed with 31 sessions). TS vs Python tap features match exactly on 7 fixtures (PARITY_OK 7).
- **Contract change:** `Analysis.hand?: "left" | "right"` (backend summaries are per hand); `analyze()` fills it.
- **Running now:** backend Tier 2 (MDC change detector with sustained-trend rule, dose-response LOWESS + bootstrap band, verified report with LLM or template fallback, PDF, FHIR, /api/validation); motor-core Tier 3 (open-close, pronation, tremor PSD, pa-ta-ka voice, synthetic benchmark -> `fixtures/benchmark.json`). Frontend Tier 1 agent still running; frontend Tier 2+3 starts after it.
- **3 AM go/no-go:** can't be run without Anish's webcam. Lead keeps building MotorPrint (no switch to backup) and leaves the decision for Anish when he wakes; see the "When you wake up" checklist in the next entries.

## 2026-12-12 01:15 EST - Tier 1 build started: 3 parallel agents
- **Running now (background, Opus):** motor-core vision pipeline (`packages/motor-core/**`, `fixtures/**`), FastAPI backend (`backend/**`), Next.js UI (`frontend/**`). Sub-agents don't commit; lead integrates.
- **Contract additions:** motor-core also exports `computeQuality` and `TapStream` (live incremental tap counter for /test); fixtures are `{recording, expected}`; backend mirror `backend/app/features/tap.py`; motor-core documents constants in `packages/motor-core/ALGORITHM.md` for the Python mirror; backend rejects series > 600 points.
- **Completion gates (lead-owned, local `.unlazy/motorprint/`):** independent oracles for motor-core (synthetic ground truth), backend API, frontend static checks, plus TS/Python parity and all-suites-green integration.
- **Next:** reverify each leaf when it returns, integrate, commit. Then Anish runs `/test` on his laptop for the 3 AM go/no-go.
- **Blockers:** the go/no-go needs a real webcam; the cloud workspace has none.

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
