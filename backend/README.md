# MotorPrint backend (FastAPI)

MotorPrint measures movement. It does not diagnose or give medication advice. Share results with your clinician.

Stores features only (never video or audio): patients, sessions (analyses + voice as JSON, series <= 600 points), doses.

## Run

```bash
cd backend
pip install -r requirements.txt          # add --break-system-packages on system Python
uvicorn app.main:app --reload --port 8000
python -m pytest -q                       # tests use a temp SQLite DB
```

Env:
- `DATABASE_URL` (default `sqlite:///./data/motorprint.db`; directory is created; Postgres URLs work with a driver installed)
- `FRONTEND_ORIGIN` extra CORS origin(s), comma-separated (localhost:3000 always allowed)
- `ANTHROPIC_API_KEY` (optional): report claims written by Claude (`claude-sonnet-5-5`), only on
  `POST /api/patients/{id}/report/regenerate`; without it, or when verification fails 3 times, a deterministic
  template writes them. Either way every claim is verified.
- `ADMIN_KEY` (optional): enables `GET /api/patients` (list) for requests with header `X-Admin-Key: <ADMIN_KEY>`.

**Database reset (2026-12-12):** patient ids changed from integers to random strings. On start-up an old SQLite
file with the integer schema is renamed to `<file>.legacy-<epoch>` and a fresh database is created (re-seed the
demo). Postgres: drop the tables by hand. Browsers holding an old numeric id get 404 and create a new patient.

## Endpoints

