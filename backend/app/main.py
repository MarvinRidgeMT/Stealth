import hmac
import os
import threading
import time
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as DBSession

from . import models
from .config import cors_origins
from .db import Base, add_missing_columns, engine, get_db
from .schemas import (CohortIn, DoseIn, DoseOut, PatientIn, PatientOut, SessionIn, SessionOut, to_utc_naive)
from .seed import build_demo
from .dose_response import dose_response as compute_dose_response
from .fhir import build_bundle
from .report.generate import build_context, build_report, cached_or_template
from .report.pdf import build_pdf
from .summary import build_summary
from . import validation as validation_mod


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    add_missing_columns(engine)
    # Serverless hosts (Vercel) run several instances, each with its own /tmp SQLite file. With DEMO_PATIENT_ID
    # set, every instance seeds the same synthetic patient under that fixed id, so any instance can serve it.
    if os.environ.get("DEMO_PATIENT_ID"):
        from .db import SessionLocal
        with SessionLocal() as db:
            _seed_demo(db, fresh=False)
    yield


MAX_BODY_BYTES = 1_000_000  # ~1 MB; a full exam upload is well under 400 KB
REGENERATE_INTERVAL_S = 60.0  # at most one LLM report regeneration per patient per minute
REGENERATE_GLOBAL_PER_MIN = 10  # and at most this many across all patients (patients are free to create)


class BodySizeLimit:
    """Pure ASGI middleware: 413 when Content-Length or the streamed body exceeds MAX_BODY_BYTES."""

    def __init__(self, app, max_bytes: int = MAX_BODY_BYTES):
        self.app, self.max_bytes = app, max_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        for k, v in scope.get("headers", []):
            if k == b"content-length":
                try:
                    too_big = int(v) > self.max_bytes
                except ValueError:
                    too_big = True
                if too_big:
                    return await _too_large(scope, receive, send)
        seen = 0

        async def limited():
            nonlocal seen
            msg = await receive()
            if msg["type"] == "http.request":
                seen += len(msg.get("body", b""))
                if seen > self.max_bytes:
                    raise _BodyTooLarge()
            return msg
        try:
            await self.app(scope, limited, send)
        except _BodyTooLarge:
            await _too_large(scope, receive, send)


class _BodyTooLarge(HTTPException):
    # An HTTPException, so FastAPI's body parser re-raises it (instead of turning it into a 400) and the
    # exception middleware answers 413.
    def __init__(self):
        super().__init__(status_code=413, detail="Request body too large")


async def _too_large(scope, receive, send):
    await JSONResponse({"detail": "Request body too large"}, status_code=413)(scope, receive, send)


app = FastAPI(title="MotorPrint API", version="0.2.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=cors_origins(), allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"], expose_headers=["Retry-After"])
app.add_middleware(BodySizeLimit)


@app.exception_handler(RequestValidationError)
async def _validation_error(_request: Request, exc: RequestValidationError):
    # Never echo the submitted input back (it can be megabytes, or someone else's data): loc/msg/type only.
    errors = [{"loc": e.get("loc"), "msg": e.get("msg"), "type": e.get("type")} for e in exc.errors()]
    return JSONResponse({"detail": jsonable_encoder(errors)}, status_code=422)


def _patient_or_404(db: DBSession, pid: str) -> models.Patient:
    p = db.get(models.Patient, pid) if 0 < len(pid) <= 64 else None
    if p is None:
        raise HTTPException(status_code=404, detail="Patient not found")
    return p


def _writable_patient_or_404(db: DBSession, pid: str) -> models.Patient:
    p = _patient_or_404(db, pid)
    if p.synthetic:  # the demo patient is written only by the seed path, never through the API (review R2)
        raise HTTPException(status_code=403, detail="The synthetic demo patient is read-only")
    return p


def _admin_ok(key: str | None) -> bool:
    expected = os.environ.get("ADMIN_KEY", "")
    return bool(expected) and key is not None and hmac.compare_digest(key.encode(), expected.encode())


@app.get("/api/health")
def health():
    return {"ok": True}


@app.post("/api/patients", response_model=PatientOut, status_code=201)
def create_patient(body: PatientIn, db: DBSession = Depends(get_db)):
    p = models.Patient(**body.model_dump(), synthetic=False)
    db.add(p); db.commit(); db.refresh(p)
    return p


