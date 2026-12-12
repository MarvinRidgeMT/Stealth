"""Baseline / latest / change summary (Tier-1 stub of the change detector).

baseline = mean of the first 3 full sessions' tap features, per hand.
MDC95 = 1.96 * sqrt(2) * SEM. Until test-retest data (ICC(3,1)) arrives, SEM is a documented
placeholder per feature (PLACEHOLDER_SEM) and the response says mdc_source="placeholder".
"""
import math

from .schemas import DISCLAIMER, to_utc_naive

FEATURES = ["rateHz", "meanAmplitude", "amplitudeCV", "decrementRatio", "itiCV"]
# Placeholder SEMs (units of each feature), chosen conservatively from typical
# smartphone finger-tapping test-retest variability; replace with measured SEM.
PLACEHOLDER_SEM = {"rateHz": 0.25, "meanAmplitude": 0.08, "amplitudeCV": 0.04, "decrementRatio": 0.06, "itiCV": 0.03}
BASELINE_SESSIONS = 3


def mdc95(sem: float) -> float:
    return 1.96 * math.sqrt(2) * sem


def _tap_by_hand(session) -> dict[str, dict]:
    out: dict[str, list[dict]] = {}
    for a in session.analyses or []:
        if a.get("task") == "tap":
            out.setdefault(a.get("hand") or "unspecified", []).append(a["features"])
    return {h: {f: sum(x[f] for x in fs) / len(fs) for f in FEATURES} for h, fs in out.items()}


def _iso(dt) -> str:
    return to_utc_naive(dt).isoformat(timespec="milliseconds") + "Z"


def build_summary(sessions) -> dict:
    """sessions: ORM Session objects for one patient (any order)."""
    ordered = sorted(sessions, key=lambda s: s.recorded_at)
    full = [s for s in ordered if s.kind == "full"][:BASELINE_SESSIONS]
    acc: dict[str, list[dict]] = {}
    for s in full:
        for hand, f in _tap_by_hand(s).items():
            acc.setdefault(hand, []).append(f)
    baseline = {h: {f: sum(x[f] for x in fs) / len(fs) for f in FEATURES} | {"n_sessions": len(fs)}
                for h, fs in acc.items()}

    latest: dict[str, dict] = {}
    index_series = []
    for s in ordered:
        per_hand = _tap_by_hand(s)
        for hand, f in per_hand.items():
            latest[hand] = dict(f, session_id=s.id, recorded_at=_iso(s.recorded_at))
        # motor index: % of personal baseline, mean of rate and amplitude ratios across hands
        ratios = []
        for hand, f in per_hand.items():
            b = baseline.get(hand)
            if b and b["rateHz"] > 0 and b["meanAmplitude"] > 0:
                ratios.append((f["rateHz"] / b["rateHz"] + f["meanAmplitude"] / b["meanAmplitude"]) / 2)
        if per_hand:
            index_series.append({"session_id": s.id, "recorded_at": _iso(s.recorded_at), "kind": s.kind,
                                 "index": round(100 * sum(ratios) / len(ratios), 2) if ratios else None})

    mdc = {f: mdc95(PLACEHOLDER_SEM[f]) for f in FEATURES}
    changes = []
    for hand, b in baseline.items():
        lt = latest.get(hand)
        if not lt:
            continue
        for f in FEATURES:
            delta = lt[f] - b[f]
            changes.append({"feature": f, "hand": hand, "baseline": b[f], "latest": lt[f],
                            "delta": delta, "mdc": mdc[f], "exceeds_mdc": bool(abs(delta) > mdc[f])})
    return {"baseline": baseline, "mdc": mdc, "mdc_source": "placeholder", "sem": dict(PLACEHOLDER_SEM),
            "latest": latest, "changes": changes, "index_series": index_series, "disclaimer": DISCLAIMER}
