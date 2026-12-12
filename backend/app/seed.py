"""Synthetic 2-week PD demo patient (features only; labeled "Synthetic demo data").

Medication-response model (plausible, illustrative only): levodopa 3x/day at 08:00, 12:00, 16:00
local (EST, UTC-5). Effect of a dose h hours later:
    on(h) = sigmoid((h - 0.75) / 0.15) * (1 - sigmoid((h - 3.5) / 0.3))
i.e. rises ~45 min after the dose, plateaus, wears off around 3-4 h. A mild linear decline over
the 2 weeks is added. Tap events are generated from that state and features are computed from the
events with the same code path as the real analysis, so every session is internally consistent.
"""
from datetime import datetime, timedelta, timezone
import math

import numpy as np

from .features.tap import downsample, features_from_events
from .schemas import SYNTHETIC_LABEL

SEED = 20261212
DAYS = 14
LOCAL_OFFSET = timedelta(hours=-5)  # EST
DOSE_HOURS = (8, 12, 16)
FULL_DURATION_MS = 10_000
QUICK_DURATION_MS = 20_000
# hours after the reference dose at which quick checks are taken (cycled with day-dependent choice)
QUICK_OFFSETS_H = [0.2, 0.5, 0.8, 1.2, 1.6, 2.0, 2.5, 3.0, 3.5, 3.9, 4.3, 5.0]


def _sig(x: float) -> float:
    return 1 / (1 + math.exp(-x))


def on_level(hours_since_dose: float | None) -> float:
    if hours_since_dose is None or hours_since_dose < 0:
        return 0.0
    h = hours_since_dose
    return _sig((h - 0.75) / 0.15) * (1 - _sig((h - 3.5) / 0.3))


def _session_features(rng: np.random.Generator, on: float, day_frac: float, duration_ms: int, hand: str):
    side = 0.92 if hand == "left" else 1.0  # left hand slightly more affected
    rate = (2.1 + 1.4 * on - 0.25 * day_frac) * side + rng.normal(0, 0.07)
    amp = (0.62 + 0.38 * on - 0.08 * day_frac) * side + rng.normal(0, 0.025)
    decrement = 0.012 * (1 - on) + 0.002  # fractional amplitude loss per tap, worse when OFF
    jitter = 0.12 - 0.07 * on
    times, amps, t = [], [], 120.0 + rng.uniform(0, 60)
    i = 0
    while t < duration_ms:
        times.append(round(t, 1))
        amps.append(round(max(0.05, amp * (1 - decrement * i) + rng.normal(0, 0.03)), 4))
        t += (1000.0 / rate) * (1 + rng.normal(0, jitter))
        i += 1
    feats = features_from_events(times, amps)
    open_speed = max(0.5, 2 * feats["meanAmplitude"] * rate * 1.6 + rng.normal(0, 0.3))
    feats.update({"openSpeed": round(open_speed, 3),
                  "closeSpeed": round(open_speed * 1.08 + rng.normal(0, 0.2), 3),
                  "extraneousMotion": round(abs(0.02 + rng.normal(0, 0.006)), 4)})
    feats = {k: (round(v, 4) if isinstance(v, float) else v) for k, v in feats.items()}

    # downsampled distance series consistent with the events (20 Hz -> <= 400 points for 20 s)
    st = np.arange(0, duration_ms, 50.0)
    sv = np.full(st.shape, 0.06)
    for k, (tk, ak) in enumerate(zip(times, amps)):
        half = (times[k + 1] - tk) / 2 if k + 1 < len(times) else 1000.0 / rate / 2
        w = np.abs(st - tk) <= half
        sv[w] = 0.06 + ak * (1 + np.cos(np.pi * (st[w] - tk) / half)) / 2
    series = downsample(st.tolist(), np.round(sv, 4).tolist())
    quality = {"fps": 30.0, "coverage": round(float(min(1.0, 0.96 + rng.uniform(0, 0.04))), 3),
               "handScalePx": round(float(118 + rng.normal(0, 4)), 1), "ok": True, "reasons": []}
    return {"task": "tap", "hand": hand, "quality": quality, "features": feats,
            "events": [{"t": a, "amplitude": b} for a, b in zip(times, amps)], "series": series}


def build_demo(now: datetime | None = None) -> dict:
    """Returns {patient, doses:[datetime], sessions:[{kind, recorded_at, analyses}]} (naive UTC)."""
    rng = np.random.default_rng(SEED)
    now = now or datetime.now(timezone.utc)
    end_local_day = (now + LOCAL_OFFSET).date()  # today (local); data covers the 14 days before
    start_local = datetime(end_local_day.year, end_local_day.month, end_local_day.day) - timedelta(days=DAYS)

    def to_utc(local: datetime) -> datetime:
        return local - LOCAL_OFFSET

    doses_local = [start_local + timedelta(days=d, hours=h, minutes=int(rng.integers(-10, 11)))
                   for d in range(DAYS) for h in DOSE_HOURS]

    def hours_since(local: datetime) -> float | None:
        prev = [d for d in doses_local if d <= local]
        return (local - max(prev)).total_seconds() / 3600 if prev else None

    sessions = []
    for d in range(3):  # baseline full sessions, ON state ~1.5 h after the morning dose
        when = doses_local[d * 3] + timedelta(hours=1.5, minutes=int(rng.integers(0, 20)))
        on, frac = on_level(hours_since(when)), d / (DAYS - 1)
        sessions.append({"kind": "full", "recorded_at": to_utc(when),
                         "analyses": [_session_features(rng, on, frac, FULL_DURATION_MS, h) for h in ("right", "left")]})
    for d in range(DAYS):
        picks = rng.choice(len(QUICK_OFFSETS_H), size=2, replace=False)
        for j, pi in enumerate(sorted(picks)):
            off = QUICK_OFFSETS_H[pi]
            dose_idx = int(rng.integers(0, 3)) if off < 4.0 else 2  # >= 4 h only after the last dose
            when = doses_local[d * 3 + dose_idx] + timedelta(hours=off)
            if d == 0 and j == 0:  # one pre-dose morning check (overnight OFF)
                when = doses_local[0] - timedelta(minutes=40)
            on, frac = on_level(hours_since(when)), d / (DAYS - 1)
            sessions.append({"kind": "quick", "recorded_at": to_utc(when),
                             "analyses": [_session_features(rng, on, frac, QUICK_DURATION_MS, "right")]})
    return {
        "patient": {"display_name": f"Alex Rivera ({SYNTHETIC_LABEL})", "condition": "PD", "language": "en", "synthetic": True},
        "doses": [to_utc(x) for x in doses_local],
        "sessions": sessions,
    }
