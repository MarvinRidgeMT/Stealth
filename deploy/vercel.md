# Frontend on Vercel

The frontend depends on `@motorprint/core` through `"file:../packages/motor-core"` (plain TypeScript, compiled by
Next via `transpilePackages`). So the Vercel build must see the whole repo, not only `frontend/`.

## Project settings (Vercel dashboard -> Add New -> Project -> import `MarvinRidgeMT/Stealth`)

| Setting | Value |
| --- | --- |
| Framework Preset | Next.js (auto-detected) |
| Root Directory | `frontend` |
| Include files outside the root directory in the Build Step | **Enabled** (Settings -> Build and Deployment -> Root Directory). It is on by default for new projects; check it. Without it `npm install` cannot find `../packages/motor-core` and the build fails with `ENOENT`/`Module not found: @motorprint/core`. |
| Install Command | default (`npm install`). `package-lock.json` in `frontend/` is used. |
| Build Command | default (`next build`) |
| Output Directory | default (`.next`) |
| Node.js Version | 22.x (20.x also fine) |

## Environment variables

| Name | Value | Environments |
| --- | --- | --- |
| `BACKEND_URL` | backend base URL, no trailing slash, `https://` (e.g. `https://motorprint-api.onrender.com`). Next forwards `/api/*` there, so the browser only talks to the Vercel origin (no CORS). | Production and Preview |

`NEXT_PUBLIC_*` values are inlined at build time: after changing it, **redeploy** (Deployments -> ... -> Redeploy).
An `http://` API URL from an `https://` page is blocked by the browser (mixed content), so the backend must be HTTPS
(Render and Fly give HTTPS by default).

## After the first deploy

1. Copy the production URL (e.g. `https://motorprint.vercel.app`).
2. Put it in the backend's `FRONTEND_ORIGIN` (Render: Environment tab; Fly: `fly secrets set`). The backend
   allows only exact origins (see `backend/app/config.py`), so preview URLs (`*-git-*.vercel.app`) are blocked
   unless you add them too (comma-separated). Use the production URL for the demo.
3. Camera and microphone need HTTPS: Vercel URLs are HTTPS, so `/test` and `/exam` work on phones.

## Alternative if the outside-root option is unavailable

Set Root Directory to the repo root (leave it empty) and override:
- Install Command: `cd frontend && npm install`
- Build Command: `cd frontend && npm run build`
- Output Directory: `frontend/.next`

Prefer the first setup; Next.js detection works best with Root Directory `frontend`.

## CLI (optional, from repo root, after `vercel login`)

```bash
cd frontend
vercel link            # choose/create the project; then set Root Directory = frontend in the dashboard
vercel env add BACKEND_URL production
vercel --prod
```
