"""Dose-phase matching: change flags compare checks taken at a similar time after a dose."""
from .conftest import tap_analysis


def _post(client, pid, kind, when, rate, amp, hand="right"):
    a = tap_analysis(rate=rate, amp=amp)
    a["hand"] = hand
    r = client.post(f"/api/patients/{pid}/sessions", json={"kind": kind, "recorded_at": when, "analyses": [a]})
    assert r.status_code == 201, r.text


def _dose(client, pid, when):
    assert client.post(f"/api/patients/{pid}/doses", json={"taken_at": when}).status_code == 201


def _rate(s):
    return next(c for c in s["changes"] if c["hand"] == "right" and c["feature"] == "rateHz")


def _cycle_patient(client, pid, with_doses):
    """ON (1.5 h post-dose) baseline + ON checks unchanged; many late OFF checks (4.5 h) are slow.
    Without dose matching the OFF checks look like a sustained decline."""
    for d in range(1, 4):
        if with_doses:
            _dose(client, pid, f"2026-11-{d:02d}T08:00:00Z")
        _post(client, pid, "full", f"2026-11-{d:02d}T09:30:00Z", 3.0 + 0.05 * (d - 2), 1.0)
    for d in range(4, 14):
        if with_doses:
            _dose(client, pid, f"2026-11-{d:02d}T08:00:00Z")
        _post(client, pid, "quick", f"2026-11-{d:02d}T09:45:00Z", 3.0 + 0.03 * ((d % 3) - 1), 1.0)  # ON
        for hhmm in ("12:30", "13:00"):  # OFF, 4.5-5 h after the dose; most checks are OFF
            _post(client, pid, "quick", f"2026-11-{d:02d}T{hhmm}:00Z", 1.8, 1.0)


def test_off_checks_flag_without_doses_positive_control(client, patient):
    pid = patient["id"]
    _cycle_patient(client, pid, with_doses=False)
    s = client.get(f"/api/patients/{pid}/summary").json()
    assert s["dose_matching"]["method"] == "none"
    assert _rate(s)["exceeds_mdc"] is True  # unmatched: dose timing looks like change


def test_dose_matching_removes_timing_only_flag(client, patient):
    pid = patient["id"]
    _cycle_patient(client, pid, with_doses=True)
    s = client.get(f"/api/patients/{pid}/summary").json()
    dm = s["dose_matching"]
    assert dm["method"] == "on_window"
    lo, hi = dm["window_h"]
    assert lo < 1.5 < hi < 4.5
    assert dm["n_baseline"] == 3 and dm["n_latest"] == 10
    assert dm["note"]
    ch = _rate(s)
    assert ch["exceeds_mdc"] is False
    assert abs(ch["latest"] - 3.0) < 0.1  # matched latest is the ON check, not the later OFF one
    assert lo <= ch["latest_hours_since_dose"] <= hi
    assert s["latest"]["right"]["rateHz"] == 1.8  # top-level latest is still the most recent check


def test_dose_matching_still_flags_real_on_state_decline(client, patient):
    pid = patient["id"]
    for d in range(1, 4):
        _dose(client, pid, f"2026-11-{d:02d}T08:00:00Z")
        _post(client, pid, "full", f"2026-11-{d:02d}T09:30:00Z", 3.0, 1.0)
    for i, d in enumerate(range(4, 14)):
        _dose(client, pid, f"2026-11-{d:02d}T08:00:00Z")
        _post(client, pid, "quick", f"2026-11-{d:02d}T10:00:00Z", 3.0 - 0.15 * i, 1.0)
    ch = _rate(client.get(f"/api/patients/{pid}/summary").json())
    assert ch["exceeds_mdc"] is True and ch["direction"] == "decrease"


def test_report_describes_dose_matching_and_verifies(client, patient):
    pid = patient["id"]
    _cycle_patient(client, pid, with_doses=True)
    r = client.get(f"/api/patients/{pid}/report").json()
    assert r["verified_count"] == r["total_claims"]
    assert "matching post-dose windows" in r["summary_patient"]
    assert any(c["feature"].startswith("dose_matching") and c["audience"] == "clinician" for c in r["claims"])


def test_patient_summary_mentions_flagged_amplitude_change(client):
    pid = client.post("/api/demo/seed").json()["patient_id"]
    r = client.get(f"/api/patients/{pid}/report").json()
    assert r["verified_count"] == r["total_claims"]
    amp = [c for c in r["claims"] if c["audience"] == "patient" and "tap size" in c["text"]]
    assert amp and "lower" in amp[0]["text"] and amp[0]["verified"]


def test_index_series_marks_dose_window(client):
    pid = client.post("/api/demo/seed").json()["patient_id"]
    s = client.get(f"/api/patients/{pid}/summary").json()
    pts = s["index_series"]
    assert all("in_window" in p and "hours_since_dose" in p for p in pts)
    outside = [p for p in pts if not p["in_window"]]
    assert len(outside) == s["dose_matching"]["n_excluded"]
    lo, hi = s["dose_matching"]["window_h"]
    assert all(p["hours_since_dose"] is None or not (lo <= p["hours_since_dose"] <= hi) for p in outside if p["kind"] == "quick")
