import os
import sys
import tempfile

import pytest

# Temp database for the whole test session; must be set before app import.
_TMP = tempfile.mkdtemp(prefix="motorprint-test-")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP}/test.db"
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture()
def patient(client):
    r = client.post("/api/patients", json={"display_name": "Test Person", "condition": "PD"})
    assert r.status_code == 201, r.text
    return r.json()


def tap_analysis(tap_count=30, rate=3.0, amp=1.0, n_series=200):
    return {
        "task": "tap",
        "quality": {"fps": 30, "coverage": 1.0, "handScalePx": 120, "ok": True, "reasons": []},
        "features": {
            "tapCount": tap_count, "rateHz": rate, "meanAmplitude": amp, "amplitudeCV": 0.05,
            "decrementSlopePct": -0.2, "decrementRatio": 0.98, "itiMeanMs": 333, "itiCV": 0.04,
            "hesitations": 0, "openSpeed": 6.0, "closeSpeed": 6.2, "extraneousMotion": 0.01,
        },
        "events": [{"t": 100 + 333 * i, "amplitude": amp} for i in range(tap_count)],
        "series": {"t": [i * 50 for i in range(n_series)], "v": [0.5] * n_series},
    }
