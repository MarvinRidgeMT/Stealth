# Context log (newest first)

## 2026-12-11 23:00 EST - build kicked off
- **State:** rules engine done (`backend/app/rules`, 20 tests passing). Backend modules written: config, db, vault (encrypted images), extract (Claude vision + demo answer key), services. Not yet: main.py routes, sms.py, packet.py, demo seed.
- **Running in parallel:** frontend agent (`frontend/`), samples agent (`samples/`).
- **Scheduled checks:** Sat Dec 12 at 1:17, 4:17, 7:17 AM and 1:17 PM EST: run tests, review progress against the plan, one expansion-research topic, append findings here on branch `scheduled-checks`.
- **Next (lead):** Task 2 backend API + tests, then integrate with frontend.
- **Blockers:** deploy needs the team's Render/Vercel/Anthropic/Twilio accounts and keys.

## Decisions so far
- Product: StayCovered (repo name `stealth`). Pick over KinCheck and SlopGate; see the Claude Doc.
- Demo clock 2027-04-20; persona Maria Lopez, renewal 2027-07-15 (first enforced renewals after NC's grace period ends June 30, 2027).
- SQLite locally, Postgres-ready via `DATABASE_URL`.
