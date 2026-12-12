# MotorPrint (repo: MarvinRidgeMT/Stealth) - SourceHacks V1

Camera + voice motor exam in the browser for Parkinson's and Huntington's: measures finger tapping, hand movements, tremor and speech rate, tracks them against medication timing, flags only real change, and produces a verified clinician report. Software only. Video never leaves the device.

Deadline: hard close Sat Dec 12, 2026, 5:00 PM EST (4 PM CT). Internal submit target 4:30 PM EST. Go/no-go: live tap count in browser by 3:00 AM, else switch to the backup (KidSafe Red Team).

## Read first, every session
1. `docs/CONTEXT.md` - living status log (newest entry on top).
2. `docs/superpowers/plans/2026-12-12-motorprint.md` - plan, contracts, tiers, schedule.
3. Strategy and full design: Claude Doc "SourceHacks V1 winning strategy" (https://claude.ai/artifact/9D2ajx5CrdXGYjoDWbG3RY), section "MotorPrint 2.0".

Note: `backend/` currently holds the paused StayCovered code. Move it to `archive/staycovered-backend/` before starting the MotorPrint backend; do not build on it.

## Working rules
- Update `docs/CONTEXT.md` after every user message you act on: newest-first entry with time (EST), what changed, what's next, blockers.
- Use skills and plugins: `superpowers:writing-plans`, `superpowers:dispatching-parallel-agents` / `superpowers:subagent-driven-development`, `superpowers:test-driven-development`, `frontend-design` + `ui-consistency:*` (UI), `superpowers:systematic-debugging`, `superpowers:verification-before-completion`, `engineering:code-review`.
- Parallel work split by directory: `packages/motor-core/`, `frontend/`, `backend/`, `docs/`. Use git worktrees for anything touching shared files. Sub-agents don't commit; the lead commits small, frequent commits and pushes with `git -c push.negotiate=true push`.
- Tests before "done". Show evidence (test output, screenshots, validation numbers).

## Product rules
- Not a medical device: never diagnose, never output an MDS-UPDRS score, never give medication advice. Every result and report shows: "MotorPrint measures movement. It does not diagnose or give medication advice. Share results with your clinician."
- Only features, downsampled signals and dose times leave the browser.
- The synthetic demo patient is labeled "Synthetic demo data" everywhere.
- Every number in an AI-written summary must pass the report verifier.
- Plain language, mobile-first, accessible (WCAG AA). Feature freeze at 12 PM Saturday.

## Commands (once scaffolded)
- Core tests: `cd packages/motor-core && npx vitest run`
- Backend: `cd backend && python -m pytest -q` / `uvicorn app.main:app --reload --port 8000`
- Frontend: `cd frontend && npm run dev` (set `NEXT_PUBLIC_API_URL`)
