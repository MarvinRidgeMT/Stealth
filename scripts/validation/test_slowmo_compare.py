"""Self-test for slowmo_compare.py on fixture-derived takes (no camera needed).

Builds a temp folder from fixtures/*.json tap recordings at >= 20 fps (the app's supported capture rate),
writes a manual-count CSV from each recording's label.taps (the exact ground truth), runs the compare
through its CLI and checks the output. Prints SLOWMO_SCRIPT_OK on success.

Run from the repo root:  python scripts/validation/test_slowmo_compare.py
"""
from __future__ import annotations

import csv
import json
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FIXTURES = ROOT / "fixtures"


def _fixture_takes() -> list[tuple[str, dict]]:
    takes = []
    for f in sorted(FIXTURES.glob("*.json")):
        if f.name == "benchmark.json":
            continue
        rec = json.loads(f.read_text()).get("recording")
        if not rec or rec.get("task") != "tap" or not isinstance((rec.get("label") or {}).get("taps"), list):
            continue
        if rec.get("fps", 0) < 20:  # 15 fps is below the app's capture requirement
            continue
        takes.append((f.stem, rec))
    return takes


def main() -> int:
    takes = _fixture_takes()
    assert len(takes) >= 4, f"expected >= 4 usable tap fixtures, found {len(takes)}"
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        rec_dir = tmp / "recordings"
        rec_dir.mkdir()
        manual = {}
        for name, rec in takes:
            # Export format = the raw Recording JSON written by /test "Export recording JSON".
            # Strip the label so the script cannot read the answer from the file.
            exported = {k: v for k, v in rec.items() if k != "label"}
            (rec_dir / f"motorprint-tap-{name}.json").write_text(json.dumps(exported))
            manual[f"motorprint-tap-{name}.json"] = len(rec["label"]["taps"])
        # One extra JSON in the folder without a CSV row must be ignored (reported as unmatched).
        (rec_dir / "unlabeled.json").write_text(json.dumps({k: v for k, v in takes[0][1].items() if k != "label"}))
        csv_path = tmp / "manual.csv"
        with csv_path.open("w", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["file", "manual_taps", "notes"])
            for fname, n in manual.items():
                w.writerow([fname, n, "from fixture label"])
        out = tmp / "slowmo.json"
        cmd = [sys.executable, str(HERE / "slowmo_compare.py"), "--recordings", str(rec_dir),
               "--manual", str(csv_path), "--out", str(out)]
        proc = subprocess.run(cmd, capture_output=True, text=True)
        assert proc.returncode == 0, proc.stderr or proc.stdout
        res = json.loads(out.read_text())

        # Shape expected by backend/app/validation.py slowmo() and the /validation page.
        for key in ("n", "mae", "bias", "max_abs_err", "loa_low", "loa_high", "takes", "method", "label"):
            assert key in res, f"missing key {key}"
        assert res["n"] == len(manual), (res["n"], len(manual))
        assert res["note"].startswith(f"{len(manual)} takes"), res["note"]
        assert len(res["takes"]) == len(manual)
        assert res["mae"] <= 1, res["mae"]
        assert res["unmatched_recordings"] == ["unlabeled.json"], res["unmatched_recordings"]
        for t in res["takes"]:
            assert t["error"] == t["app_taps"] - t["manual_taps"]
        assert res["loa_low"] <= res["bias"] <= res["loa_high"]

        # Stdout mode (no --out) prints the same JSON.
        proc2 = subprocess.run(cmd[:-2], capture_output=True, text=True)
        assert proc2.returncode == 0 and json.loads(proc2.stdout)["n"] == res["n"]

        # A missing recording named in the CSV is an error, not a silent skip.
        with csv_path.open("a", newline="") as fh:
            csv.writer(fh).writerow(["does-not-exist.json", 10, ""])
        proc3 = subprocess.run(cmd, capture_output=True, text=True)
        assert proc3.returncode != 0 and "does-not-exist.json" in (proc3.stderr + proc3.stdout)

    print(f"n={res['n']} mae={res['mae']} bias={res['bias']} max_abs_err={res['max_abs_err']} "
          f"loa=[{res['loa_low']}, {res['loa_high']}]")
    print("SLOWMO_SCRIPT_OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
