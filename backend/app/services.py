"""Business logic shared by the web API and the SMS channel."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date, datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import config, vault
from .db import EvidenceRow, Message, User
from .extract import Extraction, extract
from .rules import NC_2027_V1, Evidence, evaluate_renewal
from .rules.engine import add_months, month_key

ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"}
MAX_BYTES = 10 * 1024 * 1024


class ProofError(ValueError):
    pass


# ---------------------------------------------------------------------------
# Users
# ---------------------------------------------------------------------------

def default_renewal(today: date | None = None) -> date:
    """If we don't know the renewal date yet, assume six months out."""
    t = today or config.today()
    y, m = (int(p) for p in add_months(month_key(t), 6).split("-"))
    return date(y, m, 1)


def user_by_phone(s: Session, phone: str) -> User | None:
    return s.scalar(select(User).where(User.phone == phone))


def get_or_create_by_phone(s: Session, phone: str) -> tuple[User, bool]:
    u = user_by_phone(s, phone)
    if u:
        return u, False
    u = User(phone=phone, renewal_date=default_renewal())
    s.add(u)
    s.commit()
    return u, True


# ---------------------------------------------------------------------------
# Evidence
# ---------------------------------------------------------------------------

def add_proof(s: Session, user: User, data: bytes, mime: str) -> tuple[EvidenceRow | None, Extraction]:
    if mime not in ALLOWED_MIME:
        raise ProofError("Send a photo (JPG/PNG) or a PDF.")
    if len(data) > MAX_BYTES:
        raise ProofError("That file is over 10 MB. Try a smaller photo.")

    ex = extract(data, mime)
    if not ex.readable or not ex.period_start:
        return None, ex

    start = date.fromisoformat(ex.period_start)
    end = date.fromisoformat(ex.period_end) if ex.period_end else start
    if end < start:
        start, end = end, start

    row = EvidenceRow(
        user_id=user.id,
        doc_type=ex.doc_type,
        kind=ex.kind,
        source=ex.source,
        period_start=start,
        period_end=end,
        hours=float(ex.hours or 0),
        income=float(ex.gross_income or 0),
        income_kind=ex.income_kind,
        halftime_school=ex.halftime_school,
        confidence=ex.overall_confidence(),
        low_confidence_fields=ex.low_confidence_fields(),
        notes=ex.notes,
        image_ref=vault.save(data),
        image_mime=mime,
        confirmed=False,
    )
    s.add(row)
    s.commit()
    return row, ex


def confirm(s: Session, row: EvidenceRow, **overrides) -> EvidenceRow:
    for k in ("hours", "income", "period_start", "period_end", "kind", "source", "income_kind", "halftime_school"):
        if overrides.get(k) is not None:
            setattr(row, k, overrides[k])
    if row.period_end < row.period_start:
        raise ProofError("The end date is before the start date.")
    if row.hours < 0 or row.income < 0:
        raise ProofError("Hours and income can't be negative.")
    row.confirmed = True
    row.confirmed_at = datetime.now(timezone.utc)
    row.low_confidence_fields = []
    s.commit()
    return row


def add_manual(s: Session, user: User, **fields) -> EvidenceRow:
    row = EvidenceRow(user_id=user.id, doc_type="self_report", confidence=1.0, **fields)
    s.add(row)
    s.commit()
    return confirm(s, row)


def delete_proof(s: Session, row: EvidenceRow) -> None:
    if row.image_ref:
        vault.delete(row.image_ref)
    s.delete(row)
    s.commit()


def latest_pending(s: Session, user: User) -> EvidenceRow | None:
    return s.scalar(
        select(EvidenceRow)
        .where(EvidenceRow.user_id == user.id, EvidenceRow.confirmed.is_(False))
        .order_by(EvidenceRow.created_at.desc())
    )


def to_engine(rows: list[EvidenceRow]) -> list[Evidence]:
    return [
        Evidence(
            id=r.id, kind=r.kind, source=r.source, period_start=r.period_start, period_end=r.period_end,
            hours=r.hours, income=r.income, income_kind=r.income_kind, halftime_school=r.halftime_school,
        )
        for r in rows
        if r.confirmed
    ]


def evidence_dict(r: EvidenceRow) -> dict:
    return {
        "id": r.id,
        "doc_type": r.doc_type,
        "kind": r.kind,
        "source": r.source,
        "period_start": r.period_start.isoformat(),
        "period_end": r.period_end.isoformat(),
        "hours": r.hours,
        "income": r.income,
        "income_kind": r.income_kind,
        "halftime_school": r.halftime_school,
        "confidence": r.confidence,
        "low_confidence_fields": r.low_confidence_fields or [],
        "notes": r.notes,
        "has_image": bool(r.image_ref),
        "confirmed": r.confirmed,
        "confirmed_at": r.confirmed_at.isoformat() if r.confirmed_at else None,
    }


# ---------------------------------------------------------------------------
# Ledger
# ---------------------------------------------------------------------------

def ledger(user: User) -> dict:
    renewal = user.renewal_date or default_renewal()
    result, months = evaluate_renewal(
        renewal, to_engine(user.evidence), seasonal=user.seasonal, today=config.today()
    )
    current = month_key(config.today())
    return {
        "user": {
            "id": user.id, "name": user.name, "phone_last4": (user.phone or "")[-4:],
            "renewal_date": renewal.isoformat(), "seasonal": user.seasonal, "county": user.county,
            "exemption_result": user.exemption_result,
        },
        "today": config.today().isoformat(),
        "current_month": current,
        "renewal": {**asdict(result), "renewal_date": renewal.isoformat()},
        "months": [asdict(m) for m in months],
        "evidence": [evidence_dict(r) for r in sorted(user.evidence, key=lambda r: r.period_start, reverse=True)],
        "rules": {"version": NC_2027_V1.version, "source_url": NC_2027_V1.source_url,
                  "hours": NC_2027_V1.hours_per_month, "income": NC_2027_V1.income_per_month},
        "demo_mode": config.demo_mode(),
    }


def month_label(key: str) -> str:
    y, m = (int(p) for p in key.split("-"))
    return date(y, m, 1).strftime("%B")


def status_line(user: User, key: str | None = None) -> str:
    led = ledger(user)
    key = key or led["current_month"]
    month = next((m for m in led["months"] if m["month"] == key), None)
    r = led["renewal"]
    head = f"{r['months_met']} of {r['months_required']} months done for your {date.fromisoformat(r['renewal_date']):%b %-d} renewal."
    if month is None:
        return head
    name = month_label(key)
    if month["status"] == "met":
        return f"{name}: DONE ✅ ({month['qualifying_hours']:g} hrs, ${month['counted_income']:,.0f}). {head}"
    return (
        f"{name}: {month['qualifying_hours']:g} hrs, ${month['counted_income']:,.0f}. "
        f"Need {month['hours_needed']:g} more hrs OR ${month['income_needed']:,.0f} more. {head}"
    )


def log_message(s: Session, user: User, direction: str, body: str, evidence_id: str | None = None) -> None:
    s.add(Message(user_id=user.id, direction=direction, body=body, evidence_id=evidence_id))
    s.commit()
