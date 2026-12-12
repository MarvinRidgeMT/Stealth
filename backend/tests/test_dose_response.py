def test_dose_response_seeded_patient(client):
    pid = client.post("/api/demo/seed").json()["patient_id"]
    d = client.get(f"/api/patients/{pid}/dose-response").json()
    assert len(d["points"]) >= 25
    assert all(0 <= p["hours_since_dose"] <= 6 for p in d["points"])
    hs = [c["h"] for c in d["curve"]]
    assert hs[0] >= 0 and hs[-1] <= 6 and hs == sorted(hs)
    assert all(c["lo"] <= c["fit"] <= c["hi"] for c in d["curve"])
    assert 0.5 <= d["time_to_on_h"] <= 1.0
    assert 3.0 <= d["wearing_off_h"] <= 4.0
    assert d["time_to_on_h"] < d["peak_h"] < d["wearing_off_h"]
    assert "definition" in d and d["threshold"] > d["off_level"]


def test_dose_response_is_deterministic(client):
    pid = client.post("/api/demo/seed").json()["patient_id"]
    a = client.get(f"/api/patients/{pid}/dose-response").json()
    b = client.get(f"/api/patients/{pid}/dose-response").json()
    assert a == b


def test_dose_response_insufficient_data(client, patient):
    d = client.get(f"/api/patients/{patient['id']}/dose-response").json()
    assert d["points"] == [] and d["curve"] == []
    assert d["time_to_on_h"] is None and d["wearing_off_h"] is None
    assert "note" in d


def test_dose_response_404(client):
    assert client.get("/api/patients/999999/dose-response").status_code == 404
