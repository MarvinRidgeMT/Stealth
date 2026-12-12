"""Change detector: personal baseline, MDC95, sustained-change flag, retest -> ICC."""
from .conftest import tap_analysis


def _post(client, pid, kind, when, rate, amp, hand="right", iti_cv=0.04, dec=0.98):
    a = tap_analysis(rate=rate, amp=amp)
    a["hand"] = hand
    a["features"]["itiCV"] = iti_cv
    a["features"]["decrementRatio"] = dec
    r = client.post(f"/api/patients/{pid}/sessions", json={"kind": kind, "recorded_at": when, "analyses": [a]})
    assert r.status_code == 201, r.text


def _baseline(client, pid):
    for d, r in ((1, 3.0), (2, 3.1), (3, 2.9)):
        _post(client, pid, "full", f"2026-11-{d:02d}T10:00:00Z", r, 1.0)


def _rate_change(client, pid):
    s = client.get(f"/api/patients/{pid}/summary").json()
    return next(c for c in s["changes"] if c["hand"] == "right" and c["feature"] == "rateHz"), s


def test_single_off_check_does_not_flag(client, patient):
    pid = patient["id"]
    _baseline(client, pid)
    for d in range(4, 12):
        _post(client, pid, "quick", f"2026-11-{d:02d}T10:00:00Z", 3.0, 1.0)
    _post(client, pid, "quick", "2026-11-12T10:00:00Z", 1.5, 1.0)  # one OFF-state check
    ch, _ = _rate_change(client, pid)
    assert abs(ch["delta"]) > ch["mdc"]  # latest alone exceeds MDC ...
    assert ch["exceeds_mdc"] is False     # ... but it is not sustained
    assert ch["direction"] == "decrease"


def test_sustained_decline_flags(client, patient):
    pid = patient["id"]
    _baseline(client, pid)
    for i, d in enumerate(range(4, 14)):
        _post(client, pid, "quick", f"2026-11-{d:02d}T10:00:00Z", 3.0 - 0.15 * i, 1.0)
    ch, s = _rate_change(client, pid)
    assert ch["exceeds_mdc"] is True and ch["direction"] == "decrease"
    assert ch["trend_delta"] < -ch["mdc"]


def test_index_series_higher_is_better(client, patient):
    pid = patient["id"]
    _baseline(client, pid)
    _post(client, pid, "quick", "2026-11-05T10:00:00Z", 3.6, 1.2)
    _post(client, pid, "quick", "2026-11-06T10:00:00Z", 2.0, 0.6, iti_cv=0.2, dec=0.7)
    s = client.get(f"/api/patients/{pid}/summary").json()
    idx = {e["recorded_at"][:10]: e["index"] for e in s["index_series"]}
    assert idx["2026-11-05"] > 0 > idx["2026-11-06"]
    assert "index_formula" in s


def test_retest_sessions_give_icc_mdc_and_are_excluded_from_trend(client, monkeypatch):
    monkeypatch.setenv("ADMIN_KEY", "k-test")
    pid = client.post("/api/patients", json={"display_name": "Retest Person"}).json()["id"]
    try:
        _baseline(client, pid)
        base_rates = {"right": 3.0, "left": 2.5}
        k = 0
        for day in (20, 21, 22):
            for hand, br in base_rates.items():
                for rep in range(5):
                    k += 1
                    jitter = ((k * 37) % 11 - 5) / 100  # deterministic small noise
                    _post(client, pid, "retest", f"2026-11-{day}T1{rep}:00:00Z", br + 0.1 * (day - 21) + jitter,
                          0.9 + jitter, hand=hand)
        s = client.get(f"/api/patients/{pid}/summary").json()
        assert s["mdc_source"] == "test_retest"
        assert 0 < s["icc"]["rateHz"] <= 1
        assert s["mdc"]["rateHz"] > 0
        assert all(e["kind"] != "retest" for e in s["index_series"])
        # the public validation page counts only the curated cohort (review N3)
        assert client.put(f"/api/admin/patients/{pid}/validation-cohort", json={"validation_cohort": True},
                          headers={"X-Admin-Key": "k-test"}).status_code == 200
        v = client.get("/api/validation").json()["test_retest"]
        assert v["features"]["rateHz"]["n_groups"] >= 6
    finally:
        client.delete(f"/api/patients/{pid}")


def test_retest_kind_is_accepted(client, patient):
    _post(client, patient["id"], "retest", "2026-11-01T10:00:00Z", 3.0, 1.0)
