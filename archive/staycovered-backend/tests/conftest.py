import io
import json
import os
import tempfile

import pytest

_TMP = tempfile.mkdtemp(prefix="staycovered-test-")
os.environ["STAYCOVERED_DATA_DIR"] = _TMP
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP}/test.db"
os.environ["DEMO_TODAY"] = "2027-04-20"
os.environ["ANTHROPIC_API_KEY"] = ""
os.environ.pop("TWILIO_AUTH_TOKEN", None)


def _png(text: str) -> bytes:
    from PIL import Image, ImageDraw

    img = Image.new("RGB", (200, 80), "white")
    ImageDraw.Draw(img).text((10, 30), text, fill="black")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture()
def samples(tmp_path, monkeypatch):
    """A tiny answer-key manifest so demo-mode extraction is deterministic in tests."""
    import hashlib

    from app import config

    volunteer = _png("volunteer 16h")
    doordash = _png("doordash 31.5h")
    blurry = _png("???")
    manifest = {
        hashlib.sha256(doordash).hexdigest(): {
            "doc_type": "gig_earnings", "kind": "work", "source": "DoorDash",
            "period_start": "2027-04-06", "period_end": "2027-04-12", "hours": 31.5,
            "gross_income": 412.18, "income_kind": "earned", "halftime_school": False,
            "confidence": {"period": 0.97, "hours": 0.96, "gross_income": 0.98, "source": 0.99}, "notes": "",
        },
        hashlib.sha256(volunteer).hexdigest(): {
            "doc_type": "volunteer_log", "kind": "volunteer", "source": "Loaves & Fishes Charlotte",
            "period_start": "2027-04-01", "period_end": "2027-04-30", "hours": 16,
            "gross_income": None, "income_kind": "earned", "halftime_school": False,
            "confidence": {"period": 0.9, "hours": 0.7, "source": 0.95}, "notes": "Handwritten totals",
        },
    }
    (tmp_path / "manifest.json").write_text(json.dumps(manifest))
    monkeypatch.setattr(config, "SAMPLES_DIR", tmp_path)
    return {"doordash": doordash, "volunteer": volunteer, "blurry": blurry}


@pytest.fixture()
def client():
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as c:
        yield c