@app.get("/api/patients", response_model=list[PatientOut])
def list_patients(x_admin_key: str | None = Header(default=None), db: DBSession = Depends(get_db)):
    # Patient ids are capabilities, so the list is hidden (404) unless ADMIN_KEY is set and matches.
    if not _admin_ok(x_admin_key):
        raise HTTPException(status_code=404, detail="Not Found")
    return db.query(models.Patient).order_by(models.Patient.created_at.desc()).all()


@app.get("/api/patients/{pid}", response_model=PatientOut)
def get_patient(pid: str, db: DBSession = Depends(get_db)):
    return _patient_or_404(db, pid)


@app.delete("/api/patients/{pid}")
def delete_patient(pid: str, db: DBSession = Depends(get_db)):
    db.delete(_writable_patient_or_404(db, pid)); db.commit()
    return {"deleted": True}


@app.post("/api/patients/{pid}/sessions", response_model=SessionOut, status_code=201)
def create_session(pid: str, body: SessionIn, response: Response, db: DBSession = Depends(get_db)):
    _writable_patient_or_404(db, pid)

    def existing():
        return db.query(models.Session).filter_by(patient_id=pid, client_id=body.client_id).one_or_none()

    if body.client_id and (prev := existing()) is not None:
        response.status_code = 200  # a retry of a save whose response was lost (review N5): no duplicate
        return prev
    s = models.Session(patient_id=pid, kind=body.kind, recorded_at=to_utc_naive(body.recorded_at),
                       analyses=[a.model_dump(exclude_none=True) for a in body.analyses],
                       voice=body.voice.model_dump() if body.voice else None, client_id=body.client_id)
    db.add(s)
    try:
        db.commit()
    except IntegrityError:  # two concurrent retries: the unique index keeps one, return it
        db.rollback()
        if body.client_id and (prev := existing()) is not None:
            response.status_code = 200
            return prev
        raise
    db.refresh(s)
    return s


@app.get("/api/patients/{pid}/sessions", response_model=list[SessionOut])
def list_sessions(pid: str, db: DBSession = Depends(get_db)):
    _patient_or_404(db, pid)
    return (db.query(models.Session).filter_by(patient_id=pid)
            .order_by(models.Session.recorded_at.desc(), models.Session.id.desc()).all())


@app.post("/api/patients/{pid}/doses", response_model=DoseOut, status_code=201)
def create_dose(pid: str, body: DoseIn, db: DBSession = Depends(get_db)):
    _writable_patient_or_404(db, pid)
    d = models.Dose(patient_id=pid, taken_at=to_utc_naive(body.taken_at), label=body.label)
    db.add(d); db.commit(); db.refresh(d)
    return d


@app.get("/api/patients/{pid}/doses", response_model=list[DoseOut])
def list_doses(pid: str, db: DBSession = Depends(get_db)):
    _patient_or_404(db, pid)
    return db.query(models.Dose).filter_by(patient_id=pid).order_by(models.Dose.taken_at.desc()).all()


def _summary(db: DBSession, pid: str) -> dict:
    # Reliability comes only from this patient's own retest sessions (else placeholder SEMs): pooling every
    # patient's retest data let any client shift everyone's MDC95 and flags (review R6).
    doses = [d.taken_at for d in db.query(models.Dose).filter_by(patient_id=pid).all()]
    return build_summary(db.query(models.Session).filter_by(patient_id=pid).all(), retest_pool=None, doses=doses)


def _dose_response(db: DBSession, pid: str, s: dict) -> dict:
    doses = [d.taken_at for d in db.query(models.Dose).filter_by(patient_id=pid).all()]
    return compute_dose_response(s["index_series"], doses, s.get("index_mdc"))


def _report(db: DBSession, p: models.Patient, regenerate: bool = False):
    """GETs never call the LLM: they serve the cached LLM report for the current data, else the template.
    Only POST /report/regenerate may call the LLM (review R11)."""
    s = _summary(db, p.id)
    dr = _dose_response(db, p.id, s)
    ctx = build_context(p, s, dr)
    return s, dr, (build_report(ctx) if regenerate else cached_or_template(ctx))


_regen_lock = threading.Lock()
_last_regen: dict[str, float] = {}
_global_regen: list[float] = []


@app.get("/api/patients/{pid}/summary")
def summary(pid: str, db: DBSession = Depends(get_db)):
    _patient_or_404(db, pid)
    return _summary(db, pid)


@app.get("/api/patients/{pid}/dose-response")
def dose_response(pid: str, db: DBSession = Depends(get_db)):
    _patient_or_404(db, pid)
    return _dose_response(db, pid, _summary(db, pid))


