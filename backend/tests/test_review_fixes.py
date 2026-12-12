"""Regression tests for review findings R2, R3, R4, R5, R6, R7, R11, R19 (docs/reviews/2026-12-12-review.md)."""
import copy
import json

import pytest

from app.report import generate
from app.report.verifier import verify_claims

from .conftest import tap_analysis


def _session(kind="full", when="2026-12-02T10:00:00Z", analyses=None):
    return {"kind": kind, "recorded_at": when, "analyses": analyses if analyses is not None else [tap_analysis()]}


# ------------------------------------------------------------------ R5 / R2: unguessable, non-reused ids
def test_patient_id_is_random_string(client):
    a = client.post("/api/patients", json={"display_name": "A"}).json()["id"]
    b = client.post("/api/patients", json={"display_name": "B"}).json()["id"]
    assert isinstance(a, str) and len(a) >= 16 and not a.isdigit() and a != b


def test_patient_list_hidden_without_admin_key(client, monkeypatch):
    monkeypatch.delenv("ADMIN_KEY", raising=False)
    assert client.get("/api/patients").status_code == 404
    monkeypatch.setenv("ADMIN_KEY", "s3cret-key")
    assert client.get("/api/patients").status_code == 404
    assert client.get("/api/patients", headers={"X-Admin-Key": "wrong"}).status_code == 404
    r = client.get("/api/patients", headers={"X-Admin-Key": "s3cret-key"})
    assert r.status_code == 200 and isinstance(r.json(), list)


def test_ids_not_reused_after_delete(client):
    pid = client.post("/api/patients", json={"display_name": "Gone"}).json()["id"]
    sid = client.post(f"/api/patients/{pid}/sessions", json=_session()).json()["id"]
    client.delete(f"/api/patients/{pid}")
    pid2 = client.post("/api/patients", json={"display_name": "New"}).json()["id"]
    sid2 = client.post(f"/api/patients/{pid2}/sessions", json=_session()).json()["id"]
    assert pid2 != pid and sid2 > sid


def test_session_patient_id_is_string(client, patient):
    s = client.post(f"/api/patients/{patient['id']}/sessions", json=_session()).json()
    assert s["patient_id"] == patient["id"]


# ------------------------------------------------------------------ R2: synthetic patient is read-only via API
def test_synthetic_patient_rejects_new_sessions_and_doses(client):
    pid = client.post("/api/demo/seed").json()["patient_id"]
    r = client.post(f"/api/patients/{pid}/sessions", json=_session("quick"))
    assert r.status_code == 403
    r = client.post(f"/api/patients/{pid}/doses", json={"taken_at": "2026-12-01T10:00:00Z"})
    assert r.status_code == 403


# ------------------------------------------------------------------ R19: demo seed reuse
def test_demo_seed_reuses_synthetic_patient(client):
    a = client.post("/api/demo/seed").json()["patient_id"]
    b = client.post("/api/demo/seed").json()["patient_id"]
    assert a == b
    c = client.post("/api/demo/seed?fresh=1").json()["patient_id"]
    assert c != a
    # fresh=1 replaces the old synthetic patient, so the table does not grow
    assert client.get(f"/api/patients/{a}").status_code == 404
    assert client.post("/api/demo/seed").json()["patient_id"] == c


# ------------------------------------------------------------------ R6: input hardening
def test_nan_and_infinity_rejected(client, patient):
    a = json.dumps(tap_analysis()).replace('"rateHz": 3.0', '"rateHz": Infinity')
    for bad in (a, a.replace("Infinity", "NaN"), a.replace("Infinity", "-Infinity")):
        raw = '{"kind":"full","recorded_at":"2026-12-01T10:00:00Z","analyses":[' + bad + ']}'
        r = client.post(f"/api/patients/{patient['id']}/sessions", content=raw,
                        headers={"content-type": "application/json"})
        assert r.status_code == 422, r.status_code
    assert client.get(f"/api/patients/{patient['id']}/summary").status_code == 200


