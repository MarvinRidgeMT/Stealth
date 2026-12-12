from datetime import datetime, timedelta


def _dt(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def test_seed_patient_is_synthetic_and_labeled(client):
    r = client.post("/api/demo/seed")
    assert r.status_code == 201
    pid = r.json()["patient_id"]
    p = client.get(f"/api/patients/{pid}").json()
    assert p["synthetic"] is True
    assert "Synthetic demo data" in p["display_name"]
    assert p["condition"] == "PD"


def test_seed_sessions_and_doses(client):
    pid = client.post("/api/demo/seed").json()["patient_id"]
    sessions = client.get(f"/api/patients/{pid}/sessions").json()
    doses = client.get(f"/api/patients/{pid}/doses").json()
    full = [s for s in sessions if s["kind"] == "full"]
    quick = [s for s in sessions if s["kind"] == "quick"]
    assert len(full) == 3 and len(quick) >= 20
    times = [_dt(s["recorded_at"]) for s in sessions]
    assert max(times) - min(times) >= timedelta(days=12)
    assert len({t.hour for t in times}) >= 6
    assert len(doses) >= 14 * 3 - 3
    for s in sessions:
        for a in s["analyses"]:
            assert len(a["series"]["t"]) == len(a["series"]["v"]) <= 600
            assert len(a["events"]) == a["features"]["tapCount"]


def test_seed_is_deterministic(client):
    a = client.post("/api/demo/seed").json()["patient_id"]
    fa = [s["analyses"][0]["features"] for s in client.get(f"/api/patients/{a}/sessions").json()]
    b = client.post("/api/demo/seed?fresh=1").json()["patient_id"]  # rebuilt from scratch
    assert b != a
    fb = [s["analyses"][0]["features"] for s in client.get(f"/api/patients/{b}/sessions").json()]
    assert fa == fb


def _hours_since_dose(t, doses):
    prev = [d for d in doses if d <= t]
    return (t - max(prev)).total_seconds() / 3600 if prev else None


def test_seed_follows_on_off_curve(client):
    pid = client.post("/api/demo/seed").json()["patient_id"]
    sessions = client.get(f"/api/patients/{pid}/sessions").json()
    doses = sorted(_dt(d["taken_at"]) for d in client.get(f"/api/patients/{pid}/doses").json())
    on, off = [], []
    for s in sessions:
        if s["kind"] != "quick":
            continue
        h = _hours_since_dose(_dt(s["recorded_at"]), doses)
        rate = s["analyses"][0]["features"]["rateHz"]
        if h is not None and 1.0 <= h <= 2.5:
            on.append(rate)
        elif h is not None and (h < 0.4 or h >= 3.75):
            off.append(rate)
    assert on and off
    assert sum(on) / len(on) > sum(off) / len(off) + 0.3


def test_seed_two_week_decline(client):
    pid = client.post("/api/demo/seed").json()["patient_id"]
    sessions = sorted(client.get(f"/api/patients/{pid}/sessions").json(), key=lambda s: s["recorded_at"])
    q = [s for s in sessions if s["kind"] == "quick"]
    first = [s["analyses"][0]["features"]["meanAmplitude"] for s in q[: len(q) // 3]]
    last = [s["analyses"][0]["features"]["meanAmplitude"] for s in q[-len(q) // 3:]]
    assert sum(last) / len(last) < sum(first) / len(first)


def test_seed_has_no_scores_or_advice(client):
    pid = client.post("/api/demo/seed").json()["patient_id"]
    blob = str(client.get(f"/api/patients/{pid}/sessions").json()).lower()
    for banned in ("updrs", "diagnos", "increase your dose", "reduce your dose"):
        assert banned not in blob
