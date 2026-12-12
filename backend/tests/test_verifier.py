from app.report.verifier import verify_claims

S = {"latest": {"right": {"rateHz": 2.4, "itiMeanMs": 412.0, "itiCV": 0.123}},
     "baseline": {"right": {"rateHz": 3.0}},
     "changes": [{"feature": "rateHz", "hand": "right", "delta": -0.6, "exceeds_mdc": True, "better": False}],
     "dose_response": {"time_to_on_h": 0.75, "wearing_off_h": None}}


def v(text, feature):
    return verify_claims(S, [{"text": text, "feature": feature}])[0]


def test_correct_number_verified():
    r = v("Tapping speed was 2.4 taps per second.", "latest.right.rateHz")
    assert r["verified"] and r["value"] == 2.4


def test_wrong_number_rejected():
    assert not v("Tapping speed was 4.9 taps per second.", "latest.right.rateHz")["verified"]


def test_extra_unrelated_number_rejected():
    assert not v("Tapping speed was 2.4 taps per second over 14 days.", "latest.right.rateHz")["verified"]


def test_rounding_tolerated_but_not_beyond():
    assert v("Tapping speed was about 2 taps per second.", "latest.right.rateHz")["verified"]
    assert not v("Tapping speed was about 3 taps per second.", "latest.right.rateHz")["verified"]


def test_unit_conversions():
    assert v("Average gap between taps was 0.41 seconds.", "latest.right.itiMeanMs")["verified"]
    assert v("Rhythm varied by 12.3% from tap to tap.", "latest.right.itiCV")["verified"]
    assert v("Movement picked up about 45 minutes post-dose.", "dose_response.time_to_on_h")["verified"]
    # a bare "dose" with a timing word reads as dosing advice and is rejected (review N2, fail closed)
    assert not v("Movement picked up about 45 minutes after a dose.", "dose_response.time_to_on_h")["verified"]
    assert not v("Rhythm varied by 12.3 from tap to tap.", "latest.right.itiCV")["verified"]


def test_direction_words_must_match_sign():
    assert v("Speed is 0.6 taps per second slower than baseline.", "changes.0.delta")["verified"]
    assert not v("Speed is 0.6 taps per second faster than baseline.", "changes.0.delta")["verified"]
    assert not v("Speed was slower at 2.4 taps per second.", "latest.right.rateHz")["verified"]


def test_banned_phrases_rejected():
    for t in ("You have Parkinson's at 2.4 taps per second.", "This may help diagnose 2.4.",
              "MDS-UPDRS item 2.4", "You should increase your dose; speed 2.4.", "Take more levodopa at 2.4.",
              "Talk about changing your medication: 2.4."):
        r = v(t, "latest.right.rateHz")
        assert not r["verified"] and "banned" in r["reason"], t


def test_unknown_path_and_null_value():
    assert not v("Speed 2.4.", "latest.left.rateHz")["verified"]
    assert not v("Wearing off at 3 hours.", "dose_response.wearing_off_h")["verified"]
    assert v("Wearing off could not be measured yet.", "dose_response.wearing_off_h")["verified"]


def test_boolean_value_needs_no_number():
    assert v("This change is larger than the usual day-to-day variation.", "changes.0.exceeds_mdc")["verified"]
