# MotorPrint

A 3-minute camera and voice motor exam in the browser for Parkinson's and Huntington's. It measures finger tapping, hand open-close, palm turning, tremor and speech rhythm, tracks them against medication timing, flags only changes larger than normal day-to-day variation, and writes a clinician report in which every number is checked against the measurements.

**MotorPrint measures movement. It does not diagnose or give medication advice. Share results with your clinician.**

Video and audio never leave the device. Hand tracking (MediaPipe) and all signal analysis run in the browser; only features, downsampled signals (at most 600 points) and dose times are sent to the server.

## Run it locally

Needs Node 20+ and Python 3.11+.

```bash
# 1. backend (terminal 1)
cd backend
pip install -r requirements.txt
uvicorn app.main:app --port 8000

# 2. frontend (terminal 2)
cd packages/motor-core && npm install && cd ../..
cd frontend && npm install
cp .env.example .env.local        # BACKEND_URL=http://localhost:8000 (the app proxies /api/* to it)
npm run dev                       # open http://localhost:3000/test
```

Camera access works on `localhost` or HTTPS only.

## Layout

| Path | What |
| --- | --- |
| `packages/motor-core` | Pure TypeScript analysis: filtering, tap/cycle detection, features, quality, tremor spectrum, voice syllables, synthetic recordings, benchmark. Algorithm spec: `ALGORITHM.md`. |
| `backend` | FastAPI: patients, sessions, doses, change detector (ICC/MDC), dose-response curve, verified report, PDF, FHIR export, validation. Exact Python mirror of the tap math. |
| `frontend` | Next.js app: live exam, dashboard, report, validation, demo. |
| `fixtures` | Shared synthetic recordings with expected results (TypeScript and Python are tested against the same files) and the synthetic benchmark. |

## Tests

```bash
cd packages/motor-core && npx vitest run
cd backend && python -m pytest -q
cd frontend && npm run build && npm run lint
```

## Validation

- Synthetic benchmark with exact ground truth (`fixtures/benchmark.json`, labeled "Synthetic demo data"): tap counts are exact at 30 and 60 fps; at 15 fps fast tapping (3.5 Hz and up) is undercounted, so the app requires at least 20 fps.
- Planned with real people: 240 fps phone slow-motion reference against the webcam count, and 5x test-retest per person (ICC, SEM, MDC95).

The demo patient is synthetic and is labeled "Synthetic demo data" everywhere it appears.
