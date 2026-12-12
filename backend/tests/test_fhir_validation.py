def test_fhir_bundle(client):
    pid = client.post("/api/demo/seed").json()["patient_id"]
    b = client.get(f"/api/patients/{pid}/fhir").json()
    assert b["resourceType"] == "Bundle" and b["type"] == "collection"
    n_sessions = len(client.get(f"/api/patients/{pid}/sessions").json())
    assert len(b["entry"]) >= n_sessions * 5
    for e in b["entry"]:
        o = e["resource"]
        assert o["resourceType"] == "Observation" and o["status"] == "final"
        assert o["subject"] == {"reference": f"Patient/{pid}"}
        assert o["category"][0]["coding"][0]["code"] == "exam"
        assert o["code"]["text"] and "effectiveDateTime" in o
        q = o["valueQuantity"]
        assert isinstance(q["value"], (int, float)) and q["system"] == "http://unitsofmeasure.org" and q["code"]
    texts = {e["resource"]["code"]["text"] for e in b["entry"]}
    assert "Finger tapping rate (Hz)" in texts
    rate = next(e["resource"] for e in b["entry"] if e["resource"]["code"]["text"] == "Finger tapping rate (Hz)")
    assert rate["valueQuantity"]["code"] == "Hz"
    assert "Synthetic demo data" in str(b)


def test_fhir_404(client):
    assert client.get("/api/patients/999999/fhir").status_code == 404


def test_validation_endpoint(client):
    v = client.get("/api/validation").json()
    assert set(v) >= {"benchmark", "slowmo", "test_retest"}
    bm = v["benchmark"]
    assert bm["n"] >= 5 and bm["mae"] >= 0 and bm["max_abs_err"] >= bm["mae"]
    assert all({"true", "measured"} <= set(c) for c in bm["cases"])
    assert v["slowmo"]["status"] in ("pending", "done")


def test_benchmark_reads_motor_core_schema(tmp_path, monkeypatch):
    import json
    from app import validation
    cases = [{"rateHz": 3, "fps": 15, "true_taps": 30, "measured_taps": 24, "abs_err": 6},
             {"rateHz": 3, "fps": 30, "true_taps": 30, "measured_taps": 30, "abs_err": 0},
             {"rateHz": 1, "fps": 30, "true_taps": 10, "measured_taps": 10, "abs_err": 0}]
    (tmp_path / "benchmark.json").write_text(json.dumps({"label": "Synthetic demo data", "cases": cases, "n": 3}))
    monkeypatch.setattr(validation, "FIXTURES", tmp_path)
    bm = validation.benchmark()
    assert bm["source"].startswith("fixtures/benchmark.json")
    assert bm["n"] == 3 and bm["mae"] == 2.0 and bm["max_abs_err"] == 6
    assert bm["by_fps"]["15"] == {"n": 1, "mae": 6.0, "max_abs_err": 6}
    assert bm["by_fps"]["30"]["mae"] == 0
    assert bm["cases"][0]["true_taps"] == 30 and bm["cases"][0]["true"] == 30


def test_other_tasks_flow_through_all_endpoints(client, patient):
    from .conftest import tap_analysis
    pid = patient["id"]
    oc = tap_analysis(); oc["task"] = "openclose"; oc["hand"] = "right"
    pr = tap_analysis(); pr["task"] = "pronation"; pr["hand"] = "left"
    tr = tap_analysis(); tr["task"] = "tremor_rest"; tr["features"] = {"peakHz": 5.0, "bandPower": 0.3, "restBandShare": 0.6}
    r = client.post(f"/api/patients/{pid}/sessions",
                    json={"kind": "full", "recorded_at": "2026-12-01T10:00:00Z", "analyses": [oc, pr, tr]})
    assert r.status_code == 201, r.text
    for path in ("summary", "dose-response", "report", "fhir"):
        assert client.get(f"/api/patients/{pid}/{path}").status_code == 200, path
    assert client.get(f"/api/patients/{pid}/report.pdf").content[:4] == b"%PDF"
    texts = {e["resource"]["code"]["text"] for e in client.get(f"/api/patients/{pid}/fhir").json()["entry"]}
    assert "Tremor peak frequency (Hz)" in texts and "Hand opening-closing rate (Hz)" in texts
    pron = [e["resource"] for e in client.get(f"/api/patients/{pid}/fhir").json()["entry"]
            if e["resource"]["code"]["coding"][0]["code"] == "meanAmplitude" and "ronation" in e["resource"]["code"]["text"]]
    assert pron and pron[0]["valueQuantity"]["code"] == "deg"