| Method | Path | Notes |
| --- | --- | --- |
| GET | /api/health | `{ok:true}` |
| POST | /api/patients | `{display_name (1-80 chars), condition?: PD\|HD\|other, language?}` -> 201 Patient `{id: string (32 hex), ...}` |
| GET | /api/patients | admin only: 404 unless `ADMIN_KEY` is set and `X-Admin-Key` matches |
| GET/DELETE | /api/patients/{id} | DELETE cascades sessions + doses -> `{deleted:true}`; synthetic patient -> 403 |
| POST/GET | /api/patients/{id}/sessions | `{kind: full\|quick\|retest, recorded_at, analyses: Analysis[] (<= 12), voice?, client_id?}`; GET newest first. `client_id` (optional, `[A-Za-z0-9_-]{1,64}`, the client's uuid) is an idempotency key: unique per patient, a repeat POST with the same value returns the stored session with **200** instead of creating a duplicate (201 for a new one). `retest` = repeated same-day trials, used only for ICC/SEM/MDC. POST to the synthetic patient -> 403 |
| POST/GET | /api/patients/{id}/doses | `{taken_at, label? (<= 80 chars)}`; POST to the synthetic patient -> 403 |
| GET | /api/patients/{id}/summary | `{baseline, baseline_sd, mdc, mdc_source, sem, icc?, latest, changes:[{feature, hand, baseline, latest, delta, z, mdc, trend_delta, trend_method, exceeds_mdc, direction, better, latest_session_id, latest_recorded_at, latest_hours_since_dose, n_checks}], index_series, index_mdc, index_formula, dose_matching:{method: on_window\|none, window_h, n_baseline, n_latest, n_excluded?, note}, excluded_quality:{sessions, analyses}}` |
| GET | /api/patients/{id}/dose-response | `{points:[{session_id, hours_since_dose, index}], curve:[{h, fit, lo, hi}], time_to_on_h, wearing_off_h, peak_h, off_level, threshold, definition, method, note?}` |
| GET | /api/patients/{id}/report | never calls the LLM: the cached verified LLM report for unchanged data, else the template. `{summary_patient, summary_clinician, claims:[{audience, text, feature, value, verified, reason}], verified_count, total_claims, disclaimer, synthetic_label, generated_by: llm\|template}` |
| POST | /api/patients/{id}/report/regenerate | the only route that calls the LLM; same body as GET /report. 429 + `Retry-After` if called again within 60 s for the patient or more than 10 times a minute overall |
| GET | /api/patients/{id}/report.pdf | clinician PDF: banner if synthetic, verified summary, trend + dose-response charts, feature table, "N of N claims verified", disclaimer footer on every page |
| GET | /api/patients/{id}/fhir | FHIR R4 Bundle (collection) of Observations, one per session per feature, UCUM units, subject `Patient/{id}` |
| GET | /api/validation | `{benchmark:{cases, n, mae, max_abs_err, by_fps}, slowmo:{status}, test_retest:{features:{f:{icc, sd, sem, mdc, n_groups, k}}, n_sessions, note?}}` (curated cohort only) |
| PUT | /api/admin/patients/{id}/validation-cohort | admin only (`X-Admin-Key`); `{validation_cohort: bool}` |
| POST | /api/demo/seed | synthetic 2-week PD patient ("Synthetic demo data", `synthetic: true`) -> `{patient_id}`; reuses the existing one; `?fresh=1` replaces it |

Unknown patient -> 404. Invalid Analysis/Quality/Features, series `t`/`v` length mismatch, > 600 series points or
> 600 events, NaN/Infinity anywhere, `quality.reasons` > 20 items or > 200 chars each -> 422 (the error lists
`loc/msg/type` only and never echoes the input). Request body > 1 MB -> 413.
Analysis accepts one optional backend extension field, `hand: "left"|"right"`, used for per-hand summaries.

## Tap mirror

`app/features/tap.py` `analyze(recording)` mirrors `packages/motor-core` tap analysis exactly (same constants).
Parity: `python .unlazy/motorprint/checks/parity.py` from the repo root, and `tests/test_parity_fixtures.py`.

## Analytics (Tier 2)

Change detector (`app/summary.py`, full formulas in its docstring)
- Baseline = first 3 `full` sessions per hand. Personal z = (x - baseline mean) / max(baseline SD, SEM).
- SEM = SD * sqrt(1 - ICC(3,1)); MDC95 = 1.96 * sqrt(2) * SEM. ICC(3,1) (`app/stats.py`, numpy; cross-checked
  against pingouin in tests) over `retest` sessions grouped by patient + hand + day. `mdc_source`:
  `test_retest` (this patient's own retest data) > `placeholder` (documented SEMs). Other patients' retest data
  is never pooled into a patient's flags (anyone could post it); `GET /api/validation` shows only the curated cohort (below).
- Quality gate: tap analyses with `quality.ok == false` are stored and listed but excluded from baseline,
  latest, trend, index, dose-response and the report; `excluded_quality` counts them.
- `exceeds_mdc` only if |latest - baseline| > MDC95 **and** the robust trend level (Theil-Sen over the last
  14 days, >= 5 checks; else median of last 5, >= 3 checks) is also beyond MDC95 in the same direction.
  One OFF-state check never flags.
- Motor index (higher = better, 0 = personal baseline) = mean over hands of
  mean(z_rateHz, z_meanAmplitude, z_decrementRatio, -z_itiCV). `index_mdc` propagates feature SEMs.
- Dose-phase matching (when doses are logged): each session is classified by hours since the most recent
  prior dose. Baseline (first 3 full sessions), each change's `latest` and the sustained-trend check use only
  checks 1-3 h post-dose (typical ON window), so medication timing alone cannot raise a flag. Chosen over
  dose-adjusted residuals because a residual model is fit on the same checks that carry the trend (confounded
  when check timing drifts), while a window is assumption-light and explainable: "compared with checks taken
  at a similar time after medication". Out-of-window checks still appear in `index_series` and the
  dose-response curve. `dose_matching.method` is `none` with no doses (or no full session in the window);
  the unmatched behavior is then unchanged. Top-level `latest` remains the most recent check overall.
  The report states the matching in plain language and every claim (window bounds, matched count) verifies.

Dose-response (`app/dose_response.py`): index vs hours since the most recent prior dose (0-6 h, >= 25 points),
LOWESS (frac 0.3) on a 0.1 h grid, 95% residual bootstrap band (200, fixed seed). off_level = lowest fit before
the peak; threshold = off_level + index MDC95; `time_to_on_h` = first hour the fit reaches it,
`wearing_off_h` = first hour after the peak it drops below it; null when not determinable.
Seeded demo patient: ON 0.5 h, wearing-off 3.8 h (generated from the seed's ON/OFF model, not hard-coded).
LOWESS NaNs on sparse check hours are dropped from the curve (previously a 500 via StopIteration).

Seed ground truth (`app/seed.py` header): right-hand amplitude truly declines 30% over 14 days (~0.28 vs
MDC95 0.22); right-hand rate and the whole left hand have no true trend (dose-cycle effects only). Every day
has one two-hand check 1.25-2.75 h post-dose so the matched comparison is powered.
`tests/test_seed_truth.py` checks recovery over 8 seeds; over 50 seeds: amplitude flagged 49/50 (seeds 0-49; seed 17 misses: delta -0.198 vs MDC95 0.222), 0 false flags (re-measured 02:50 EST with scripts/validation/measure_numbers.py)
(at a 20% decline, below MDC95, it is flagged 7/50, as expected).

Report verifier (`app/report/verifier.py`): each claim names one dotted path in the report context; every
number must equal that value within its written rounding (unit conversions only when written: % for ratios,
s for *Ms, minutes for *_h); a written sign (+/-) must match the value's sign; number words one..twenty (and
"X and a half") are parsed and checked, multipliers/fractions in words (twice, half, double) are rejected.
Direction words must match the change: faster/slower, higher/lower, increased/decreased, rose/fell, went up/down,
dropped by sign; improved/better/worse/worsened by sign x feature polarity (rate, amplitude, decrementRatio:
higher = better; itiCV, amplitudeCV: higher = worse). Banned (claim rejected): diagnos*, UPDRS, Hoehn-Yahr,
stage, severity, prognosis, progress*, any disease name (Parkinson's, Huntington's, disease, bradykinesia,
dyskinesia, chorea, ...), interpretation words (suggests, indicates, consistent with, sign of, symptom), "you
should", and any medication word (dose, medication, levodopa, pill, tablet, ...) together with an advice,
amount or timing word (take, skip, adjust, change, increase, decrease, delay, move, earlier, later, more, less,
consider, talk to, ask, timing, ...). Hyphenated descriptive compounds ("post-dose", "two-week") do not count.
Only verified claims
are rendered. The disclaimer is returned in `disclaimer` (it contains the word "diagnose", so it is kept out of
the scanned prose); clients must display it.

## Hackathon security limits

- No user accounts. A patient id is a random 128-bit value and acts as the access key: whoever holds it can read,
  add to and delete that record. It is shown in the app URL and sent in the FHIR export (`Patient/{id}`); the
  PDF shows only the first 8 characters. Do not share ids or URLs.
- The patient list is hidden (404) unless `ADMIN_KEY` is set. Ids are never sequential or reused (SQLite
  `AUTOINCREMENT` for sessions and doses).
- The synthetic demo patient is read-only through the API (403 on POST sessions/doses and DELETE).
- Input caps: body 1 MB (413), 12 analyses per session, 600 series points/events, strings 80-200 chars,
  NaN/Infinity rejected. Rate limits are in memory (single process; reset on restart), only on report
  regeneration. There is no per-IP limit on other routes; put the API behind a proxy with limits for real use.
- `GET /api/validation` test-retest numbers use only the **curated validation cohort**: patients with
  `validation_cohort = true`. The public API cannot set it (extra fields are rejected); it is set only by
  - HTTP: `PUT /api/admin/patients/{id}/validation-cohort` with body `{"validation_cohort": true|false}` and header
    `X-Admin-Key: $ADMIN_KEY` (404 when `ADMIN_KEY` is unset or wrong), or
  - CLI (same `DATABASE_URL` as the API): `python -m app.cohort list | add <id>... | remove <id>...`.
  The cohort starts empty, so the page reports "No validation recordings yet." (`test_retest.note`) until
  real retest recordings are added to it. Record the retest sessions (kind `retest`) on a dedicated patient,
  then add that patient to the cohort.
- Existing databases are upgraded at startup (`app.db.add_missing_columns`): adds `patients.validation_cohort`
  and `sessions.client_id` with its unique index. No other migrations are run.


## API key for AI-written reports (optional)

Put `ANTHROPIC_API_KEY=...` in `backend/.env` (gitignored) and start with
`python -m uvicorn app.main:app --port 8000 --env-file .env`. Without a key, reports use the verified template.
