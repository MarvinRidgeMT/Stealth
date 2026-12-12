import uuid
from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def new_patient_id() -> str:
    """Random, unguessable patient id (122 bits). The id is a capability: whoever holds it can read and
    write that record, so it is never sequential and never reused. Hex only, so it is a valid FHIR id."""
    return uuid.uuid4().hex


class Patient(Base):
    __tablename__ = "patients"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_patient_id)
    display_name: Mapped[str] = mapped_column(String(200))  # API caps input at 80
    condition: Mapped[str | None] = mapped_column(String(10), nullable=True)
    language: Mapped[str] = mapped_column(String(20), default="en")
    synthetic: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    sessions: Mapped[list["Session"]] = relationship(back_populates="patient", cascade="all, delete-orphan", passive_deletes=True)
    doses: Mapped[list["Dose"]] = relationship(back_populates="patient", cascade="all, delete-orphan", passive_deletes=True)


class Session(Base):
    __tablename__ = "sessions"
    __table_args__ = {"sqlite_autoincrement": True}  # never reuse ids of deleted rows
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    patient_id: Mapped[str] = mapped_column(String(32), ForeignKey("patients.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(10))
    recorded_at: Mapped[datetime] = mapped_column(DateTime, index=True)  # naive UTC
    analyses: Mapped[list] = mapped_column(JSON)
    voice: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    patient: Mapped[Patient] = relationship(back_populates="sessions")


class Dose(Base):
    __tablename__ = "doses"
    __table_args__ = {"sqlite_autoincrement": True}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    patient_id: Mapped[str] = mapped_column(String(32), ForeignKey("patients.id", ondelete="CASCADE"), index=True)
    taken_at: Mapped[datetime] = mapped_column(DateTime, index=True)  # naive UTC
    label: Mapped[str | None] = mapped_column(String(100), nullable=True)
    patient: Mapped[Patient] = relationship(back_populates="doses")