def test_string_and_list_caps(client, patient):
    pid = patient["id"]
    assert client.post("/api/patients", json={"display_name": "x" * 81}).status_code == 422
    assert client.post("/api/patients", json={"display_name": "x" * 80}).status_code == 201
    assert client.post(f"/api/patients/{pid}/doses",
                       json={"taken_at": "2026-12-01T10:00:00Z", "label": "x" * 81}).status_code == 422
    a = tap_analysis(); a["quality"]["reasons"] = ["x" * 201]
    assert client.post(f"/api/patients/{pid}/sessions", json=_session(analyses=[a])).status_code == 422
    a = tap_analysis(); a["quality"]["reasons"] = ["ok"] * 21
    assert client.post(f"/api/patients/{pid}/sessions", json=_session(analyses=[a])).status_code == 422
    assert client.post(f"/api/patients/{pid}/sessions",
                       json=_session(analyses=[tap_analysis()] * 13)).status_code == 422
    assert client.post(f"/api/patients/{pid}/sessions",
                       json=_session(analyses=[tap_analysis()] * 12)).status_code == 201


def test_body_size_limit_413(client, patient):
    raw = json.dumps({"kind": "full", "recorded_at": "2026-12-01T10:00:00Z",
                      "analyses": [tap_analysis()], "pad": "x" * 1_100_000})
    r = client.post(f"/api/patients/{patient['id']}/sessions", content=raw,
                    headers={"content-type": "application/json"})
    assert r.status_code == 413


def test_validation_errors_do_not_echo_input(client, patient):
    a = tap_analysis(); a["quality"]["reasons"] = ["SECRET" * 50]
    r = client.post(f"/api/patients/{patient['id']}/sessions", json=_session(analyses=[a]))
    assert r.status_code == 422 and "SECRET" not in r.text


def test_retest_not_pooled_across_patients(client):
    other = client.post("/api/patients", json={"display_name": "Retest donor"}).json()["id"]
    for day in (20, 21, 22):
        for rep in range(3):
            a = dict(tap_analysis(rate=3.0 + 0.1 * rep + 0.05 * day, amp=0.9 + 0.01 * rep + 0.02 * day), hand="right")
            j = 0.01 * rep + 0.003 * day
            a["features"].update(amplitudeCV=0.05 + j, decrementRatio=0.9 + j, itiCV=0.04 + j)
            client.post(f"/api/patients/{other}/sessions", json=_session("retest", f"2026-11-{day}T1{rep}:00:00Z", [a]))
    # the donor alone has usable retest data (sanity check that the test can fail)
    assert client.get(f"/api/patients/{other}/summary").json()["mdc_source"] == "test_retest"
    pid = client.post("/api/patients", json={"display_name": "Victim"}).json()["id"]
    client.post(f"/api/patients/{pid}/sessions", json=_session())
    s = client.get(f"/api/patients/{pid}/summary").json()
    assert s["mdc_source"] == "placeholder"


# ------------------------------------------------------------------ R4: failed-quality analyses excluded
def _bad_quality(**f):
    a = tap_analysis(tap_count=1, rate=0.1, amp=0.05)
    a["quality"] = {"fps": 12, "coverage": 0.1, "handScalePx": 120, "ok": False, "reasons": ["Hand out of view"]}
    a["hand"] = "right"
    return a


def test_failed_quality_excluded_from_summary(client):
    pid = client.post("/api/patients", json={"display_name": "Quality"}).json()["id"]
    good = dict(tap_analysis(), hand="right")
    client.post(f"/api/patients/{pid}/sessions", json=_session(when="2026-12-01T09:00:00Z", analyses=[_bad_quality()]))
    for d in (2, 3, 4, 5):
        client.post(f"/api/patients/{pid}/sessions", json=_session(when=f"2026-12-0{d}T10:00:00Z", analyses=[good]))
    client.post(f"/api/patients/{pid}/sessions", json=_session("quick", "2026-12-06T10:00:00Z", [_bad_quality()]))
    s = client.get(f"/api/patients/{pid}/summary").json()
    assert s["baseline"]["right"]["rateHz"] == pytest.approx(3.0)
    assert s["baseline"]["right"]["n_sessions"] == 3
    assert s["latest"]["right"]["rateHz"] == pytest.approx(3.0)
    assert len(s["index_series"]) == 4
    assert s["excluded_quality"] == {"sessions": 2, "analyses": 2}
    # still stored and listed
    assert len(client.get(f"/api/patients/{pid}/sessions").json()) == 6
    rep = client.get(f"/api/patients/{pid}/report").json()
    assert "0.1" not in rep["summary_patient"]


