import json
import re

from app.report import generate
from app.schemas import DISCLAIMER

BANNED = re.compile(r"diagnos|you have (parkinson|huntington)|increase your dose|decrease your dose|take more|take less|UPDRS", re.I)


def _seed(client):
    return client.post("/api/demo/seed").json()["patient_id"]


def test_report_template_all_verified(client, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    pid = _seed(client)
    r = client.get(f"/api/patients/{pid}/report").json()
    assert r["generated_by"] == "template"
    assert r["verified_count"] == r["total_claims"]
    for aud in ("patient", "clinician"):
        assert sum(1 for c in r["claims"] if c["audience"] == aud and c["verified"]) >= 5
    txt = r["summary_patient"] + r["summary_clinician"]
    # disclaimer lives in its own field: it contains "diagnose", which is banned inside verified prose
    assert r["disclaimer"] == DISCLAIMER and r["synthetic_label"] == "Synthetic demo data"
    assert "Synthetic demo data" in txt
    assert not BANNED.search(txt)


def test_report_non_synthetic_has_no_label(client, patient):
    r = client.get(f"/api/patients/{patient['id']}/report").json()
    assert r.get("synthetic_label") is None
    assert r["disclaimer"] == DISCLAIMER and r["verified_count"] == r["total_claims"]


def test_llm_path_verifies_and_falls_back(monkeypatch):
    ctx = {"patient": {"synthetic": False}, "latest": {"right": {"rateHz": 2.4}}, "baseline": {"right": {"rateHz": 3.0}},
           "changes": [], "mdc": {}, "dose_response": {}}
    calls = []

    def bad_llm(prompt):
        calls.append(prompt)
        return json.dumps({"claims": [{"audience": "patient", "text": "You tap 9.9 times a second.", "feature": "latest.right.rateHz"}]})

    out = generate.build_report(ctx, llm=bad_llm)
    assert len(calls) == 3 and out["generated_by"] == "template"

    good = [{"audience": a, "text": f"Tapping speed was 2.4 taps per second ({a[:3]} view).", "feature": "latest.right.rateHz"}
            for a in ("patient", "clinician") for _ in range(3)]
    out = generate.build_report(ctx, llm=lambda p: "```json\n" + json.dumps({"claims": good}) + "\n```")
    assert out["generated_by"] == "llm" and out["verified_count"] == out["total_claims"] == 6


def test_only_verified_claims_rendered(monkeypatch):
    ctx = {"patient": {"synthetic": False}, "latest": {"right": {"rateHz": 2.4}}, "baseline": {}, "changes": [],
           "mdc": {}, "dose_response": {}}
    claims = [{"audience": "patient", "text": "Tapping speed was 2.4 taps per second.", "feature": "latest.right.rateHz"},
              {"audience": "patient", "text": "Tapping speed was 7.7 taps per second.", "feature": "latest.right.rateHz"}]
    out = generate.render(ctx, generate.verify_all(ctx, claims), "template")
    assert "2.4" in out["summary_patient"] and "7.7" not in out["summary_patient"]
    assert out["verified_count"] == 1 and out["total_claims"] == 2


def test_report_pdf(client):
    pid = _seed(client)
    p = client.get(f"/api/patients/{pid}/report.pdf")
    assert p.status_code == 200 and p.headers["content-type"] == "application/pdf"
    assert p.content[:4] == b"%PDF" and len(p.content) > 5000


def test_report_pdf_empty_patient(client, patient):
    p = client.get(f"/api/patients/{patient['id']}/report.pdf")
    assert p.status_code == 200 and p.content[:4] == b"%PDF"
