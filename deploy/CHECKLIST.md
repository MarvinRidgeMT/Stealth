# Deploy checklist (Anish, around 12 PM after the feature freeze)

About 30-45 minutes. Do the steps in order. Backend first, because the frontend needs its URL at build time.

## 0. Before you start (5 min)
- [ ] `git pull` on main. Run the tests once:
      `cd packages/motor-core && npx vitest run` / `cd backend && python -m pytest -q` / `cd frontend && npm run build`
- [ ] Accounts ready: GitHub access to `MarvinRidgeMT/Stealth`, Render (or Fly), Vercel. Anthropic key optional.

## 1. Backend on Render (10 min)
- [ ] Render dashboard -> **New -> Blueprint** -> connect the repo -> it finds `render.yaml` -> **Apply**.
- [ ] When asked for env values: `FRONTEND_ORIGIN` = leave as `http://localhost:3000` for now (you fix it in step 3);
      `ANTHROPIC_API_KEY` = your key, or leave empty (reports then use the verified template).
- [ ] Plan is `starter` because SQLite lives on a persistent disk (`/var/data`). No card / $0 wanted?
      Edit render.yaml: `plan: free` and delete the `disk:` block. Data is then wiped on every restart: re-seed before the demo.
- [ ] Wait for "Live". Copy the URL, e.g. `https://motorprint-api.onrender.com`.
- [ ] Smoke test:
      - `https://<api>/api/health` -> `{"ok":true}`
      - `https://<api>/api/validation` -> JSON with `"benchmark"` (n 162)
      - `curl -X POST https://<api>/api/demo/seed` -> `{"patient_id": N}` (note N)

  Fly.io instead: commands at the top of `deploy/fly.toml` (volume + secrets + `fly deploy . --config deploy/fly.toml --dockerfile deploy/Dockerfile.backend`).

## 2. Frontend on Vercel (10 min)
- [ ] Follow `deploy/vercel.md`: Root Directory `frontend`, **"Include files outside the root directory" ON**.
- [ ] Env var `BACKEND_URL` = the API URL from step 1 (https, no trailing slash). The app forwards `/api/*` to it, so no CORS setup is needed. Deploy.
- [ ] Copy the Vercel production URL, e.g. `https://motorprint.vercel.app`.

## 3. Connect them (3 min)
- [ ] Render -> motorprint-api -> Environment -> `FRONTEND_ORIGIN` = the Vercel URL (no trailing slash) -> Save (it redeploys).
- [ ] If you changed `BACKEND_URL` after the first Vercel build: Vercel -> Redeploy.

## 4. Smoke test the live site (10 min). Use a phone AND a laptop.
Camera and microphone only work on HTTPS (or localhost). Vercel is HTTPS, so phones work.
- [ ] `https://<web>/` loads; the disclaimer is visible.
- [ ] `https://<web>/test`: allow the camera, tap 10 s, count yourself; app within +/-1. Try "Export recording JSON".
- [ ] `https://<web>/exam`: run the full exam once (camera + microphone). Save. No CORS errors in the console
      (a CORS error means `FRONTEND_ORIGIN` does not exactly match the URL in the address bar).
- [ ] `https://<web>/demo`: seed the synthetic patient; dashboard shows "Synthetic demo data", one flag (right-hand
      tap size), dose-response chart.
- [ ] `https://<web>/patients/<N>/report`: "N of N claims verified", PDF and FHIR download.
- [ ] `https://<web>/validation`: benchmark table; slow-mo and test-retest sections.
- [ ] Offline: on the phone, open `/test` once online, then airplane mode, reload, run a tap test. Save is queued and
      sends when back online.
- [ ] Open `https://<api>/api/health` once right before judging/recording (wakes a sleeping instance).

## 5. Validation numbers (after recordings; see scripts/validation/README.md)
- [ ] Slow-mo: `python scripts/validation/slowmo_compare.py --recordings <dir> --manual <csv> --out backend/validation/slowmo.json`
      then commit and redeploy the backend (the file is read by `/api/validation`).
- [ ] Test-retest: `python scripts/validation/retest_summary.py --api https://<api> --patient <id>` per teammate.
- [ ] Copy the numbers into `docs/submission/devpost.md` (rows marked TO FILL) and README "Validation".

## 6. Put the URLs in
- [ ] Devpost "Try it out" links: the Vercel URL and the GitHub repo.
- [ ] README top: live demo URL.

## If something breaks
| Symptom | Fix |
| --- | --- |
| Vercel build: `Module not found: @motorprint/core` | "Include files outside the root directory" is off, or Root Directory is not `frontend`. |
| Browser console: CORS error | `FRONTEND_ORIGIN` on the backend must equal the page origin exactly (https, no slash). |
| Browser: "Couldn't reach the MotorPrint server" | `BACKEND_URL` is wrong or the API is asleep; open `<frontend>/api/health`, fix the variable and redeploy Vercel. |
| "Regenerate with AI" fails after ~30 s on Vercel | The Vercel `/api` rewrite may cut long requests (3 AI attempts can take ~45 s). Escape hatch: set `NEXT_PUBLIC_API_URL` = the API URL on Vercel (browser calls the API directly) and `FRONTEND_ORIGIN` = the Vercel URL on Render (CORS), then redeploy both. The template report keeps working either way. |
| Camera does not start | Page is not HTTPS, or the browser permission was denied (site settings -> camera -> allow). |
| First API call takes 30-60 s | Instance was asleep (free plan / auto-stop). Hit `/api/health` first. |
| Demo patient gone | Free plan wiped the disk; `POST /api/demo/seed` again. |
| Render build fails on Python version | Change `PYTHON_VERSION` in render.yaml to a 3.13.x Render lists. |