# ------------------------------------------------------------------ R3 / R7: verifier hardening
S = {"latest": {"right": {"rateHz": 2.4, "itiCV": 0.12}},
     "changes": [{"feature": "rateHz", "hand": "right", "delta": -0.4, "direction": "decrease"},
                 {"feature": "itiCV", "hand": "right", "delta": 0.05, "direction": "increase"},
                 {"feature": "rateHz", "hand": "left", "delta": 0.3, "direction": "increase"}],
     "n_sessions": 5}


def ok(text, feature="latest.right.rateHz"):
    return verify_claims(S, [{"text": text, "feature": feature}])[0]["verified"]


@pytest.mark.parametrize("text", [
    "Consider taking your levodopa earlier; tapping was 2.4 per second.",
    "Talk to your doctor about adjusting the timing of your medication; rate 2.4.",
    "Your Parkinson's is getting worse: 2.4 taps per second.",
    "This suggests Huntington's disease progression at 2.4 Hz.",
    "You should skip your evening dose; rate 2.4.",
    "Consistent with Parkinson's disease progression; rate 2.4.",
    "This suggests bradykinesia at 2.4 Hz.",
    "Equivalent to Hoehn and Yahr stage 2.4.",
    "Rate 2.4; your prognosis is good.",
    "Take your pill later to get 2.4.",
    "Move your next dose earlier; 2.4 taps per second.",
    "The disease is progressing; 2.4.",
    "Rate 2.4; could indicate a diagnosis.",
])
def test_banned_advice_and_disease_claims(text):
    assert not ok(text)


def test_signs_checked():
    assert not ok("Tapping rate changed by +0.4 Hz.", "changes.0.delta")
    assert ok("Tapping rate changed by -0.4 Hz.", "changes.0.delta")
    assert ok("Tapping rate changed by 0.4 Hz.", "changes.0.delta")
    assert not ok("Rhythm unevenness changed by -5 percentage points.", "changes.1.delta")


def test_direction_lexicon_with_polarity():
    assert not ok("Tapping rate improved by 0.4 Hz.", "changes.0.delta")
    assert not ok("Tapping rate got better by 0.4 Hz.", "changes.0.delta")
    assert ok("Tapping rate went down by 0.4 Hz.", "changes.0.delta")
    assert ok("Tapping rate worsened by 0.4 Hz.", "changes.0.delta")
    assert not ok("Tapping rate went up by 0.4 Hz.", "changes.0.delta")
    assert ok("Left-hand tapping rate improved by 0.3 Hz.", "changes.2.delta")
    assert ok("Left-hand tapping rate increased by 0.3 Hz.", "changes.2.delta")
    # itiCV: higher = worse
    assert ok("Rhythm unevenness rose and is worse.", "changes.1.delta")
    assert not ok("Rhythm unevenness improved.", "changes.1.delta")
    assert not ok("Tapping improved to 2.4 per second.")  # no change to check against


def test_number_words_parsed_and_checked():
    assert not ok("Tapping was about five taps per second.")
    assert ok("This report looks at five movement checks.", "n_sessions")
    assert not ok("This report looks at six movement checks.", "n_sessions")
    assert not ok("Tapping was twice as slow; 2.4 per second.")
    assert not ok("Tapping was two and a half taps per second.")


def test_template_report_still_fully_verified_for_seed(client):
    pid = client.post("/api/demo/seed").json()["patient_id"]
    r = client.get(f"/api/patients/{pid}/report").json()
    assert r["generated_by"] == "template"
    assert r["total_claims"] >= 6 and r["verified_count"] == r["total_claims"], \
        [c for c in r["claims"] if not c["verified"]]


# ------------------------------------------------------------------ R11: LLM only on explicit regenerate
def test_get_report_never_calls_llm(client, patient, monkeypatch):
    calls = []
    monkeypatch.setattr(generate, "anthropic_llm", lambda: (lambda p: calls.append(p) or "{}"))
    client.post(f"/api/patients/{patient['id']}/sessions", json=_session())
    assert client.get(f"/api/patients/{patient['id']}/report").json()["generated_by"] == "template"
    assert client.get(f"/api/patients/{patient['id']}/report.pdf").status_code == 200
    assert calls == []


