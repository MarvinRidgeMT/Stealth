"""Change detector: personal baseline, MDC95, sustained-change flags and a composite motor index.

Baseline   = mean (and SD) of tap features from the first 3 *full* sessions, per hand.
Reliability (MDC):
    SEM = SD * sqrt(1 - ICC(3,1)),  MDC95 = 1.96 * sqrt(2) * SEM.
    ICC(3,1) comes from test-retest sessions (kind="retest"), grouped by patient + hand + calendar day
    (each group = one "subject", repeated trials = "raters"; k = smallest group size >= 2).
    Source order: this patient's own retest data (>= 2 groups) -> mdc_source "test_retest";
    else all retest data in the database (>= 2 groups) -> "test_retest_pooled";
    else conservative literature-style placeholder SEMs -> "placeholder".
Personal z-score: z_f = (x_f - baseline_mean_f) / scale_f, scale_f = max(baseline SD_f, SEM_f)
    (3 baseline sessions give an unstable SD, so it is floored at measurement error).
Motor index (higher = better movement; 0 = personal baseline), per session:
    mean over hands of mean(z_rateHz, z_meanAmplitude, z_decrementRatio, -z_itiCV).
    Index MDC95 propagates feature SEMs assuming independent errors:
    SEM_index = sqrt(sum_f (SEM_f / scale_f)^2) / 4, averaged over hands.
Change flag (exceeds_mdc) requires BOTH
    1. |latest - baseline| > MDC95, and
    2. the change is sustained: the robust trend level also differs from baseline by > MDC95 in the same
       direction. Trend level = Theil-Sen fit over the last 14 days evaluated at the latest check (>= 5 checks),
       else the median of the last 5 checks (3-4 checks); with < 3 post-baseline checks nothing is sustained.
    So a single OFF-state check never flags on its own.
Retest sessions feed reliability only; they are excluded from baseline, latest, trend and index_series.
"""
from __future__ import annotations

import math
from collections import defaultdict

import numpy as np

from .schemas import DISCLAIMER, to_utc_naive
from .stats import icc_3_1, mdc95, theil_sen_level

FEATURES = ["rateHz", "meanAmplitude", "amplitudeCV", "decrementRatio", "itiCV"]
# +1: higher is better movement; -1: lower is better.
POLARITY = {"rateHz": 1, "meanAmplitude": 1, "amplitudeCV": -1, "decrementRatio": 1, "itiCV": -1}
INDEX_FEATURES = ["rateHz", "meanAmplitude", "decrementRatio", "itiCV"]
INDEX_FORMULA = ("index = mean over hands of mean(z_rateHz, z_meanAmplitude, z_decrementRatio, -z_itiCV); "
                 "z = (x - baseline mean) / max(baseline SD, SEM); higher = better movement, 0 = personal baseline")
# Placeholder SEMs (units of each feature), chosen conservatively from typical
# smartphone finger-tapping test-retest variability; replaced by measured SEM when retest data exists.
PLACEHOLDER_SEM = {"rateHz": 0.25, "meanAmplitude": 0.08, "amplitudeCV": 0.04, "decrementRatio": 0.06, "itiCV": 0.03}
BASELINE_SESSIONS = 3
TREND_WINDOW_DAYS = 14
MIN_TREND_CHECKS = 5
MIN_SUSTAINED_CHECKS = 3


def _tap_by_hand(session) -> dict[str, dict]:
    out: dict[str, list[dict]] = {}
    for a in session.analyses or []:
        if a.get("task") == "tap":
            out.setdefault(a.get("hand") or "unspecified", []).append(a["features"])
    return {h: {f: sum(x[f] for x in fs) / len(fs) for f in FEATURES} for h, fs in out.items()}


def _iso(dt) -> str:
    return to_utc_naive(dt).isoformat(timespec="milliseconds") + "Z"


def _days(dt) -> float:
    return to_utc_naive(dt).timestamp() / 86400.0


def reliability(retest_sessions) -> dict:
    """ICC(3,1)/SD/SEM/MDC95 per feature from retest sessions (patient + hand + day groups)."""
    groups: dict[tuple, list[dict]] = defaultdict(list)
    for s in sorted(retest_sessions, key=lambda s: s.recorded_at):
        for hand, f in _tap_by_hand(s).items():
            groups[(s.patient_id, hand, to_utc_naive(s.recorded_at).date())].append(f)
    usable = [g for g in groups.values() if len(g) >= 2]
    if len(usable) < 2:
        return {}
    k = min(len(g) for g in usable)
    out = {}
    for f in FEATURES:
        x = np.array([[trial[f] for trial in g[:k]] for g in usable], dtype=float)
        icc = icc_3_1(x)
        sd = float(x.std(ddof=1))
        if not math.isfinite(icc) or sd == 0:
            continue
        sem = sd * math.sqrt(max(0.0, 1.0 - min(1.0, icc)))
        out[f] = {"icc": icc, "sd": sd, "sem": sem, "mdc": mdc95(sem), "n_groups": len(usable), "k": k}
    return out if len(out) == len(FEATURES) else {}


