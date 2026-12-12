"""Test-retest reliability (ICC(3,1), SEM, MDC95) for one patient's retest sessions.

Pulls the patient's sessions from a running MotorPrint API, keeps kind == "retest", and runs the backend's
own reliability() (backend/app/summary.py), so the numbers match what the change detector uses.
Trials are grouped by hand + day; ICC needs >= 2 groups with >= 2 trials each
(protocol: 5 takes per hand -> left and right of the same day are 2 groups).

  python scripts/validation/retest_summary.py --api http://localhost:8000 --patient <patient-id>
  python scripts/validation/retest_summary.py --api https://<backend>.onrender.com --patient <patient-id> --json
  python scripts/validation/retest_summary.py --sessions-file sessions.json   # saved GET .../sessions output
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from app.summary import FEATURES, reliability  # noqa: E402

UNITS = {"rateHz": "Hz", "meanAmplitude": "hand scales", "amplitudeCV": "", "decrementRatio": "", "itiCV": ""}


def fetch_sessions(api: str, patient: str) -> list[dict]:
    url = f"{api.rstrip('/')}/api/patients/{patient}/sessions"
    with urllib.request.urlopen(url, timeout=30) as r:  # noqa: S310 (user-supplied API base)
        return json.loads(r.read())


def _dt(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def summarize(sessions: list[dict]) -> dict:
    retest = [SimpleNamespace(id=s["id"], patient_id=s["patient_id"], kind=s["kind"],
                              recorded_at=_dt(s["recorded_at"]), analyses=s["analyses"])
              for s in sessions if s.get("kind") == "retest"]
    rel = reliability(retest)
    return {"n_retest_sessions": len(retest), "features": rel,
            "method": "ICC(3,1) over hand+day groups; SEM = SD*sqrt(1-ICC); MDC95 = 1.96*sqrt(2)*SEM",
            **({} if rel else {"note": "Not enough data: need >= 2 hand+day groups with >= 2 retest trials each."})}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--api", default="http://localhost:8000")
    ap.add_argument("--patient", type=str)
    ap.add_argument("--sessions-file", type=Path)
    ap.add_argument("--json", action="store_true", help="print JSON instead of a table")
    a = ap.parse_args(argv)
    if a.sessions_file:
        sessions = json.loads(a.sessions_file.read_text())
    elif a.patient is not None:
        sessions = fetch_sessions(a.api, a.patient)
    else:
        ap.error("give --patient (with --api) or --sessions-file")
    res = summarize(sessions)
    if a.json:
        print(json.dumps(res, indent=2))
        return 0 if res["features"] else 2
    print(f"retest sessions: {res['n_retest_sessions']}")
    if not res["features"]:
        print(res["note"])
        return 2
    first = next(iter(res["features"].values()))
    print(f"groups (hand+day): {first['n_groups']}, trials per group used: {first['k']}")
    print(f"{'feature':<16}{'ICC':>7}{'SD':>9}{'SEM':>9}{'MDC95':>9}  unit")
    for f in FEATURES:
        r = res["features"][f]
        print(f"{f:<16}{r['icc']:>7.2f}{r['sd']:>9.3f}{r['sem']:>9.3f}{r['mdc']:>9.3f}  {UNITS[f]}")
    print(res["method"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
