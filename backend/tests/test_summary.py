from .conftest import tap_analysis


def _sess(client, pid, kind, day, rate, amp, hand="right"):
    a = tap_analysis(rate=rate, amp=amp)
    a["hand"] = hand
    r = client.post(f"/api/patients/{pid}/sessions",
                    json={"kind": kind, "recorded_at": f"2026-12-{day:02d}T10:00:00Z", "analyses": [a]})
    assert r.status_code == 201, r.text


def test_summary_baseline_latest_changes(client, patient):
    pid = patient["id"]
    _sess(client, pid, "full", 1, 3.0, 1.0)
    _sess(client, pid, "full", 2, 3.2, 1.1)
    _sess(client, pid, "full", 3, 3.4, 0.9)
    _sess(client, pid, "full", 4, 9.0, 9.0)  # 4th full session: not part of baseline
    _sess(client, pid, "quick", 10, 2.0, 0.5)
    s = client.get(f"/api/patients/{pid}/summary").json()
    base = s["baseline"]["right"]
    assert abs(base["rateHz"] - 3.2) < 1e-9 and abs(base["meanAmplitude"] - 1.0) < 1e-9
    assert s["latest"]["right"]["rateHz"] == 2.0
    ch = {c["feature"]: c for c in s["changes"] if c["hand"] == "right"}
    assert abs(ch["rateHz"]["delta"] - (2.0 - 3.2)) < 1e-9
    assert isinstance(ch["rateHz"]["exceeds_mdc"], bool)
    assert s["mdc_source"] == "placeholder"
    assert "rateHz" in s["mdc"]
    assert s["disclaimer"].startswith("MotorPrint measures movement.")
    assert len(s["index_series"]) == 5


def test_summary_empty_patient(client, patient):
    s = client.get(f"/api/patients/{patient['id']}/summary").json()
    assert s["baseline"] == {} and s["latest"] == {} and s["changes"] == []