def _choose_reliability(patient_retest, pooled_retest):
    own = reliability(patient_retest)
    if own:
        return own, "test_retest"
    pooled = reliability(pooled_retest)
    if pooled:
        return pooled, "test_retest_pooled"
    return {}, "placeholder"


def build_summary(sessions, retest_pool=None) -> dict:
    """sessions: ORM Session objects for one patient (any order).
    retest_pool: retest sessions from all patients (optional), used when this patient has too few."""
    ordered = sorted(sessions, key=lambda s: s.recorded_at)
    retest = [s for s in ordered if s.kind == "retest"]
    regular = [s for s in ordered if s.kind != "retest"]

    rel, mdc_source = _choose_reliability(retest, retest_pool or [])
    sem = {f: (rel[f]["sem"] if rel else PLACEHOLDER_SEM[f]) for f in FEATURES}
    mdc = {f: mdc95(sem[f]) for f in FEATURES}

    full = [s for s in regular if s.kind == "full"][:BASELINE_SESSIONS]
    baseline_ids = {s.id for s in full}
    acc: dict[str, list[dict]] = {}
    for s in full:
        for hand, f in _tap_by_hand(s).items():
            acc.setdefault(hand, []).append(f)
    baseline = {h: {f: float(np.mean([x[f] for x in fs])) for f in FEATURES} | {"n_sessions": len(fs)}
                for h, fs in acc.items()}
    baseline_sd = {h: {f: (float(np.std([x[f] for x in fs], ddof=1)) if len(fs) > 1 else 0.0) for f in FEATURES}
                   for h, fs in acc.items()}
    scale = {h: {f: max(baseline_sd[h][f], sem[f]) or 1.0 for f in FEATURES} for h in baseline}

    def z(hand, f, x):
        return (x - baseline[hand][f]) / scale[hand][f]

    latest: dict[str, dict] = {}
    index_series = []
    history: dict[str, list[tuple[float, dict]]] = defaultdict(list)  # post-baseline checks per hand
    for s in regular:
        per_hand = _tap_by_hand(s)
        hand_idx = []
        for hand, f in per_hand.items():
            latest[hand] = dict(f, session_id=s.id, recorded_at=_iso(s.recorded_at))
            if s.id not in baseline_ids:
                history[hand].append((_days(s.recorded_at), f))
            if hand in baseline:
                hand_idx.append(float(np.mean([POLARITY[k] * z(hand, k, f[k]) for k in INDEX_FEATURES])))
        if per_hand:
            index_series.append({"session_id": s.id, "recorded_at": _iso(s.recorded_at), "kind": s.kind,
                                 "index": round(float(np.mean(hand_idx)), 3) if hand_idx else None})

    index_mdc = None
    if baseline:  # averaged over hands, since each hand has its own scale
        sem_index = float(np.mean([math.sqrt(sum((sem[f] / scale[h][f]) ** 2 for f in INDEX_FEATURES))
                                   / len(INDEX_FEATURES) for h in baseline]))
        index_mdc = mdc95(sem_index)

    changes = []
    for hand, b in baseline.items():
        lt = latest.get(hand)
        if not lt:
            continue
        hist = history.get(hand, [])
        t_last = hist[-1][0] if hist else None
        window = [(t, f) for t, f in hist if t_last is not None and t >= t_last - TREND_WINDOW_DAYS]
        for f in FEATURES:
            delta = lt[f] - b[f]
            if len(window) >= MIN_TREND_CHECKS:
                method = "theil_sen_14d"
                level = theil_sen_level([t for t, _ in window], [x[f] for _, x in window], at=t_last)
            elif len(hist) >= MIN_SUSTAINED_CHECKS:
                method = "median_last5"
                level = float(np.median([x[f] for _, x in hist[-5:]]))
            else:
                method, level = "insufficient_checks", None
            trend_delta = None if level is None else level - b[f]
            sustained = (trend_delta is not None and abs(trend_delta) > mdc[f]
                         and np.sign(trend_delta) == np.sign(delta))
            direction = "increase" if delta > 0 else "decrease" if delta < 0 else "none"
            changes.append({
                "feature": f, "hand": hand, "baseline": b[f], "latest": lt[f], "delta": delta,
                "z": z(hand, f, lt[f]), "mdc": mdc[f], "trend_delta": trend_delta, "trend_method": method,
                "exceeds_mdc": bool(abs(delta) > mdc[f] and sustained), "direction": direction,
                "better": None if delta == 0 else bool(np.sign(delta) == POLARITY[f]),
            })
    out = {"baseline": baseline, "baseline_sd": baseline_sd, "mdc": mdc, "mdc_source": mdc_source, "sem": sem,
           "latest": latest, "changes": changes, "index_series": index_series, "index_mdc": index_mdc,
           "index_formula": INDEX_FORMULA, "disclaimer": DISCLAIMER}
    if rel:
        out["icc"] = {f: rel[f]["icc"] for f in FEATURES}
        out["reliability"] = rel
    return out