@app.get("/api/patients/{pid}/report")
def report(pid: str, db: DBSession = Depends(get_db)):
    return _report(db, _patient_or_404(db, pid))[2]


@app.post("/api/patients/{pid}/report/regenerate")
def report_regenerate(pid: str, db: DBSession = Depends(get_db)):
    p = _patient_or_404(db, pid)
    now = time.monotonic()
    with _regen_lock:
        wait = REGENERATE_INTERVAL_S - (now - _last_regen.get(pid, -1e9))
        _global_regen[:] = [t for t in _global_regen if now - t < 60.0]
        if wait <= 0 and len(_global_regen) >= REGENERATE_GLOBAL_PER_MIN:
            wait = 60.0 - (now - _global_regen[0])
        if wait > 0:
            raise HTTPException(status_code=429, detail="Report was regenerated recently; try again shortly",
                                headers={"Retry-After": str(int(wait) + 1)})
        _last_regen[pid] = now
        _global_regen.append(now)
        if len(_last_regen) > 10_000:  # bound memory
            for k in [k for k, t in _last_regen.items() if now - t > REGENERATE_INTERVAL_S]:
                _last_regen.pop(k, None)
    return _report(db, p, regenerate=True)[2]


@app.get("/api/patients/{pid}/report.pdf")
def report_pdf(pid: str, db: DBSession = Depends(get_db)):
    p = _patient_or_404(db, pid)
    s, dr, rep = _report(db, p)
    return Response(build_pdf(p, s, dr, rep), media_type="application/pdf",
                    headers={"Content-Disposition": 'inline; filename="motorprint-report.pdf"'})


@app.get("/api/patients/{pid}/fhir")
def fhir(pid: str, db: DBSession = Depends(get_db)):
    p = _patient_or_404(db, pid)
    return build_bundle(p, db.query(models.Session).filter_by(patient_id=pid).all())


NO_VALIDATION_NOTE = "No validation recordings yet."


@app.get("/api/validation")
def validation(db: DBSession = Depends(get_db)):
    # Only the curated cohort counts (review N3): any client can post retest sessions to its own record, so the
    # published test-retest numbers use patients flagged validation_cohort (admin endpoint or app.cohort CLI).
    retest = (db.query(models.Session).join(models.Patient, models.Session.patient_id == models.Patient.id)
              .filter(models.Session.kind == "retest", models.Patient.validation_cohort.is_(True)).all())
    tr = validation_mod.test_retest(retest)
    if not retest:
        tr = {**tr, "note": NO_VALIDATION_NOTE}
    return {"benchmark": validation_mod.benchmark(), "slowmo": validation_mod.slowmo(), "test_retest": tr}


@app.put("/api/admin/patients/{pid}/validation-cohort")
def set_validation_cohort(pid: str, body: CohortIn, x_admin_key: str | None = Header(default=None),
                          db: DBSession = Depends(get_db)):
    """Admin only (X-Admin-Key must equal ADMIN_KEY; hidden as 404 otherwise)."""
    if not _admin_ok(x_admin_key):
        raise HTTPException(status_code=404, detail="Not Found")
    p = _patient_or_404(db, pid)
    p.validation_cohort = body.validation_cohort
    db.commit()
    return {"id": p.id, "validation_cohort": p.validation_cohort}


@app.post("/api/demo/seed", status_code=201)
def demo_seed(fresh: bool = False, db: DBSession = Depends(get_db)):
    """Reuses the existing synthetic patient (review R19) unless ?fresh=1, which replaces it."""
    return _seed_demo(db, fresh)


def _seed_demo(db: DBSession, fresh: bool) -> dict:
    existing = db.query(models.Patient).filter_by(synthetic=True).order_by(models.Patient.created_at.desc()).all()
    if existing and not fresh:
        return {"patient_id": existing[0].id}
    for old in existing:
        db.delete(old)
    db.flush()
    demo = build_demo()
    fixed_id = os.environ.get("DEMO_PATIENT_ID")
    p = models.Patient(**demo["patient"], **({"id": fixed_id} if fixed_id else {}))
    db.add(p); db.flush()
    db.add_all(models.Dose(patient_id=p.id, taken_at=t, label="levodopa") for t in demo["doses"])
    db.add_all(models.Session(patient_id=p.id, **s) for s in demo["sessions"])
    db.commit()
    return {"patient_id": p.id}
