"""Pydantic mirror of packages/motor-core/src/types.ts (the shared contract)."""
from datetime import datetime, timezone
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer, field_validator, model_validator

MAX_POINTS = 600
MAX_ANALYSES = 12        # per session (a full exam is at most ~6 tasks x 2 hands)
MAX_NAME = 80
MAX_LABEL = 80
MAX_REASONS = 20
MAX_REASON_LEN = 200
DISCLAIMER = "MotorPrint measures movement. It does not diagnose or give medication advice. Share results with your clinician."
SYNTHETIC_LABEL = "Synthetic demo data"

Task = Literal["tap", "openclose", "pronation", "tremor_rest", "tremor_postural"]
TREMOR_TASKS = {"tremor_rest", "tremor_postural"}


def to_utc_naive(v: datetime) -> datetime:
    if v.tzinfo is not None:
        v = v.astimezone(timezone.utc).replace(tzinfo=None)
    return v


def _iso_z(v: datetime) -> str:
    return to_utc_naive(v).isoformat(timespec="milliseconds") + "Z"


UtcDatetime = Annotated[datetime, PlainSerializer(_iso_z, return_type=str)]


class Strict(BaseModel):
    # allow_inf_nan=False: NaN/Infinity would be stored and later break JSON responses (review R6).
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Quality(Strict):
    fps: float
    coverage: float = Field(ge=0, le=1)
    handScalePx: float = Field(ge=0)
    ok: bool
    reasons: list[Annotated[str, Field(max_length=MAX_REASON_LEN)]] = Field(max_length=MAX_REASONS)


class TapFeatures(Strict):
    tapCount: int = Field(ge=0)
    rateHz: float
    meanAmplitude: float
    amplitudeCV: float
    decrementSlopePct: float
    decrementRatio: float
    itiMeanMs: float
    itiCV: float
    hesitations: int = Field(ge=0)
    openSpeed: float
    closeSpeed: float
    extraneousMotion: float


class TremorFeatures(Strict):
    peakHz: float
    bandPower: float
    restBandShare: float


class VoiceFeatures(Strict):
    syllables: int = Field(ge=0)
    rateHz: float
    intervalCV: float
    rateChange: float


class Event(Strict):
    t: float
    amplitude: float


class Series(Strict):
    t: list[float] = Field(max_length=MAX_POINTS)
    v: list[float] = Field(max_length=MAX_POINTS)

    @model_validator(mode="after")
    def _same_length(self):
        if len(self.t) != len(self.v):
            raise ValueError("series.t and series.v must have equal length")
        return self


class Analysis(Strict):
    task: Task
    # Backend extension (optional): which hand was tested, used for per-hand summaries.
    hand: Literal["left", "right"] | None = None
    quality: Quality
    features: TapFeatures | TremorFeatures
    events: list[Event] = Field(max_length=MAX_POINTS)
    series: Series

    @model_validator(mode="before")
    @classmethod
    def _features_match_task(cls, data):
        if isinstance(data, dict) and isinstance(data.get("features"), dict):
            model = TremorFeatures if data.get("task") in TREMOR_TASKS else TapFeatures
            data = dict(data, features=model.model_validate(data["features"]))
        return data


class VoiceAnalysis(Strict):
    quality: Quality
    features: VoiceFeatures
    events: list[float] = Field(default_factory=list, max_length=MAX_POINTS)


class PatientIn(Strict):
    display_name: str = Field(min_length=1, max_length=MAX_NAME)
    condition: Literal["PD", "HD", "other"] | None = None
    language: str = Field(default="en", min_length=2, max_length=20)

    @field_validator("display_name")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("display_name must not be blank")
        return v


class PatientOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    display_name: str
    condition: str | None
    language: str
    created_at: UtcDatetime
    synthetic: bool


class SessionIn(Strict):
    kind: Literal["full", "quick", "retest"]  # retest: repeated same-day trials for ICC/SEM/MDC
    recorded_at: datetime
    analyses: list[Analysis] = Field(max_length=MAX_ANALYSES)
    voice: VoiceAnalysis | None = None
    # Idempotency key from the client (a UUID; review N5). A repeat POST with the same client_id for the same
    # patient returns the stored session (200) instead of creating a duplicate.
    client_id: str | None = Field(default=None, min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")


class SessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    patient_id: str
    kind: str
    recorded_at: UtcDatetime
    analyses: list[dict]
    voice: dict | None
    client_id: str | None = None
    created_at: UtcDatetime


class CohortIn(Strict):
    validation_cohort: bool


class DoseIn(Strict):
    taken_at: datetime
    label: str | None = Field(default=None, max_length=MAX_LABEL)


class DoseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    patient_id: str
    taken_at: UtcDatetime
    label: str | None
