"""Compare MotorPrint tap counts with manual counts from 240 fps slow-motion video.

Inputs
  --recordings DIR  folder of recording JSONs saved with /test "Export recording JSON"
  --manual CSV      columns: file,manual_taps[,notes]  (file = JSON file name in DIR)
  --out PATH        write the result JSON here (e.g. backend/validation/slowmo.json); default: print it

Each recording is re-analyzed with the backend's exact Python mirror of the app's tap math
(backend/app/features/tap.py), so the count is what the app showed for that take.

Output (read by backend/app/validation.py -> GET /api/validation -> /validation page):
  n, mae, bias (mean of app - manual), sd_diff, loa_low/loa_high (Bland-Altman 95% limits:
  bias +/- 1.96 * SD of the differences), max_abs_err, note (one plain sentence for the /validation page), within_1 (share of takes off by <= 1),
  takes: [{file, fps, quality_ok, app_taps, manual_taps, error, notes}], unmatched_recordings.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import statistics
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from app.features.tap import analyze  # noqa: E402


def read_manual(path: Path) -> list[dict]:
    rows = []
    with path.open(newline="", encoding="utf-8-sig") as fh:
        for i, row in enumerate(csv.DictReader(fh), start=2):
            row = {(k or "").strip().lower(): (v or "").strip() for k, v in row.items()}
            if not row.get("file"):
                continue
            try:
                n = int(float(row["manual_taps"]))
            except (KeyError, ValueError):
                raise SystemExit(f"{path}:{i}: manual_taps must be a number (got {row.get('manual_taps')!r})")
            rows.append({"file": row["file"], "manual_taps": n, "notes": row.get("notes", "")})
    if not rows:
        raise SystemExit(f"{path}: no rows (need a header 'file,manual_taps[,notes]')")
    return rows


def summarize(takes: list[dict]) -> dict:
    diffs = [t["error"] for t in takes]
    n = len(diffs)
    bias = sum(diffs) / n
    sd = statistics.stdev(diffs) if n > 1 else 0.0
    r = lambda x: round(x, 3)  # noqa: E731
    return {"n": n, "mae": r(sum(abs(d) for d in diffs) / n), "bias": r(bias), "sd_diff": r(sd),
            "loa_low": r(bias - 1.96 * sd), "loa_high": r(bias + 1.96 * sd),
            "max_abs_err": max(abs(d) for d in diffs), "within_1": r(sum(abs(d) <= 1 for d in diffs) / n)}


def compare(rec_dir: Path, manual_csv: Path) -> dict:
    rows = read_manual(manual_csv)
    missing = [r["file"] for r in rows if not (rec_dir / r["file"]).is_file()]
    if missing:
        raise SystemExit(f"recordings not found in {rec_dir}: {', '.join(missing)}")
    takes = []
    for r in rows:
        rec = json.loads((rec_dir / r["file"]).read_text())
        rec = rec.get("recording", rec)  # accept fixture-style {recording: ...} too
        a = analyze(rec)
        app_taps = int(a["features"]["tapCount"])
        takes.append({"file": r["file"], "fps": rec.get("fps"), "hand": rec.get("hand"),
                      "quality_ok": a["quality"]["ok"], "app_taps": app_taps,
                      "manual_taps": r["manual_taps"], "error": app_taps - r["manual_taps"], "notes": r["notes"]})
    stats = summarize(takes)
    note = (f"{stats['n']} takes: average error {stats['mae']:g} taps, largest {stats['max_abs_err']}; "
            f"app minus manual {stats['bias']:+g} taps on average (95% limits {stats['loa_low']:g} to "
            f"{stats['loa_high']:g}).")
    listed = {r["file"] for r in rows}
    unmatched = sorted(p.name for p in rec_dir.glob("*.json") if p.name not in listed)
    return {
        "label": "Real recordings: app count vs manual count from 240 fps slow-motion video",
        "method": ("App count = backend/app/features/tap.py analyze() on the exported recording (exact mirror of "
                   "the in-browser count). Reference = taps counted by a person in 240 fps slow-motion video "
                   "recorded at the same time. Bland-Altman limits = bias +/- 1.96 x SD of (app - manual)."),
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        **stats,
        "note": note,  # shown as-is on the /validation page
        "n_quality_ok": sum(t["quality_ok"] for t in takes),
        "takes": takes,
        "unmatched_recordings": unmatched,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--recordings", required=True, type=Path)
    ap.add_argument("--manual", required=True, type=Path)
    ap.add_argument("--out", type=Path)
    args = ap.parse_args(argv)
    if not args.recordings.is_dir():
        raise SystemExit(f"not a folder: {args.recordings}")
    res = compare(args.recordings, args.manual)
    text = json.dumps(res, indent=2)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(text + "\n")
        print(f"wrote {args.out}: n={res['n']} MAE={res['mae']} bias={res['bias']} "
              f"LoA=[{res['loa_low']}, {res['loa_high']}] max={res['max_abs_err']}", file=sys.stderr)
    else:
        print(text)
    if not all(math.isfinite(res[k]) for k in ("mae", "bias", "loa_low", "loa_high")):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
