"""Re-review fixes N2 (verifier fails closed), N3 (curated validation cohort), N5 (client_id idempotency)."""
import json
import sqlite3

import pytest
from sqlalchemy import create_engine, inspect

from app.db import add_missing_columns
from app.main import NO_VALIDATION_NOTE
from app.report.verifier import verify_claims

from .conftest import tap_analysis

S = {"latest": {"right": {"rateHz": 3.5}},
     "changes": [{"feature": "rateHz", "hand": "right", "delta": -0.4, "direction": "decrease"},
                 {"feature": "rateHz", "hand": "left", "delta": 0.02, "direction": "increase"}],
     "flag": True}


def ok(text, feature="latest.right.rateHz"):
    return verify_claims(S, [{"text": text, "feature": feature}])[0]["verified"]


# ------------------------------------------------------------------ N2: interpretive / medical framing
@pytest.mark.parametrize("text", [
    "Your pills seem to work best when taken before breakfast; rate 3.5.",
    "Your levodopa may be wearing off at 3.5 hours.",
    "Movement looks like PD now at 3.5 Hz.",
    "Your tapping rate of 3.5 Hz is abnormal.",
    "Your tapping rate of 3.5 Hz is in the normal range.",
    "Your right hand is weak at 3.5 Hz; tell your neurologist.",
    "A rate of 3.5 is typical of early Parkinson's.",
    "A rate of 3.5 is healthy.",
    "A rate of 3.5 is concerning.",
    "This rate of 3.5 is worrying.",
    "This 3.5 Hz rate is consistent with HD.",
    "This 3.5 Hz rate indicates a condition.",
    "Your 3.5 Hz rate is a sign of disease progression.",
    "At 3.5 Hz your treatment is working.",
    "Therapy keeps you at 3.5 Hz.",
    "Take your medicine with food; 3.5 taps per second.",
    "Your carbidopa keeps you at 3.5 Hz.",
    "A 3.5 Hz rate at bedtime means the dose should move.",
    "Your morning dose gives 3.5 Hz.",
    "Your dose wears off after 3.5 hours.",
])
def test_interpretive_and_medication_framing_rejected(text):
    assert not ok(text)


# ------------------------------------------------------------------ N2: negation and unknown comparatives
@pytest.mark.parametrize("text", [
    "Tapping rate was not worse, changing by 0.4 Hz.",
    "Tapping rate did not go down by 0.4 Hz.",
    "Tapping rate wasn't lower by 0.4 Hz.",
    "Tapping rate never declined; change 0.4 Hz.",
    "Tapping rate neither improved nor worsened by 0.4 Hz.",
    "Taps were 0.4 Hz quicker.",
    "Taps were 0.4 Hz stronger.",
    "Taps were 0.4 Hz weaker.",
    "Taps were 0.4 Hz steadier.",
    "Taps were 0.4 Hz shakier.",
    "Taps were 0.4 Hz bigger.",
    "Taps were 0.4 Hz smaller.",
    "Tapping is stable at a change of 0.4 Hz.",
    "Tapping is unchanged; change of 0.4 Hz.",
    "Tapping is about the same as before; change of 0.4 Hz.",
    "Your best change was 0.4 Hz.",
    "Tapping was 0.4 Hz more even.",
    "Tapping was 0.4 Hz smoother than baseline.",
])
def test_negated_and_unknown_direction_words_rejected(text):
    assert not ok(text, "changes.0.delta")


def test_known_direction_words_still_checked():
    assert ok("Tapping rate went down by 0.4 Hz.", "changes.0.delta")
    assert ok("Tapping rate declined by 0.4 Hz.", "changes.0.delta")
    assert ok("Tapping rate worsened by 0.4 Hz.", "changes.0.delta")
    assert not ok("Tapping rate improved by 0.4 Hz.", "changes.0.delta")
    # steady words only when the change rounds to zero
    assert ok("Left-hand tapping is about the same as when you started.", "changes.1.delta")
    assert not ok("Right-hand tapping is about the same as when you started.", "changes.0.delta")
    assert not ok("Tapping is stable at 3.5 per second.")  # no change to check against


