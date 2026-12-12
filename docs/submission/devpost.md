# MotorPrint (Devpost draft)

> Draft for the SourceHacks V1 submission. Every number below comes from the repo and is listed with its source in
> "Numbers and sources" at the end. Rows marked **TO FILL** wait for the real-world recordings; do not submit
> them as blanks or guesses. Replace `<web>` and `<repo>` links before submitting.

**Title:** MotorPrint

**Tagline:** A 3-minute camera and voice movement check that shows when each Parkinson's dose is working, with no
wearable and no video leaving the phone.

---

## Inspiration

Many people with Parkinson's reach a stage where each dose of medication works for a few hours and then wears off;
motor fluctuations affect about half of patients after five years of disease
([npj Parkinson's Disease, 2022](https://www.nature.com/articles/s41531-022-00331-w)). Today that is tracked with paper
diaries filled in from memory. The products that measure it objectively need a smartwatch or a prescribed wearable.
Huntington's disease has even less: the digital tests that exist run inside drug trials.

Our team has a background in Huntington's research, and we asked a simple question: almost everyone has a phone
camera. Can that camera measure the same movements a neurologist looks at, well enough to see a dose start and wear
off, without ever sending the video anywhere?

## What it does

MotorPrint is a web app (works on a phone or laptop, installable, works offline).

- **3-minute exam:** finger tapping, hand open-close, palm turning, rest and postural tremor, and a spoken "pa-ta-ka"
  test, with spoken and on-screen instructions in English, Spanish and Hindi. A quality gate checks light, distance
  and frame rate before a take counts.
- **Live measurement:** the hand is tracked in the browser and the app counts taps live, then measures speed, size,
  rhythm, slowing over the take (decrement), and tremor frequency.
- **Medication timeline:** patients log doses and do a 20-second tap check at a few times a day. MotorPrint fits a
  personal curve of movement against hours since the last dose and estimates when "on" starts and when wearing-off
  begins.
- **Change detector that is honest about noise:** it only flags a change that is larger than the test's own
  take-to-take noise (minimal detectable change, MDC95) and that holds over a two-week trend. It compares checks taken
  at a similar time after a dose, so a check done while the medicine is wearing off is not mistaken for decline.
- **Verified clinician report:** an AI (Claude) or a fixed template writes a plain-language summary. Before anything
  is shown, a verifier checks every number and every "faster/slower" word against the measured data and rejects
  diagnosis words, rating-scale scores and medication advice. The report shows "N of N claims verified", and exports
  to PDF and FHIR (the standard format clinics import).
- **Huntington's panel:** extra-movement and rhythm-irregularity measures on the same tasks.

The demo patient in the dashboard is invented and labeled **"Synthetic demo data"** everywhere it appears.

**MotorPrint measures movement. It does not diagnose or give medication advice. Share results with your clinician.**

## How we built it

- **On-device perception:** MediaPipe Hand Landmarker in the browser (21 hand points per frame). Video and audio never
  leave the device; only features, downsampled signals (at most 600 points) and dose times are uploaded.
- **Signal processing (`packages/motor-core`, TypeScript):** One-Euro filtering, gap filling up to 100 ms, a peak
  detector with hysteresis for taps, Welch spectrum for tremor, and onset detection for "pa-ta-ka" from the
  microphone. Amplitudes are measured in "hand sizes" so distance from the camera does not matter.
- **Backend (FastAPI, Python):** an exact Python mirror of the tap math (both are tested against the same fixture
  files and match exactly), the change detector (personal z-scores, ICC(3,1), SEM, MDC95, Theil-Sen trend),
  the dose-response curve (LOWESS with a bootstrap 95% band), the report verifier, PDF and FHIR export.
- **Frontend (Next.js 15, React 19, Tailwind):** live exam with landmark overlay, dashboard, dose log, report page,
  validation page; service worker for offline use with a save queue.
- **Validation built into the product:** a synthetic benchmark with exact ground truth across frame rates, plus
  scripts for a 240 fps slow-motion reference and test-retest reliability (`scripts/validation/`).

## Challenges we ran into

- **Medication timing looked like decline.** Our first change detector compared an "on" baseline with checks taken
  anywhere in the dose cycle, so normal wearing-off raised false alarms. In the demo patient, right-hand tap speed
  averages 3.49 Hz 1-3 hours after a dose but 2.15 Hz in the first half hour or 4+ hours after. We switched to
  comparing like with like (checks 1-3 hours after a dose) and built a seeded ground truth to prove it: only
  right-hand tap size truly declines. Over 50 random seeds the detector finds that real change in 49 and raises
  0 false flags.
- **Frame rate limits.** At 15 frames a second the camera sees too few frames per tap: on our benchmark, fast tapping
  is undercounted (average error 5.31 taps at 15 fps vs 0 at 30 and 60 fps). The app now requires at least 20 fps
  and tells the user when the camera is too slow.
- **Making AI text trustworthy.** Language models round, invert directions and drift into advice. The verifier
  ties each sentence to one measured value and checks it within the written rounding; only verified sentences are
  shown.
- **No patients, no hardware.** We could not ethically or practically test on patients during a hackathon, so we validated
  what we can prove: counting accuracy and repeatability, and we say plainly what that does not show.

## Accomplishments that we're proud of

- Tap counts exact (0 error) on all 108 synthetic benchmark runs at 30 and 60 fps.
- TypeScript and Python tap analysis match exactly on every shared fixture.
- Demo patient report: 25 of 25 claims verified.
- 270 automated tests passing (70 motor-core, 169 backend, 31 frontend).
- A change detector that ignores medication timing and still finds the real change (49 of 50 seeds, 0 false flags).
- Everything works with the video staying on the device.

## What we learned

- Measurement noise is the product: a "change" means nothing until you know how much the same person varies from
  take to take.
- Time since the last dose is a hidden variable in almost every home movement measurement.
- Synthetic data with known answers is the fastest way to find bugs in signal code; real recordings are still
  needed to show it works on real hands, so we planned both.
- An LLM is useful for plain language only when code checks every number it writes.

## What's next

- Real-world validation with more people (slow-motion reference and test-retest; first numbers below).
- A study with clinicians comparing the medication timeline with in-clinic ON/OFF ratings.
- More languages, low-end Android tuning, and a clinic dashboard for many patients.

## Built with

TypeScript, Python, Next.js, React, Tailwind CSS, MediaPipe Tasks Vision, Web Audio API, Web Speech API,
IndexedDB (idb), Service Worker, Recharts, FastAPI, SQLAlchemy, SQLite, NumPy, SciPy, statsmodels, ReportLab,
Matplotlib, Claude API (Anthropic), FHIR R4, Vitest, pytest, Render, Vercel.

**Try it:** `<web>` | **Code:** `<repo>`

---

## Numbers and sources

Measured on Sat Dec 12, 2026 (early morning) at commit `e84afef`, from the repo root. Re-run before submitting; if a
value changes, update it here and in the text above.

| Number | Where it comes from (command or file) | Value as measured |
| --- | --- | --- |
| Synthetic benchmark runs | `fixtures/benchmark.json` via `python scripts/validation/measure_numbers.py` (also `GET /api/validation`) | n = 162 (54 per frame rate) |
| Tap count error at 30 fps | same | MAE 0, max error 0 (n = 54) |
| Tap count error at 60 fps | same | MAE 0, max error 0 (n = 54) |
| Tap count error at 15 fps | same | MAE 5.31 taps, max error 30 (n = 54) |
| Runs with exact counts at 30 + 60 fps | same (54 + 54) | 108 |
| Minimum frame rate the app accepts | `backend/app/features/tap.py` `QUALITY["minFps"]` (mirrors `packages/motor-core/ALGORITHM.md`) | 20 fps |
| Max uploaded signal points | `backend/app/features/tap.py` `MAX_SERIES_POINTS` | 600 |
| Gap filled at most | `backend/app/features/tap.py` `MAX_GAP_MS` | 100 ms |
| motor-core tests | `cd packages/motor-core && npx vitest run` | 70 passed |
| Backend tests | `cd backend && python -m pytest -q` | 169 passed |
| Frontend tests | `cd frontend && npm test` | 31 passed |
| Total automated tests | sum of the three rows above | 270 |
| TS/Python parity | `backend/tests/test_parity_fixtures.py` (in the 169) | exact match on all tap fixtures |
| Demo patient: sessions / doses | `measure_numbers.py` (`POST /api/demo/seed`, then GET sessions/doses) | 45 sessions, 42 doses |
| Dose-matching window | `measure_numbers.py` (`summary.dose_matching`) | 1-3 h after the last dose |
| Demo: matched checks / excluded checks | same | 27 matched, 15 outside the window |
| Demo: right-hand tap rate 1-3 h after dose | `measure_numbers.py` (seed sessions) | 3.49 Hz (n = 30) |
| Demo: right-hand tap rate < 0.5 h or >= 4 h after dose | same | 2.15 Hz (n = 7) |
| Demo flag: right-hand tap size change vs MDC95 | `measure_numbers.py` (`summary.changes`) | -0.315 vs 0.222 hand sizes: flagged (the only flag) |
| Demo: right-hand tap rate change vs MDC95 | same | -0.062 vs 0.693 Hz: not flagged |
| MDC source on the demo | same (`summary.mdc_source`) | placeholder SEMs (no real retest data yet) |
| Time to "on" | `measure_numbers.py` (`GET .../dose-response`) | 0.5 h |
| Wearing-off onset | same | 3.8 h |
| Peak | same | 1.8 h |
| Report claims verified | `measure_numbers.py` (`GET .../report`, no API key: template writer) | 25 of 25 |
| FHIR observations in the demo export | `measure_numbers.py` (`GET .../fhir`) | 496 |
| Multi-seed recovery, dose-matched | `measure_numbers.py` (seeds 0-49, `build_demo` + `build_summary`) | true change found 49/50; 0 false flags (50 seeds x 10 feature-hand pairs); miss = seed 17 |
| Multi-seed, doses ignored (for comparison) | same | 50/50 found; 2 false flags |
| Seed ground truth | `backend/app/seed.py` header | right-hand tap size declines 30% over 14 days; nothing else trends |
| Motor fluctuations in PD | [npj Parkinson's Disease 2022](https://www.nature.com/articles/s41531-022-00331-w) (external) | about 50% of patients after 5 years |
| Hand points tracked per frame | MediaPipe Hand Landmarker model (`frontend/src/lib/exam/handTracker.ts`; plan "Architecture") | 21 |
| Trend window for a flag | `backend/app/summary.py` `TREND_WINDOW_DAYS` | 14 days (two weeks) |
| Dose-response band | `backend/app/dose_response.py` (see `backend/README.md` "Dose-response") | 95% residual bootstrap, 200 resamples |
| Framework versions | `frontend/package.json` | Next.js 15.5, React 19.1 |
| Exam length / quick check | product design (`docs/superpowers/plans/2026-12-12-motorprint.md`) | about 3 min / 20 s |
| Slow-motion reference: takes, MAE, bias, Bland-Altman limits | `python scripts/validation/slowmo_compare.py --recordings <dir> --manual <csv> --out backend/validation/slowmo.json` | **TO FILL after recordings** |
| Test-retest: ICC, SEM, MDC95 per feature | `python scripts/validation/retest_summary.py --api <api> --patient <id>` and `GET /api/validation` (`test_retest`) | **TO FILL after recordings** |

Notes:
- Seed recovery is 49/50 over seeds 0-49 (also 49/50 over seeds 1-50), re-measured by the lead at 02:50 EST.
- The slow-motion script self-test (`python scripts/validation/test_slowmo_compare.py`) uses synthetic fixtures; its
  numbers are a check of the script, not real-world accuracy, and are not quoted above.
