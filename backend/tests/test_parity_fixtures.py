"""Python tap mirror vs motor-core expected output on shared fixtures (fixtures/*.json at repo root)."""
import glob
import json
import os

import pytest

from app.features.tap import analyze

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
FILES = [f for f in sorted(glob.glob(os.path.join(ROOT, "fixtures", "*.json")))
         if json.load(open(f)).get("recording", {}).get("task") == "tap" and "expected" in json.load(open(f))]


@pytest.mark.skipif(not FILES, reason="no shared tap fixtures yet")
@pytest.mark.parametrize("path", FILES, ids=os.path.basename)
def test_fixture_parity(path):
    data = json.load(open(path))
    got, exp = analyze(data["recording"]), data["expected"]
    assert got["features"]["tapCount"] == exp["features"]["tapCount"]
    for k, v in exp["features"].items():
        assert got["features"][k] == pytest.approx(v, rel=1e-6, abs=1e-6), k
    if "quality" in exp:
        assert got["quality"]["ok"] == exp["quality"]["ok"]