def test_size_comparison_only_for_yes_no_values():
    assert ok("This change is larger than the usual day-to-day ups and downs.", "flag")
    assert not ok("This change is not larger than the usual day-to-day ups and downs.", "flag")
    assert not ok("Your rate of 3.5 is larger.")


def test_and_a_half_parsed():
    assert ok("Your right hand tapped three and a half times per second.")
    assert not ok("Your right hand tapped two and a half times per second.")
    assert not ok("Your right hand tapped half as fast; 3.5 per second.")
    assert not ok("Your right hand tapped twice; 3.5 per second.")


def test_template_report_fully_verified_across_seeds(client, monkeypatch):
    import app.main as M
    from app.seed import build_demo
    for sd in (20261212, 1, 2, 3, 7, 9, 11):
        monkeypatch.setattr(M, "build_demo", lambda now=None, s=sd: build_demo(now=now, seed=s))
        pid = client.post("/api/demo/seed?fresh=1").json()["patient_id"]
        r = client.get(f"/api/patients/{pid}/report").json()
        bad = [(c["text"], c["reason"]) for c in r["claims"] if not c["verified"]]
        assert r["total_claims"] >= 10 and not bad, (sd, bad)
    monkeypatch.undo()
    client.post("/api/demo/seed?fresh=1")  # leave the default-seed demo patient for other tests


# ------------------------------------------------------------------ N3: curated validation cohort
def test_public_validation_ignores_non_cohort_retest(client):
    before = client.get("/api/validation").json()["test_retest"]
    pid = client.post("/api/patients", json={"display_name": "Gamer"}).json()["id"]
    for d in range(1, 4):
        for k in range(3):
            body = {"kind": "retest", "recorded_at": f"2026-12-0{d}T1{k}:00:00Z", "analyses": [tap_analysis(rate=2 + k)]}
            assert client.post(f"/api/patients/{pid}/sessions", json=body).status_code == 201
    after = client.get("/api/validation").json()["test_retest"]
    assert json.dumps(before, sort_keys=True) == json.dumps(after, sort_keys=True)
    if after["n_sessions"] == 0:
        assert after["note"] == NO_VALIDATION_NOTE


def test_cohort_set_only_with_admin_key(client, monkeypatch):
    pid = client.post("/api/patients", json={"display_name": "Cohort"}).json()["id"]
    url = f"/api/admin/patients/{pid}/validation-cohort"
    monkeypatch.delenv("ADMIN_KEY", raising=False)
    assert client.put(url, json={"validation_cohort": True}).status_code == 404
    monkeypatch.setenv("ADMIN_KEY", "secret-k")
    assert client.put(url, json={"validation_cohort": True}, headers={"X-Admin-Key": "wrong"}).status_code == 404
    # the public API cannot set it
    assert client.post("/api/patients", json={"display_name": "X", "validation_cohort": True}).status_code == 422
    r = client.put(url, json={"validation_cohort": True}, headers={"X-Admin-Key": "secret-k"})
    assert r.status_code == 200 and r.json()["validation_cohort"] is True
    for d in range(1, 4):
        for k in range(2):
            client.post(f"/api/patients/{pid}/sessions",
                        json={"kind": "retest", "recorded_at": f"2026-12-0{d}T1{k}:00:00Z", "analyses": [tap_analysis()]})
    assert client.get("/api/validation").json()["test_retest"]["n_sessions"] >= 6
    client.put(url, json={"validation_cohort": False}, headers={"X-Admin-Key": "secret-k"})
    client.delete(f"/api/patients/{pid}")


def test_cohort_cli(client):
    from app import cohort
    pid = client.post("/api/patients", json={"display_name": "Cli"}).json()["id"]
    assert cohort.main(["add", pid]) == 0
    assert cohort.main(["remove", pid]) == 0
    assert cohort.main(["add", "no-such-id"]) == 1
    client.delete(f"/api/patients/{pid}")


