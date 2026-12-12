"""GET /api/validation: synthetic benchmark, slow-motion reference, test-retest reliability.

benchmark: <repo>/fixtures/benchmark.json if present (written by motor-core's synthetic sweep), else computed
           here by running app.features.tap.analyze on the tap fixtures (true count = recording.label.taps).
slowmo:    backend/validation/slowmo.json if present, else {"status": "pending"}.
test_retest: ICC(3,1)/SEM/MDC95 per feature from all stored retest sessions.
"""
from __future__ import annotations

import json
from pathlib import Path

from .features.tap import analyze
from .summary import FEATURES, reliability

BACKEND = Path(__file__).resolve().parents[1]
FIXTURES = BACKEND.parent / "fixtures"
SLOWMO = BACKEND / "validation" / "slowmo.json"


def _true_count(label) -> int | None:
    taps = (label or {}).get("taps")
    if isinstance(taps, list):
        return len(taps)
    return int(taps) if isinstance(taps, (int, float)) else None


def _stats(cases: list[dict]) -> dict:
    errs = [abs(c["measured"] - c["true"]) for c in cases]
    return {"n": len(cases), "mae": round(sum(errs) / len(errs), 4) if errs else None,
            "max_abs_err": max(errs) if errs else None}


def _norm_case(c: dict) -> dict | None:
    """motor-core writes true_taps/measured_taps; older/local cases use true/measured. Keep both spellings."""
    t = c.get("true_taps", c.get("true"))
    m = c.get("measured_taps", c.get("measured"))
    if not isinstance(t, (int, float)) or not isinstance(m, (int, float)):
        return None
    return {**c, "true": t, "measured": m, "true_taps": t, "measured_taps": m, "abs_err": abs(m - t)}


def _by_fps(cases: list[dict]) -> dict:
    groups: dict[str, list[dict]] = {}
    for c in cases:
        if c.get("fps") is not None:
            groups.setdefault(f"{c['fps']:g}", []).append(c)
    return {k: _stats(v) for k, v in sorted(groups.items(), key=lambda kv: float(kv[0]))}


def benchmark() -> dict:
    path = FIXTURES / "benchmark.json"
    if path.exists():
        try:
            data = json.loads(path.read_text())
            raw = data.get("cases") if isinstance(data, dict) else data
            cases = [_norm_case(c) for c in raw] if isinstance(raw, list) else []
            if cases and all(c is not None for c in cases):
                # Summary stats are recomputed here from the cases (independent of the file's own numbers).
                out = {**(data if isinstance(data, dict) else {}), "cases": cases, **_stats(cases),
                       "by_fps": _by_fps(cases), "source": "fixtures/benchmark.json (motor-core synthetic sweep)"}
                out["note"] = ("15 fps undercounts fast tapping by design (Nyquist: too few frames per tap); "
                               "30/60 fps are the supported capture rates.")
                return out
            bad = "no usable cases"
        except (ValueError, AttributeError, TypeError) as e:
            bad = f"unreadable ({type(e).__name__})"
    else:
        bad = None
    cases = []
    for f in sorted(FIXTURES.glob("*.json")):
        if f.name == "benchmark.json":
            continue
        try:
            fx = json.loads(f.read_text())
            rec = fx.get("recording", fx)
            true = _true_count(rec.get("label"))
            if rec.get("task") != "tap" or true is None:
                continue
            a = analyze(rec)
        except (ValueError, KeyError, TypeError):
            continue
        cases.append({"name": f.stem, "true": true, "measured": a["features"]["tapCount"],
                      "quality_ok": a["quality"]["ok"]})
    out = {"cases": cases, **_stats(cases), "by_fps": {}, "source": "backend analyze() on fixtures/*.json"}
    if bad:
        out["warning"] = f"fixtures/benchmark.json present but {bad}; computed locally instead"
    return out


def slowmo() -> dict:
    if SLOWMO.exists():
        try:
            return {"status": "done", **json.loads(SLOWMO.read_text())}
        except ValueError:
            return {"status": "error", "note": "validation/slowmo.json is not valid JSON"}
    return {"status": "pending", "note": "240 fps slow-motion reference not yet recorded; add backend/validation/slowmo.json."}


def test_retest(retest_sessions) -> dict:
    rel = reliability(retest_sessions)
    if not rel:
        return {"features": {}, "n_sessions": len(retest_sessions),
                "note": "Need retest sessions (kind='retest') for at least two patient+hand+day groups with >= 2 trials each."}
    return {"features": {f: rel[f] for f in FEATURES}, "n_sessions": len(retest_sessions),
            "method": "ICC(3,1) over patient+hand+day groups; SEM = SD*sqrt(1-ICC); MDC95 = 1.96*sqrt(2)*SEM"}
