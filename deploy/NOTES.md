# Deploy notes for the lead (changes outside deploy/ that I did not make)

Nothing below blocks the default setup (render.yaml with SQLite on a disk + Vercel). These are optional.

1. **Postgres instead of SQLite (only if you want Render Postgres / free tier with lasting data).**
   `backend/requirements.txt` has no Postgres driver. Add `psycopg[binary]>=3.2` and set
   `DATABASE_URL=postgresql+psycopg://...` (Render's "Internal Database URL" starts with `postgresql://`;
   replace the scheme with `postgresql+psycopg://`, or SQLAlchemy looks for psycopg2). Then in render.yaml
   drop the `disk` block, set `plan: free` if you like, and add a `databases:` entry
   (`- name: motorprint-db, plan: free`) with `DATABASE_URL: fromDatabase: {name: motorprint-db, property: connectionString}`.
   Not tested here (no Postgres in this workspace); the backend tests only run on SQLite.

2. **Vercel preview URLs and CORS.** `backend/app/config.py` allows exact origins only. If you want every
   preview deploy to reach the API, add `allow_origin_regex=r"https://.*\.vercel\.app"` to the CORS middleware
   in `backend/app/main.py` (or a `FRONTEND_ORIGIN_REGEX` env var). For the demo, the production URL in
   `FRONTEND_ORIGIN` is enough.

3. **Python version on Render.** render.yaml sets `PYTHON_VERSION=3.13.5`. If Render rejects that exact version,
   change it to any 3.13.x it lists, or add `backend/.python-version` containing `3.13`.

4. **Cold starts.** Render free and Fly auto-stop sleep the API when idle (first request 30-60 s). render.yaml
   uses `plan: starter` (always on). Before judging/recording, open `<api>/api/health` once.

5. **Docker image not built here** (no Docker daemon in the workspace). I ran the exact container layout
   (`/srv/backend/app` + `/srv/fixtures`, `DATABASE_URL=sqlite:////data/...`, same uvicorn command) directly:
   `/api/health` -> `{"ok":true}`, `/api/validation` reads `fixtures/benchmark.json` (n=162), `/api/demo/seed` -> 201.

6. **Offline/PWA:** MediaPipe WASM and the hand model load from cdn.jsdelivr.net and storage.googleapis.com and are
   cached by `frontend/public/sw.js` after the first online visit. Do one online run of `/test` on each demo device
   before relying on offline mode.

7. **No UI to save retest sessions.** The backend accepts `kind: "retest"` and `frontend/src/lib/api.ts` has the type,
   but no screen saves one. Workaround in place: `scripts/validation/upload_retest.py` uploads exported `/test`
   recordings as retest sessions (tested against a local API). Optional UI fix: a "Save as test-retest trial"
   checkbox on the `/test` result card.

8. **[FIXED by lead 02:50: backend README + devpost corrected; CONTEXT has a correction entry] Number drift to fix in docs (measured early Sat Dec 12, `python scripts/validation/measure_numbers.py`):**
   `backend/README.md` and the 02:35 CONTEXT entry say "50/50 seeds, 0 false flags". Re-measured over seeds 0-49
   (and 1-50, and 20261212+1-49): 49/50, 0 false flags; seed 17 misses (amplitude delta -0.198 vs MDC95 0.222,
   while its 14-day trend is -0.276). The Devpost draft uses 49/50. The 02:05 CONTEXT entry's "ON 0.7 h" and
   "22/22 claims" are now 0.5 h and 25/25.

9. **/validation page shows only `slowmo.note` for slow-mo results.** `slowmo_compare.py` writes a plain-language
   `note` with n, MAE, max error, bias and Bland-Altman limits, so it appears without a UI change. Optional: render
   `mae`, `bias`, `loa_low`/`loa_high`, `n` as Stat tiles in `frontend/src/components/ServerValidation.tsx`.
