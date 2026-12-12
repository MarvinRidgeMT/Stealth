# StayCovered (repo: MarvinRidgeMT/stealth) - SourceHacks V1

Text-first proof wallet for the 2027 Medicaid work requirement (NC first).
Deadline: Devpost submission by Sat Dec 12, 2026, 4:30 PM EST.

## Read first, every session
1. `docs/CONTEXT.md` - living status log (newest entry on top). Read it before doing anything.
2. `docs/superpowers/plans/2026-12-11-staycovered.md` - the plan, API contract, schedule.

## Working rules
- **Update `docs/CONTEXT.md` after every user message you act on**: newest-first entry with time (EST), what changed, what's next, blockers. Keep it under ~150 lines by rolling old entries into a summary.
- **Use skills and plugins**: check the skill list before each kind of work. Typical: `superpowers:writing-plans` (plans), `superpowers:dispatching-parallel-agents` / `superpowers:subagent-driven-development` (parallel work), `superpowers:test-driven-development` (backend), `frontend-design` + `ui-consistency:*` (UI), `superpowers:systematic-debugging` (bugs), `superpowers:verification-before-completion` (before saying done), `engineering:code-review` / `superpowers:requesting-code-review` (review).
- **Parallel work**: split by directory (`backend/`, `frontend/`, `samples/`, `docs/`) so agents never edit the same files. Use git worktrees (`superpowers:using-git-worktrees`) for anything that touches shared files.
- Sub-agents don't commit. The lead session commits small, frequent commits to `main` and pushes with `git -c push.negotiate=true push`.
- AI never decides compliance. Only the tested rules engine does, and only on confirmed evidence.
- Synthetic data only. No real names, phone numbers or documents in the repo.
- Every user-facing result shows: "Not a Medicaid determination. Only your county DSS decides." + NC Medicaid Ombudsman 1-877-201-3750.

## Commands
- Backend tests: `cd backend && python -m pytest -q`
- Backend dev: `cd backend && DEMO_TODAY=2027-04-20 uvicorn app.main:app --reload --port 8000`
- Frontend dev: `cd frontend && npm run dev` (needs `NEXT_PUBLIC_API_URL`)
- Samples: `python samples/generate.py`
