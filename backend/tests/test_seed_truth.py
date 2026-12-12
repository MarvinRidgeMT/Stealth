"""The detector must recover the seeded ground truth across seeds (see app/seed.py header)."""
from types import SimpleNamespace

from app.seed import build_demo
from app.summary import build_summary

SEEDS = [20261212, 1, 2, 3, 4, 5, 6, 7]


def _flags(seed):
    demo = build_demo(seed=seed)
    sessions = [SimpleNamespace(id=i + 1, patient_id=1, **s) for i, s in enumerate(demo["sessions"])]
    s = build_summary(sessions, doses=demo["doses"])
    assert s["dose_matching"]["method"] == "on_window"
    return {(c["hand"], c["feature"]) for c in s["changes"] if c["exceeds_mdc"]}, s


def test_seed_recovers_true_change_across_seeds():
    results = [_flags(seed)[0] for seed in SEEDS]
    hits = sum(("right", "meanAmplitude") in f for f in results)
    false_flags = sum(len(f - {("right", "meanAmplitude")}) for f in results)
    print(f"right-amp recovered {hits}/{len(SEEDS)}; false flags {false_flags} over {len(SEEDS)} seeds x 10 features")
    assert hits >= len(SEEDS) - 1
    assert false_flags <= 1
    assert all(("right", "rateHz") not in f for f in results)


def test_seed_matched_comparison_is_powered():
    _, s = _flags(20261212)
    dm = s["dose_matching"]
    assert dm["n_baseline"] == 3 and dm["n_latest"] >= 14
    left = {c["feature"]: c for c in s["changes"] if c["hand"] == "left"}
    assert left["rateHz"]["trend_method"] == "theil_sen_14d"  # left hand is actually tested, not skipped
