from app.features.tap import analyze

from .synth import synth_tap_recording


def test_counts_30_taps_at_3hz():
    a = analyze(synth_tap_recording())
    assert abs(a["features"]["tapCount"] - 30) <= 1
    assert abs(a["features"]["rateHz"] - 3.0) < 0.15
    assert abs(a["features"]["itiMeanMs"] - 333) < 15
    assert a["task"] == "tap" and a["quality"]["ok"] is True


def test_output_matches_contract_shape():
    a = analyze(synth_tap_recording())
    keys = {"tapCount", "rateHz", "meanAmplitude", "amplitudeCV", "decrementSlopePct", "decrementRatio",
            "itiMeanMs", "itiCV", "hesitations", "openSpeed", "closeSpeed", "extraneousMotion"}
    assert set(a["features"]) == keys
    assert set(a["quality"]) == {"fps", "coverage", "handScalePx", "ok", "reasons"}
    assert len(a["series"]["t"]) == len(a["series"]["v"]) <= 600
    assert len(a["events"]) == a["features"]["tapCount"]


def test_amplitude_normalized_by_hand_scale():
    big = analyze(synth_tap_recording(hand_scale_px=120))["features"]["meanAmplitude"]
    small = analyze(synth_tap_recording(hand_scale_px=60))["features"]["meanAmplitude"]
    assert abs(big - small) / big < 0.05
    assert 0.5 < big < 1.2  # One-Euro (minCutoff 3 Hz) attenuates a 3 Hz swing of 1.0 to ~0.74


def test_decrement_detected():
    f = analyze(synth_tap_recording(decrement_per_tap=0.02))["features"]
    assert f["decrementSlopePct"] < -1.0
    assert f["decrementRatio"] < 0.8


def test_low_coverage_fails_quality():
    q = analyze(synth_tap_recording(coverage=0.5))["quality"]
    assert q["ok"] is False and q["reasons"]


def test_15fps_still_detects_3hz():
    f = analyze(synth_tap_recording(fps=15))["features"]
    assert abs(f["tapCount"] - 30) <= 1


def test_slow_taps_2hz():
    f = analyze(synth_tap_recording(rate_hz=2.0))["features"]
    assert abs(f["tapCount"] - 20) <= 1