def test_regenerate_uses_llm_caches_and_rate_limits(client, monkeypatch):
    pid = client.post("/api/patients", json={"display_name": "Regen"}).json()["id"]
    client.post(f"/api/patients/{pid}/sessions", json=_session())
    calls = []

    def fake_llm(prompt):
        calls.append(prompt)
        ctx = json.loads(prompt.split("\n\n")[0])
        claims = generate.template_claims(copy.deepcopy(ctx))
        return json.dumps({"claims": claims})

    monkeypatch.setattr(generate, "anthropic_llm", lambda: fake_llm)
    r = client.post(f"/api/patients/{pid}/report/regenerate")
    assert r.status_code == 200 and r.json()["generated_by"] == "llm" and len(calls) == 1
    # GET serves the cached LLM report without a new call
    assert client.get(f"/api/patients/{pid}/report").json()["generated_by"] == "llm" and len(calls) == 1
    r = client.post(f"/api/patients/{pid}/report/regenerate")
    assert r.status_code == 429 and "retry-after" in {k.lower() for k in r.headers} and len(calls) == 1
    assert client.post("/api/patients/nope-not-a-patient/report/regenerate").status_code == 404


def test_regenerate_without_key_returns_template(client, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    pid = client.post("/api/patients", json={"display_name": "NoKey"}).json()["id"]
    r = client.post(f"/api/patients/{pid}/report/regenerate")
    assert r.status_code == 200 and r.json()["generated_by"] == "template"


def test_synthetic_patient_cannot_be_deleted_via_api(client):
    pid = client.post("/api/demo/seed").json()["patient_id"]
    assert client.delete(f"/api/patients/{pid}").status_code == 403
    assert client.get(f"/api/patients/{pid}").status_code == 200


def test_regenerate_global_limit(client, monkeypatch):
    from app import main
    monkeypatch.setattr(main, "REGENERATE_GLOBAL_PER_MIN", 2)
    monkeypatch.setattr(main, "_global_regen", [])
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    ids = [client.post("/api/patients", json={"display_name": f"G{i}"}).json()["id"] for i in range(3)]
    codes = [client.post(f"/api/patients/{i}/report/regenerate").status_code for i in ids]
    assert codes == [200, 200, 429]


def test_pdf_does_not_print_full_patient_id(client, patient):
    from app.report import pdf
    seen = []
    orig = pdf.Paragraph
    monkey = lambda text, *a, **k: (seen.append(str(text)), orig(text, *a, **k))[1]  # noqa: E731
    pdf.Paragraph = monkey
    try:
        r = client.get(f"/api/patients/{patient['id']}/report.pdf")
    finally:
        pdf.Paragraph = orig
    assert r.status_code == 200 and seen
    assert not any(patient["id"] in t for t in seen)
    assert patient["id"] not in r.headers.get("content-disposition", "")


def test_legacy_integer_schema_database_is_set_aside(tmp_path):
    import sqlite3
    from app.db import retire_legacy_sqlite
    path = tmp_path / "old.db"
    con = sqlite3.connect(path)
    con.execute("CREATE TABLE patients (id INTEGER PRIMARY KEY, display_name VARCHAR(200))")
    con.commit(); con.close()
    moved = retire_legacy_sqlite(f"sqlite:///{path}")
    assert moved and not path.exists() and (tmp_path / moved.split("/")[-1]).exists()
    # current schema (string ids) and missing files are left alone
    con = sqlite3.connect(path)
    con.execute("CREATE TABLE patients (id VARCHAR(32) PRIMARY KEY)")
    con.commit(); con.close()
    assert retire_legacy_sqlite(f"sqlite:///{path}") is None and path.exists()
    assert retire_legacy_sqlite(f"sqlite:///{tmp_path}/none.db") is None


def test_body_size_limit_413_without_content_length(client, patient):
    def chunks():
        yield b'{"kind":"full","recorded_at":"2026-12-01T10:00:00Z","analyses":[],"pad":"'
        for _ in range(20):
            yield b"x" * 60_000
        yield b'"}'
    r = client.post(f"/api/patients/{patient['id']}/sessions", content=chunks(),
                    headers={"content-type": "application/json"})
    assert r.status_code == 413


def test_cors_exposes_retry_after(client):
    r = client.options("/api/health", headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET"})
    g = client.get("/api/health", headers={"Origin": "http://localhost:3000"})
    assert "retry-after" in g.headers.get("access-control-expose-headers", "").lower()
