from .conftest import tap_analysis

DISCLAIMER = "MotorPrint measures movement. It does not diagnose or give medication advice. Share results with your clinician."


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json() == {"ok": True}


def test_create_and_get_patient(client):
    r = client.post("/api/patients", json={"display_name": "A", "condition": "HD", "language": "es"})
    assert r.status_code == 201
    p = r.json()
    assert p["display_name"] == "A" and p["condition"] == "HD" and p["language"] == "es"
    assert p["synthetic"] is False and "created_at" in p and isinstance(p["id"], str) and len(p["id"]) == 32
    assert client.get(f"/api/patients/{p['id']}").json()["id"] == p["id"]
    assert client.get("/api/patients").status_code == 404  # list hidden without ADMIN_KEY (review R5)


def test_patient_defaults_and_bad_condition(client):
    p = client.post("/api/patients", json={"display_name": "B"}).json()
    assert p["language"] == "en" and p["condition"] is None
    assert client.post("/api/patients", json={"display_name": "C", "condition": "ALS"}).status_code == 422
    assert client.post("/api/patients", json={}).status_code == 422
    assert client.post("/api/patients", json={"display_name": ""}).status_code == 422


def test_sessions_roundtrip_newest_first(client, patient):
    pid = patient["id"]
    for day in ("03", "01", "05"):
        r = client.post(f"/api/patients/{pid}/sessions",
                        json={"kind": "quick", "recorded_at": f"2026-12-{day}T10:00:00Z", "analyses": [tap_analysis()]})
        assert r.status_code == 201, r.text
        s = r.json()
        assert s["patient_id"] == pid and s["kind"] == "quick" and "id" in s
    lst = client.get(f"/api/patients/{pid}/sessions").json()
    assert [s["recorded_at"][:10] for s in lst] == ["2026-12-05", "2026-12-03", "2026-12-01"]
    assert lst[0]["analyses"][0]["features"]["tapCount"] == 30
    assert lst[0]["analyses"][0]["series"]["v"][0] == 0.5


def test_session_with_voice_and_tremor(client, patient):
    tremor = dict(tap_analysis(), task="tremor_rest", features={"peakHz": 5.0, "bandPower": 0.1, "restBandShare": 0.6})
    voice = {"quality": {"fps": 16000, "coverage": 1, "handScalePx": 0, "ok": True, "reasons": []},
             "features": {"syllables": 30, "rateHz": 6.0, "intervalCV": 0.1, "rateChange": -0.02}}
    r = client.post(f"/api/patients/{patient['id']}/sessions",
                    json={"kind": "full", "recorded_at": "2026-12-01T10:00:00Z", "analyses": [tremor], "voice": voice})
    assert r.status_code == 201, r.text
    assert r.json()["voice"]["features"]["syllables"] == 30
    assert r.json()["analyses"][0]["features"]["peakHz"] == 5.0


def _post(client, pid, analysis, kind="full"):
    return client.post(f"/api/patients/{pid}/sessions",
                       json={"kind": kind, "recorded_at": "2026-12-01T10:00:00Z", "analyses": [analysis]})


def test_session_validation(client, patient):
    pid = patient["id"]
    assert _post(client, pid, {"task": "tap"}).status_code == 422
    assert _post(client, pid, tap_analysis(), kind="long").status_code == 422
    bad_task = dict(tap_analysis(), task="dance")
    assert _post(client, pid, bad_task).status_code == 422
    missing = tap_analysis(); del missing["features"]["tapCount"]
    assert _post(client, pid, missing).status_code == 422
    tap_with_tremor = dict(tap_analysis(), features={"peakHz": 5.0, "bandPower": 0.1, "restBandShare": 0.6})
    assert _post(client, pid, tap_with_tremor).status_code == 422
    mismatch = tap_analysis(); mismatch["series"] = {"t": [0, 1, 2], "v": [0, 1]}
    assert _post(client, pid, mismatch).status_code == 422
    bad_q = tap_analysis(); del bad_q["quality"]["ok"]
    assert _post(client, pid, bad_q).status_code == 422


def test_series_and_events_cap(client, patient):
    pid = patient["id"]
    assert _post(client, pid, tap_analysis(n_series=600)).status_code == 201
    assert _post(client, pid, tap_analysis(n_series=601)).status_code == 422
    many = tap_analysis(); many["events"] = [{"t": i, "amplitude": 1.0} for i in range(601)]
    assert _post(client, pid, many).status_code == 422


def test_doses(client, patient):
    pid = patient["id"]
    for ts in ("2026-12-05T08:00:00Z", "2026-12-05T12:00:00Z"):
        r = client.post(f"/api/patients/{pid}/doses", json={"taken_at": ts, "label": "levodopa"})
        assert r.status_code == 201 and r.json()["label"] == "levodopa"
    doses = client.get(f"/api/patients/{pid}/doses").json()
    assert len(doses) == 2
    assert client.post(f"/api/patients/{pid}/doses", json={"label": "x"}).status_code == 422


def test_unknown_patient_404(client):
    for method, path, body in [
        ("get", "/api/patients/999999", None), ("get", "/api/patients/999999/sessions", None),
        ("post", "/api/patients/999999/sessions", {"kind": "quick", "recorded_at": "2026-12-01T10:00:00Z", "analyses": [tap_analysis()]}),
        ("get", "/api/patients/999999/doses", None),
        ("post", "/api/patients/999999/doses", {"taken_at": "2026-12-01T10:00:00Z"}),
        ("get", "/api/patients/999999/summary", None), ("delete", "/api/patients/999999", None),
    ]:
        r = getattr(client, method)(path, json=body) if body else getattr(client, method)(path)
        assert r.status_code == 404, (method, path, r.status_code)


def test_delete_cascades(client, patient):
    pid = patient["id"]
    _post(client, pid, tap_analysis())
    client.post(f"/api/patients/{pid}/doses", json={"taken_at": "2026-12-05T08:00:00Z"})
    r = client.delete(f"/api/patients/{pid}")
    assert r.status_code == 200 and r.json() == {"deleted": True}
    assert client.get(f"/api/patients/{pid}").status_code == 404
    from app.db import SessionLocal
    from app.models import Dose, Session as S
    with SessionLocal() as db:
        assert db.query(S).filter_by(patient_id=pid).count() == 0
        assert db.query(Dose).filter_by(patient_id=pid).count() == 0


def test_cors_allows_localhost_3000(client):
    r = client.options("/api/health", headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET"})
    assert r.headers.get("access-control-allow-origin") == "http://localhost:3000"