# ------------------------------------------------------------------ N5: client_id idempotency
def test_client_id_makes_session_post_idempotent(client, patient):
    pid = patient["id"]
    body = {"kind": "quick", "recorded_at": "2026-12-12T10:00:00Z", "analyses": [tap_analysis()],
            "client_id": "3f2b8c1e-1111-4222-8333-444455556666"}
    r1 = client.post(f"/api/patients/{pid}/sessions", json=body)
    r2 = client.post(f"/api/patients/{pid}/sessions", json=body)
    assert (r1.status_code, r2.status_code) == (201, 200)
    assert r1.json()["id"] == r2.json()["id"] and r2.json()["client_id"] == body["client_id"]
    assert len(client.get(f"/api/patients/{pid}/sessions").json()) == 1
    # no client_id: every POST is a new session (old clients keep working)
    nb = {k: v for k, v in body.items() if k != "client_id"}
    assert client.post(f"/api/patients/{pid}/sessions", json=nb).status_code == 201
    assert client.post(f"/api/patients/{pid}/sessions", json=nb).status_code == 201
    assert len(client.get(f"/api/patients/{pid}/sessions").json()) == 3
    # same client_id on another patient is a different session
    other = client.post("/api/patients", json={"display_name": "Other"}).json()["id"]
    r3 = client.post(f"/api/patients/{other}/sessions", json=body)
    assert r3.status_code == 201 and r3.json()["id"] != r1.json()["id"]


@pytest.mark.parametrize("cid", ["", "x" * 65, "a b", "<script>"])
def test_client_id_validated(client, patient, cid):
    body = {"kind": "quick", "recorded_at": "2026-12-12T10:00:00Z", "analyses": [tap_analysis()], "client_id": cid}
    assert client.post(f"/api/patients/{patient['id']}/sessions", json=body).status_code == 422


def test_old_database_gets_new_columns(tmp_path):
    db = tmp_path / "old.db"
    con = sqlite3.connect(db)
    con.executescript("""
        CREATE TABLE patients (id VARCHAR(32) PRIMARY KEY, display_name VARCHAR(200), condition VARCHAR(10),
            language VARCHAR(20), synthetic BOOLEAN, created_at DATETIME);
        CREATE TABLE sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, patient_id VARCHAR(32), kind VARCHAR(10),
            recorded_at DATETIME, analyses JSON, voice JSON, created_at DATETIME);
        INSERT INTO patients VALUES ('abc', 'Old', NULL, 'en', 0, '2026-12-01');
    """)
    con.commit(); con.close()
    eng = create_engine(f"sqlite:///{db}")
    assert set(add_missing_columns(eng)) == {"patients.validation_cohort", "sessions.client_id"}
    assert add_missing_columns(eng) == []  # idempotent
    insp = inspect(eng)
    assert "validation_cohort" in {c["name"] for c in insp.get_columns("patients")}
    assert any(i["name"] == "uq_sessions_patient_client" and i["unique"] for i in insp.get_indexes("sessions"))
    with eng.connect() as c:
        assert c.exec_driver_sql("SELECT validation_cohort FROM patients").scalar() in (0, False)


def test_llm_reply_in_code_fence_or_prose_is_parsed():
    from app.report.generate import _parse
    body = '{"claims":[{"audience":"patient","text":"x","feature":"latest.right.rateHz"}]}'
    for raw in (body, "```json\n" + body + "\n```", "Here are the claims:\n" + body + "\nDone."):
        assert _parse(raw)[0]["feature"] == "latest.right.rateHz"


def test_llm_uses_forced_tool_call(monkeypatch):
    import types, sys
    from app.report import generate
    seen = {}

    class FakeMessages:
        def create(self, **kw):
            seen.update(kw)
            block = types.SimpleNamespace(type="tool_use", input={"claims": [{"audience": "patient", "text": "t", "feature": "f"}]})
            return types.SimpleNamespace(content=[block])

    fake = types.SimpleNamespace(Anthropic=lambda **kw: types.SimpleNamespace(messages=FakeMessages()))
    monkeypatch.setitem(sys.modules, "anthropic", fake)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    out = generate.anthropic_llm()("{}")
    assert seen["tool_choice"] == {"type": "tool", "name": "submit_claims"}
    assert generate._parse(out)[0]["audience"] == "patient"
