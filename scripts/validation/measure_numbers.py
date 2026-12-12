"""Print every number quoted in docs/submission/devpost.md, measured from the code (no server needed).

  python scripts/validation/measure_numbers.py            # from the repo root; takes ~1-2 min (50 seeds)

Uses a temporary SQLite database, so your local data is untouched. Test counts come from running the suites:
  cd packages/motor-core && npx vitest run ; cd backend && python -m pytest -q ; cd frontend && npm test
"""
from __future__ import annotations

import bisect
import os
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
TMP = tempfile.mkdtemp()
os.environ["DATABASE_URL"] = f"sqlite:///{TMP}/measure.db"
os.environ.pop("ANTHROPIC_API_KEY", None)  # template writer: deterministic
os.chdir(ROOT / "backend")
sys.path.insert(0, str(ROOT / "backend"))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.seed import build_demo  # noqa: E402
from app.summary import build_summary  # noqa: E402

SEEDS = list(range(50))
TRUE = ("right", "meanAmplitude")


def flags(seed: int, with_doses: bool = True) -> set:
    d = build_demo(seed=seed)
    ss = [SimpleNamespace(id=i + 1, patient_id=1, **s) for i, s in enumerate(d["sessions"])]
    s = build_summary(ss, doses=d["doses"] if with_doses else [])
    return {(c["hand"], c["feature"]) for c in s["changes"] if c["exceeds_mdc"]}


def main() -> None:
    with TestClient(app) as c:
        pid = c.post("/api/demo/seed").json()["patient_id"]
        sessions = c.get(f"/api/patients/{pid}/sessions").json()
        doses = c.get(f"/api/patients/{pid}/doses").json()
        s = c.get(f"/api/patients/{pid}/summary").json()
        dr = c.get(f"/api/patients/{pid}/dose-response").json()
        r = c.get(f"/api/patients/{pid}/report").json()
        v = c.get("/api/validation").json()
        fhir = c.get(f"/api/patients/{pid}/fhir").json()
    b = v["benchmark"]
    print(f"benchmark (fixtures/benchmark.json): n={b['n']} mae={b['mae']} max_abs_err={b['max_abs_err']}")
    for fps, st in b["by_fps"].items():
        print(f"  {fps} fps: n={st['n']} mae={st['mae']} max_abs_err={st['max_abs_err']}")
    print(f"seed patient: sessions={len(sessions)} doses={len(doses)}")
    dm = s["dose_matching"]
    print(f"dose matching: {dm['method']} window={dm['window_h']} h baseline={dm['n_baseline']} "
          f"matched={dm['n_latest']} excluded={dm.get('n_excluded')} mdc_source={s['mdc_source']}")
    for ch in s["changes"]:
        if ch["exceeds_mdc"]:
            print(f"  FLAG {ch['hand']} {ch['feature']}: delta={ch['delta']:.3f} mdc={ch['mdc']:.3f} {ch['direction']}")
    rate = [ch for ch in s["changes"] if ch["feature"] == "rateHz"]
    for ch in rate:
        print(f"  rateHz {ch['hand']}: delta={ch['delta']:.3f} mdc={ch['mdc']:.3f} flagged={ch['exceeds_mdc']}")
    print(f"dose-response: time_to_on_h={dr['time_to_on_h']} wearing_off_h={dr['wearing_off_h']} "
          f"peak_h={dr['peak_h']} points={len(dr['points'])}")
    print(f"report: {r['verified_count']} of {r['total_claims']} claims verified (generated_by={r['generated_by']})")
    print(f"fhir observations: {len(fhir['entry'])}")
    print(f"slowmo: {v['slowmo']['status']}; test_retest features: {len(v['test_retest']['features'])}")
    # Dose-timing story on the default seed: right-hand tap rate by time since the last dose.
    d = build_demo()
    dts = sorted(d["doses"])
    on_r, off_r = [], []
    for sess in d["sessions"]:
        i = bisect.bisect_right(dts, sess["recorded_at"]) - 1
        if i < 0:
            continue
        h = (sess["recorded_at"] - dts[i]).total_seconds() / 3600
        for a in sess["analyses"]:
            if a["task"] == "tap" and a.get("hand") == "right":
                if 1 <= h <= 3:
                    on_r.append(a["features"]["rateHz"])
                elif h >= 4 or h < 0.5:
                    off_r.append(a["features"]["rateHz"])
    print(f"seed right-hand tap rate: 1-3 h after dose {sum(on_r) / len(on_r):.2f} Hz (n={len(on_r)}); "
          f"<0.5 h or >=4 h after dose {sum(off_r) / len(off_r):.2f} Hz (n={len(off_r)})")
    matched = [flags(sd) for sd in SEEDS]
    unmatched = [flags(sd, with_doses=False) for sd in SEEDS]
    for name, res in (("dose-matched", matched), ("unmatched (doses ignored)", unmatched)):
        hits = sum(TRUE in f for f in res)
        false = sum(len(f - {TRUE}) for f in res)
        print(f"multi-seed {name}: true change found {hits}/{len(SEEDS)} seeds (seeds 0-49), "
              f"false flags {false} over {len(SEEDS)} seeds x 10 feature-hand pairs")
    missed = [sd for sd, f in zip(SEEDS, matched) if TRUE not in f]
    print(f"  dose-matched misses: seeds {missed}")


if __name__ == "__main__":
    main()
