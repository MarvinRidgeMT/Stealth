"""Curate the validation cohort used by GET /api/validation (review N3).

Usage (from backend/, same DATABASE_URL as the API):
    python -m app.cohort list
    python -m app.cohort add <patient_id> [<patient_id> ...]
    python -m app.cohort remove <patient_id> [<patient_id> ...]

Only retest sessions of patients in this cohort count toward the published test-retest numbers.
The HTTP alternative is PUT /api/admin/patients/{id}/validation-cohort with header X-Admin-Key.
"""
from __future__ import annotations

import argparse
import sys

from . import models
from .db import Base, SessionLocal, add_missing_columns, engine


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m app.cohort", description=__doc__.splitlines()[0])
    ap.add_argument("action", choices=["list", "add", "remove"])
    ap.add_argument("ids", nargs="*")
    a = ap.parse_args(argv)
    Base.metadata.create_all(bind=engine)
    add_missing_columns(engine)
    with SessionLocal() as db:
        if a.action == "list":
            for p in db.query(models.Patient).filter(models.Patient.validation_cohort.is_(True)).all():
                n = db.query(models.Session).filter_by(patient_id=p.id, kind="retest").count()
                print(f"{p.id}\t{n} retest sessions")
            return 0
        if not a.ids:
            ap.error("give at least one patient id")
        missing = [i for i in a.ids if db.get(models.Patient, i) is None]
        if missing:
            print("unknown patient id(s): " + ", ".join(missing), file=sys.stderr)
            return 1
        for i in a.ids:
            db.get(models.Patient, i).validation_cohort = a.action == "add"
        db.commit()
        print(f"{a.action}: {len(a.ids)} patient(s)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
