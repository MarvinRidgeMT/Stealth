"""Upload exported tap recordings as test-retest sessions (kind "retest").

The app UI saves normal checks; use this to turn a folder of /test "Export recording JSON" files into retest
sessions for one patient. Each file is analyzed with the app's exact tap math (backend/app/features/tap.py) and
only the features/series are sent, like the app does. recorded_at comes from the timestamp in the exported file
name (motorprint-tap-<hand>-<ISO time>.json), else the file's modified time.

  python scripts/validation/upload_retest.py --api http://localhost:8000 --patient <patient-id> --recordings ~/retest/anish
  python scripts/validation/retest_summary.py --api http://localhost:8000 --patient <patient-id>
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from app.features.tap import analyze  # noqa: E402

STAMP = re.compile(r"(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z")


def recorded_at(p: Path) -> str:
    m = STAMP.search(p.name)
    if m:
        d, hh, mm, ss, ms = m.groups()
        return f"{d}T{hh}:{mm}:{ss}.{ms}Z"
    return datetime.fromtimestamp(p.stat().st_mtime, timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--api", default="http://localhost:8000")
    ap.add_argument("--patient", type=str, required=True)
    ap.add_argument("--recordings", type=Path, required=True)
    a = ap.parse_args(argv)
    files = sorted(a.recordings.glob("*.json"))
    if not files:
        raise SystemExit(f"no .json files in {a.recordings}")
    for p in files:
        rec = json.loads(p.read_text())
        rec = rec.get("recording", rec)
        if rec.get("task") != "tap":
            print(f"skip {p.name}: not a tap recording")
            continue
        analysis = {**analyze(rec), "hand": rec.get("hand")}
        body = {"kind": "retest", "recorded_at": recorded_at(p), "analyses": [analysis]}
        req = urllib.request.Request(f"{a.api.rstrip('/')}/api/patients/{a.patient}/sessions",
                                     data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as r:  # noqa: S310
            sid = json.loads(r.read())["id"]
        print(f"{p.name}: {rec.get('hand')} taps={analysis['features']['tapCount']} "
              f"quality_ok={analysis['quality']['ok']} -> session {sid}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
