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
- `ANTHROPIC_API_KEY` (optional): report claims written by Claude (`claude-sonnet-5-5`); without it, or when
  verification fails 3 times, a deterministic template writes them. Either way every claim is verified.

## Endpoints

| Method | Path | Notes |
| --- | --- | --- |
| GET | /api/health | `{ok:true}` |
| POST/GET | /api/patients | `{display_name, condition?: PD\|HD\|other, language?}` -> 201 Patient |
| GET/DELETE | /api/patients/{id} | DELETE cascades sessions + doses -> `{deleted:true}` |
| POST/GET | /api/patients/{id}/sessions | `{kind: full\|quick\|retest, recorded_at, analyses: Analysis[], voice?}`; GET newest first. `retest` = repeated same-day trials, used only for ICC/SEM/MDC |
| POST/GET | /api/patients/{id}/doses | `{taken_at, label?}` |
| GET | /api/patients/{id}/summary | `{baseline, baseline_sd, mdc, mdc_source, sem, icc?, latest, changes:[{feature, hand, baseline, latest, delta, z, mdc, trend_delta, trend_method, exceeds_mdc, direction, better, latest_session_id, latest_recorded_at, latest_hours_since_dose, n_checks}], index_series, index_mdc, index_formula, dose_matching:{method: on_window\|none, window_h, n_baseline, n_latest, n_excluded?, note}}` |
| GET | /api/patients/{id}/dose-response | `{points:[{session_id, hours_since_dose, index}], curve:[{h, fit, lo, hi}], time_to_on_h, wearing_off_h, peak_h, off_level, threshold, definition, method, note?}` |
| GET | /api/patients/{id}/report | `{summary_patient, summary_clinician, claims:[{audience, text, feature, value, verified, reason}], verified_count, total_claims, disclaimer, synthetic_label, generated_by: llm\|template}` |
| GET | /api/patients/{id}/report.pdf | clinician PDF: banner if synthetic, verified summary, trend + dose-response charts, feature table, "N of N claims verified", disclaimer footer on every page |
| GET | /api/patients/{id}/fhir | FHIR R4 Bundle (collection) of Observations, one per session per feature, UCUM units, subject `Patient/{id}` |
| GET | /api/validation | `{benchmark:{cases, n, mae, max_abs_err, by_fps}, slowmo:{status}, test_retest:{features:{f:{icc, sd, sem, mdc, n_groups, k}}}}` |
| POST | /api/demo/seed | synthetic 2-week PD patient ("Synthetic demo data", `synthetic: true`) |

Unknown patient -> 404. Invalid Analysis/Quality/Features, series `t`/`v` length mismatch, > 600 series points or > 600 events -> 422.
Analysis accepts one optional backend extension field, `hand: "left"|"right"`, used for per-hand summaries.

## Tap mirror

`app/features/tap.py` `analyze(recording)` mirrors `packages/motor-core` tap analysis exactly (same constants).
Parity: `python .unlazy/motorprint/checks/parity.py` from the repo root, and `tests/test_parity_fixtures.py`.

## Analytics (Tier 2)

Change detector (`app/summary.py`, full formulas in its docstring)
- Baseline = first 3 `full` sessions per hand. Personal z = (x - baseline mean) / max(baseline SD, SEM).
- SEM = SD * sqrt(1 - ICC(3,1)); MDC95 = 1.96 * sqrt(2) * SEM. ICC(3,1) (`app/stats.py`, numpy; cross-checked
  against pingouin in tests) over `retest` sessions grouped by patient + hand + day. `mdc_source`:
  `test_retest` (own data) > `test_retest_pooled` (all patients) > `placeholder` (documented SEMs).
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
s for *Ms, minutes for *_h); faster/slower/higher/lower must match the sign of the change; banned phrases
(diagnosis, UPDRS, "you have <condition>", any dose/medication advice) reject the claim. Only verified claims
are rendered. The disclaimer is returned in `disclaimer` (it contains the word "diagnose", so it is kept out of
the scanned prose); clients must display it.
