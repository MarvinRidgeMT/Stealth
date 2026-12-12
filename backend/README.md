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

## Endpoints

| Method | Path | Notes |
| --- | --- | --- |
| GET | /api/health | `{ok:true}` |
| POST/GET | /api/patients | `{display_name, condition?: PD\|HD\|other, language?}` -> 201 Patient |
| GET/DELETE | /api/patients/{id} | DELETE cascades sessions + doses -> `{deleted:true}` |
| POST/GET | /api/patients/{id}/sessions | `{kind: full\|quick, recorded_at, analyses: Analysis[], voice?}`; GET newest first |
| POST/GET | /api/patients/{id}/doses | `{taken_at, label?}` |
| GET | /api/patients/{id}/summary | baseline (first 3 full sessions, per hand), latest, changes vs MDC95 (`mdc_source: "placeholder"` until test-retest SEM exists), index_series |
| POST | /api/demo/seed | synthetic 2-week PD patient ("Synthetic demo data", `synthetic: true`) |

Unknown patient -> 404. Invalid Analysis/Quality/Features, series `t`/`v` length mismatch, > 600 series points or > 600 events -> 422.
Analysis accepts one optional backend extension field, `hand: "left"|"right"`, used for per-hand summaries.

## Tap mirror

`app/features/tap.py` `analyze(recording)` mirrors `packages/motor-core` tap analysis exactly (same constants).
Parity: `python .unlazy/motorprint/checks/parity.py` from the repo root, and `tests/test_parity_fixtures.py`.
