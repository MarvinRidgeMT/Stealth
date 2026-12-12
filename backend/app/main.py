from contextlib import asynccontextmanager

from fastapi.responses import Response

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session as DBSession

from . import models
from .config import cors_origins
from .db import Base, engine, get_db
from .schemas import (DoseIn, DoseOut, PatientIn, PatientOut, SessionIn, SessionOut, to_utc_naive)
from .seed import build_demo
from .dose_response import dose_response as compute_dose_response
from .fhir import build_bundle
from .report.generate import build_context, build_report
from .report.pdf import build_pdf
from .summary import build_summary
from . import validation as validation_mod


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(title="MotorPrint API", version="0.1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=cors_origins(), allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"])


def _patient_or_404(db: DBSession, pid: int) -> models.Patient:
    p = db.get(models.Patient, pid)
    if p is None:
        raise HTTPException(status_code=404, detail="Patient not found")
    return p


@app.get("/api/health")
def health():
    return {"ok": True}


@app.post("/api/patients", response_model=PatientOut, status_code=201)
def create_patient(body: PatientIn, db: DBSession = Depends(get_db)):
    p = models.Patient(**body.model_dump(), synthetic=False)
    db.add(p); db.commit(); db.refresh(p)
    return p


@app.get("/api/patients", response_model=list[PatientOut])
def list_patients(db: DBSession = Depends(get_db)):
    return db.query(models.Patient).order_by(models.Patient.id.desc()).all()


@app.get("/api/patients/{pid}", response_model=PatientOut)
def get_patient(pid: int, db: DBSession = Depends(get_db)):
    return _patient_or_404(db, pid)


@app.delete("/api/patients/{pid}")
def delete_patient(pid: int, db: DBSession = Depends(get_db)):
    db.delete(_patient_or_404(db, pid)); db.commit()
    return {"deleted": True}


@app.post("/api/patients/{pid}/sessions", response_model=SessionOut, status_code=201)
def create_session(pid: int, body: SessionIn, db: DBSession = Depends(get_db)):
    _patient_or_404(db, pid)
    s = models.Session(patient_id=pid, kind=body.kind, recorded_at=to_utc_naive(body.recorded_at),
                       analyses=[a.model_dump(exclude_none=True) for a in body.analyses],
                       voice=body.voice.model_dump() if body.voice else None)
    db.add(s); db.commit(); db.refresh(s)
    return s


@app.get("/api/patients/{pid}/sessions", response_model=list[SessionOut])
def list_sessions(pid: int, db: DBSession = Depends(get_db)):
    _patient_or_404(db, pid)
    return (db.query(models.Session).filter_by(patient_id=pid)
            .order_by(models.Session.recorded_at.desc(), models.Session.id.desc()).all())


@app.post("/api/patients/{pid}/doses", response_model=DoseOut, status_code=201)
def create_dose(pid: int, body: DoseIn, db: DBSession = Depends(get_db)):
    _patient_or_404(db, pid)
    d = models.Dose(patient_id=pid, taken_at=to_utc_naive(body.taken_at), label=body.label)
    db.add(d); db.commit(); db.refresh(d)
    return d


@app.get("/api/patients/{pid}/doses", response_model=list[DoseOut])
def list_doses(pid: int, db: DBSession = Depends(get_db)):
    _patient_or_404(db, pid)
    return db.query(models.Dose).filter_by(patient_id=pid).order_by(models.Dose.taken_at.desc()).all()


def _summary(db: DBSession, pid: int) -> dict:
    pool = db.query(models.Session).filter_by(kind="retest").all()
    doses = [d.taken_at for d in db.query(models.Dose).filter_by(patient_id=pid).all()]
    return build_summary(db.query(models.Session).filter_by(patient_id=pid).all(), retest_pool=pool, doses=doses)


def _dose_response(db: DBSession, pid: int, s: dict) -> dict:
    doses = [d.taken_at for d in db.query(models.Dose).filter_by(patient_id=pid).all()]
    return compute_dose_response(s["index_series"], doses, s.get("index_mdc"))


def _report(db: DBSession, p: models.Patient):
    s = _summary(db, p.id)
    dr = _dose_response(db, p.id, s)
    return s, dr, build_report(build_context(p, s, dr))


@app.get("/api/patients/{pid}/summary")
def summary(pid: int, db: DBSession = Depends(get_db)):
    _patient_or_404(db, pid)
    return _summary(db, pid)


@app.get("/api/patients/{pid}/dose-response")
def dose_response(pid: int, db: DBSession = Depends(get_db)):
    _patient_or_404(db, pid)
    return _dose_response(db, pid, _summary(db, pid))


@app.get("/api/patients/{pid}/report")
def report(pid: int, db: DBSession = Depends(get_db)):
    return _report(db, _patient_or_404(db, pid))[2]


@app.get("/api/patients/{pid}/report.pdf")
def report_pdf(pid: int, db: DBSession = Depends(get_db)):
    p = _patient_or_404(db, pid)
    s, dr, rep = _report(db, p)
    return Response(build_pdf(p, s, dr, rep), media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="motorprint-report-{pid}.pdf"'})


@app.get("/api/patients/{pid}/fhir")
def fhir(pid: int, db: DBSession = Depends(get_db)):
    p = _patient_or_404(db, pid)
    return build_bundle(p, db.query(models.Session).filter_by(patient_id=pid).all())


@app.get("/api/validation")
def validation(db: DBSession = Depends(get_db)):
    retest = db.query(models.Session).filter_by(kind="retest").all()
    return {"benchmark": validation_mod.benchmark(), "slowmo": validation_mod.slowmo(),
            "test_retest": validation_mod.test_retest(retest)}


@app.post("/api/demo/seed", status_code=201)
def demo_seed(db: DBSession = Depends(get_db)):
    demo = build_demo()
    p = models.Patient(**demo["patient"])
    db.add(p); db.flush()
    db.add_all(models.Dose(patient_id=p.id, taken_at=t, label="levodopa") for t in demo["doses"])
    db.add_all(models.Session(patient_id=p.id, **s) for s in demo["sessions"])
    db.commit()
    return {"patient_id": p.id}
