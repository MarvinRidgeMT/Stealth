# StayCovered Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A text-first "proof wallet" that helps NC Medicaid expansion members prove 80 hours or $580 a month and pass the 3-of-6-month renewal test under the 2027 work requirement.

**Architecture:** FastAPI backend with a deterministic, versioned rules engine (no AI in decisions), Claude vision for reading proof documents with a human confirm loop, Twilio SMS plus an identical in-app phone simulator, ReportLab renewal packet. Next.js frontend talks to the API over JSON.

**Tech Stack:** Python 3.13, FastAPI, SQLAlchemy 2 (SQLite dev / Postgres prod), anthropic SDK, cryptography (Fernet), ReportLab, pytest. Next.js 15 App Router, TypeScript, Tailwind, shadcn/ui-style components.

**Spec:** Claude Doc "SourceHacks V1: idea research and build plan" (https://claude.ai/artifact/U481DD9Nks7oTVmZJRWEgE), sections "StayCovered deep dive" and "Architecture and stack". NC rules: https://medicaid.ncdhhs.gov/beneficiaries/impact-hr-1-and-federal-changes-medicaid/nc-medicaid-work-and-community-engagement-requirements

**Deadline:** Devpost submission by **Sat Dec 12, 2026, 4:30 PM EST** (hard close 5:00 PM).

## Global Constraints

- Rule version string: `nc-2027-v1`. Thresholds: 80 hours/month, $580/month, job search counts for less than half of 80, renewal = 3 of previous 6 months, applicants = 3 consecutive months, seasonal = 6-month income average, grace period 2027-01-01 to 2027-06-30.
- AI output never reaches the rules engine unless `confirmed == True`.
- Every result screen and the PDF says: "Not a Medicaid determination. Only your county DSS decides." and lists the NC Medicaid Ombudsman: 1-877-201-3750.
- Demo uses synthetic documents and made-up people only. Demo clock: `DEMO_TODAY=2027-04-20`.
- Proof images are stored encrypted (Fernet); user can delete everything with one call.
- Reading level: plain language, 6th-8th grade, short sentences. Mobile-first (360 px wide).
- Frontend reads `NEXT_PUBLIC_API_URL` (default `http://localhost:8000`).
- Sub-agents do not commit; the lead session commits and pushes.

## Review Focus

- Evidence that spans two months (weekly gig statement Jan 29 - Feb 4) must split by days, not land in one month. (Covered: `test_week_spanning_months_is_prorated_by_days`.)
- A blurry or non-proof image must produce a friendly "couldn't read" reply, never a 500 or a fake $0 record. (Task 2: `test_unreadable_upload_returns_message`.)
- An SMS reply of "Y" with nothing pending must not crash or confirm the wrong item. (Task 2: `test_yes_with_nothing_pending`.)
- Excluded income (child support, SNAP, gifts) must never count toward $580. (Covered: `test_excluded_income_does_not_count`.)
- Deleting an account must remove the encrypted image files, not just rows. (Task 2: `test_delete_user_removes_files`.)

---

## API contract (shared by Tasks 2 and 4)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/api/health` | - | `{ok, demo_mode, today, rule_version}` |
| POST | `/api/demo/seed` | - | `{user_id}` (creates "Maria Lopez", renewal 2027-07-15, Jan+Mar met, Feb partial, Apr in progress) |
| POST | `/api/users` | `{name, phone?, renewal_date?, county?, seasonal?}` | Ledger |
| GET | `/api/users/{id}/ledger` | - | Ledger |
| POST | `/api/users/{id}/exemptions` | ExemptionAnswers fields (booleans + `birth_date`) | `{subject_to_rule, exemptions:[{code,label,proof,short_term}], message}` |
| POST | `/api/users/{id}/proofs` | multipart `file` | `{evidence: Evidence or null, extraction, needs_confirmation, message}` |
| POST | `/api/evidence/{id}/confirm` | `{hours?, income?, period_start?, period_end?, kind?, source?}` | Ledger |
| POST | `/api/users/{id}/manual` | `{kind, source, period_start, period_end, hours, income}` | Ledger |
| DELETE | `/api/evidence/{id}` | - | Ledger |
| GET | `/api/evidence/{id}/image` | - | image bytes |
| GET | `/api/users/{id}/packet.pdf` | - | PDF |
| GET | `/api/users/{id}/messages` | - | `[{direction:"in"or"out", body, created_at, evidence_id}]` |
| POST | `/api/sim/{id}/message` | multipart `body`, `file?` | `{replies:[string], ledger}` |
| DELETE | `/api/users/{id}` | - | `{deleted:true}` |
| POST | `/sms/twilio` | Twilio form webhook | TwiML |

**Ledger shape:** `{user:{id,name,phone_last4,renewal_date,seasonal,county,exemption_result}, today, current_month, renewal:{renewal_date, window:[YYYY-MM x6], months_met, months_required, compliant, in_grace_period, months_still_needed, reasons[], rule_version}, months:[{month, status:"met"|"partial"|"none", qualifying_hours, counted_income, hours_by_kind:{}, hours_needed, income_needed, passed_by, reasons[], evidence_ids[]}], evidence:[{id, doc_type, kind, source, period_start, period_end, hours, income, income_kind, halftime_school, confidence, low_confidence_fields[], notes, has_image, confirmed, confirmed_at}], rules:{version, source_url, hours, income}, demo_mode}`

**SMS commands:** photo = new proof; `Y` confirm latest pending; `N` discard it; `H 30` set hours; `$ 412` set income; `STATUS`; `PACKET` (link); `HELP`; `DELETE` (asks to confirm with `DELETE YES`).

---

### Task 1: Rules engine - DONE

**Files:** `backend/app/rules/{engine,exemptions,nc_2027_v1}.py`, `backend/tests/test_rules.py` (20 passing).

### Task 2: Backend API, SMS, packet (lead session)

**Files:** Create `backend/app/{main,sms,packet,demo}.py`, `backend/tests/test_api.py`, `backend/requirements.txt`. Existing: `config.py`, `db.py`, `vault.py`, `extract.py`, `services.py`.

**Interfaces:** Produces the API contract above. Consumes `services.ledger(user) -> dict`, `services.add_proof(s, user, data, mime) -> (EvidenceRow|None, Extraction)`, `services.confirm(s, row, **overrides)`.

- [ ] Write `tests/test_api.py` with FastAPI TestClient: `test_seed_and_ledger`, `test_upload_sample_then_confirm_turns_month_green`, `test_unreadable_upload_returns_message`, `test_yes_with_nothing_pending`, `test_sms_flow_photo_then_yes`, `test_delete_user_removes_files`, `test_packet_is_pdf` (starts with `%PDF`).
- [ ] Implement `sms.handle(s, user, body: str, media: list[tuple[bytes,str]]) -> list[str]`.
- [ ] Implement `packet.build(user) -> bytes` (cover: name, renewal, 3-of-6 verdict, month table, rule version + source, disclaimer; then one page per confirmed proof with image).
- [ ] Implement `demo.seed(s) -> User`.
- [ ] Implement `main.py` routes + CORS + Twilio signature check when `TWILIO_AUTH_TOKEN` set.
- [ ] `pytest -q` passes; commit "backend API, SMS, packet".

### Task 3: Synthetic sample documents (agent: samples)

**Files:** Create `samples/generate.py`, `samples/*.png` (8 docs), `samples/manifest.json` (`{sha256: {doc_type, kind, source, period_start, period_end, hours, gross_income, income_kind, halftime_school, confidence:{period,hours,gross_income,source}, notes}}`).

- [ ] Generate with Pillow: DoorDash weekly (Apr 6-12 2027, 31.5 h, $412.18), Uber weekly (Apr 13-19, 18 h, $226.40), Harris Teeter pay stub (Mar 28-Apr 10, 24 h, $348.00), volunteer sign-in sheet Loaves & Fishes Charlotte (Apr 2027, 16 h, handwritten look, hours confidence 0.7), CPCC enrollment (Spring 2027, 9 credit hours, halftime true), Instacart (Apr 1-5, 12 h, $151.90), a blurry unreadable photo (not in manifest), a child-support letter (income_kind child_support, $300).
- [ ] All names fictional; every image has a small "SAMPLE - SYNTHETIC" watermark.
- [ ] `python samples/generate.py` regenerates images and manifest deterministically.

### Task 4: Frontend (agent: frontend)

**Files:** Create `frontend/` Next.js app: `app/page.tsx` (landing), `app/check/page.tsx` (exemption check), `app/app/[userId]/page.tsx` (dashboard), `components/{MonthGrid,RenewalCard,EvidenceList,UploadProof,ConfirmSheet,PhoneSimulator,Disclaimer}.tsx`, `lib/api.ts`.

- [ ] `lib/api.ts`: typed client for every route in the contract.
- [ ] Landing: hook ("On January 1, 2027, 740,000 North Carolinians have to start proving they work."), 3 steps, buttons "Check if the rule applies to me" and "Try the demo" (calls `/api/demo/seed`, routes to dashboard).
- [ ] Exemption check: one question per screen, big tap targets, result screen with proof-to-keep list.
- [ ] Dashboard: RenewalCard (X of 3 months, renewal date, grace badge), MonthGrid (6 tiles green/yellow/gray, hours+income bars vs 80/$580, "need N more hrs or $M"), EvidenceList, UploadProof + ConfirmSheet (highlights low-confidence fields), "Build renewal packet" button, PhoneSimulator side panel (chat bubbles, attach sample image, uses `/api/sim`).
- [ ] Disclaimer + Ombudsman number on dashboard and check result.
- [ ] `npm run build` passes; no console errors on the demo flow.

### Task 5: Deploy (lead, needs user accounts)

- [ ] Render: backend web service (`uvicorn app.main:app`), env `DEMO_TODAY`, `ANTHROPIC_API_KEY`, `STAYCOVERED_KEY`, `FRONTEND_ORIGINS`.
- [ ] Vercel: frontend, env `NEXT_PUBLIC_API_URL`.
- [ ] Live URL works on a phone.

### Task 6: Submission (agent: docs, after Task 4)

- [ ] README: problem, demo GIF, architecture, run locally, rules source, privacy, disclosure of pre-event planning and synthetic data.
- [ ] `docs/devpost.md`: all Devpost sections; `docs/demo-script.md`: the 3-minute script.

### Task 7: Verification (fresh reviewer agent)

- [ ] Run tests, run both servers, walk the demo flow, open the PDF, check facts in README against sources.

## Schedule (EST)

| When | Work | Owner |
| --- | --- | --- |
| Fri 11 PM - Sat 1 AM | Task 2 backend; Tasks 3 + 4 in parallel | lead + 2 agents |
| Sat 1 - 4 AM | Integrate frontend with live API; SMS + packet polish | lead + frontend agent |
| Sat 4 - 9 AM | Deploy (Task 5); scheduled check at 4:17 AM and 7:17 AM | lead |
| Sat 9 AM - 12 PM | UI polish, accessibility pass, feature freeze at 12 PM | frontend agent + lead |
| Sat 12 - 3 PM | Task 6 docs, record video | docs agent + team |
| Sat 3 - 4:30 PM | Task 7 verification, submit by 4:30 PM | reviewer agent + team |
