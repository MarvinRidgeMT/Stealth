from app import config


def _month(ledger, key):
    return next(m for m in ledger["months"] if m["month"] == key)


def test_health(client):
    r = client.get("/api/health").json()
    assert r["ok"] and r["rule_version"] == "nc-2027-v1" and r["today"] == "2027-04-20"


def test_seed_and_ledger(client):
    uid = client.post("/api/demo/seed").json()["user_id"]
    led = client.get(f"/api/users/{uid}/ledger").json()
    assert led["user"]["name"] == "Maria Lopez"
    assert led["renewal"]["window"] == ["2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06"]
    assert _month(led, "2027-01")["status"] == "met"
    assert _month(led, "2027-02")["status"] == "partial"
    assert _month(led, "2027-03")["status"] == "met"
    assert _month(led, "2027-04")["status"] == "partial"
    assert led["renewal"]["months_met"] == 2 and not led["renewal"]["compliant"]


def test_upload_sample_then_confirm_turns_month_green(client, samples):
    uid = client.post("/api/demo/seed").json()["user_id"]
    # DoorDash alone leaves April short: 34 + 31.5 = 65.5 h, $412.18.
    dd = client.post(f"/api/users/{uid}/proofs", files={"file": ("d.png", samples["doordash"], "image/png")}).json()
    assert not dd["needs_confirmation"]
    led = client.post(f"/api/evidence/{dd['evidence']['id']}/confirm", json={}).json()
    april = _month(led, "2027-04")
    assert april["status"] == "partial" and april["hours_needed"] == 14.5
    r = client.post(f"/api/users/{uid}/proofs", files={"file": ("v.png", samples["volunteer"], "image/png")}).json()
    ev = r["evidence"]
    assert ev and not ev["confirmed"] and r["needs_confirmation"]
    assert "hours" in ev["low_confidence_fields"]
    # Unconfirmed proof must not change the month.
    led = client.get(f"/api/users/{uid}/ledger").json()
    assert _month(led, "2027-04")["status"] == "partial"
    led = client.post(f"/api/evidence/{ev['id']}/confirm", json={"hours": 16}).json()
    assert _month(led, "2027-04")["status"] == "met"
    assert led["renewal"]["months_met"] == 3 and led["renewal"]["compliant"]


def test_unreadable_upload_returns_message(client, samples):
    uid = client.post("/api/users", json={"name": "T"}).json()["user"]["id"]
    r = client.post(f"/api/users/{uid}/proofs", files={"file": ("b.png", samples["blurry"], "image/png")})
    assert r.status_code == 200
    body = r.json()
    assert body["evidence"] is None and body["message"]


def test_rejects_wrong_file_type(client):
    uid = client.post("/api/users", json={"name": "T"}).json()["user"]["id"]
    r = client.post(f"/api/users/{uid}/proofs", files={"file": ("x.txt", b"hello", "text/plain")})
    assert r.status_code == 400


def test_yes_with_nothing_pending(client):
    uid = client.post("/api/users", json={"name": "T"}).json()["user"]["id"]
    r = client.post(f"/api/sim/{uid}/message", data={"body": "Y"}).json()
    assert r["replies"] and "nothing" in r["replies"][0].lower()


def test_sms_flow_photo_then_yes(client, samples):
    uid = client.post("/api/demo/seed").json()["user_id"]
    r = client.post(
        f"/api/sim/{uid}/message", data={"body": ""}, files={"file": ("d.png", samples["doordash"], "image/png")}
    ).json()
    assert "31.5" in r["replies"][0] and "Y" in r["replies"][0]
    r = client.post(f"/api/sim/{uid}/message", data={"body": "y"}).json()
    assert "April" in r["replies"][0]
    msgs = client.get(f"/api/users/{uid}/messages").json()
    assert [m["direction"] for m in msgs][-4:] == ["in", "out", "in", "out"]


def test_sms_edit_hours_before_confirm(client, samples):
    uid = client.post("/api/demo/seed").json()["user_id"]
    client.post(f"/api/sim/{uid}/message", data={"body": ""},
                files={"file": ("v.png", samples["volunteer"], "image/png")})
    r = client.post(f"/api/sim/{uid}/message", data={"body": "H 20"}).json()
    assert "20" in r["replies"][0]
    client.post(f"/api/sim/{uid}/message", data={"body": "Y"})
    led = client.get(f"/api/users/{uid}/ledger").json()
    vol = next(e for e in led["evidence"] if e["kind"] == "volunteer")
    assert vol["hours"] == 20 and vol["confirmed"]


def test_exemptions(client):
    uid = client.post("/api/users", json={"name": "T"}).json()["user"]["id"]
    r = client.post(f"/api/users/{uid}/exemptions",
                    json={"birth_date": "1985-04-02", "cares_for_child_under_14": True}).json()
    assert r["subject_to_rule"] is False and r["exemptions"][0]["code"] == "child_u14"


def test_packet_is_pdf(client):
    uid = client.post("/api/demo/seed").json()["user_id"]
    r = client.get(f"/api/users/{uid}/packet.pdf")
    assert r.status_code == 200 and r.content[:4] == b"%PDF"


def test_delete_user_removes_files(client, samples):
    uid = client.post("/api/demo/seed").json()["user_id"]
    client.post(f"/api/users/{uid}/proofs", files={"file": ("d.png", samples["doordash"], "image/png")})
    before = set(config.UPLOAD_DIR.iterdir())
    assert before
    assert client.delete(f"/api/users/{uid}").json()["deleted"]
    assert client.get(f"/api/users/{uid}/ledger").status_code == 404
    after = set(config.UPLOAD_DIR.iterdir())
    assert len(after) < len(before)


def test_twilio_webhook_returns_twiml(client):
    r = client.post("/sms/twilio", data={"From": "+15555550123", "Body": "HELP", "NumMedia": "0"})
    assert r.status_code == 200 and r.text.startswith("<?xml") and "<Message>" in r.text
