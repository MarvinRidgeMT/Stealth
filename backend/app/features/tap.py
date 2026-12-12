"""Exact Python mirror of motor-core tap analysis (packages/motor-core/src: signal.ts, oneEuro.ts,
peaks.ts, tap.ts, quality.ts, analyze.ts, math.ts; constants documented in ALGORITHM.md).

Pipeline: sort frames -> hand scale = median |wrist(0) - middle MCP(9)| (normalized image units)
-> thumb(4)-index(8) distance / scale -> segments (interpolate missing runs <= 100 ms, split otherwise)
-> One-Euro filter per segment -> hysteresis peak detector -> features.
"""
from __future__ import annotations

import math

# ---- constants (must match motor-core) ----
ONE_EURO_MIN_CUTOFF = 5.0   # Hz
ONE_EURO_BETA = 2.0
ONE_EURO_D_CUTOFF = 1.0     # Hz
MAX_GAP_MS = 100.0
FRAME_WIDTH_PX = 640.0
WRIST, THUMB_TIP, INDEX_TIP, MIDDLE_MCP = 0, 4, 8, 9
MIN_SEPARATION_MS = 80.0
PROMINENCE_FRACTION = 0.25  # of p5-p95 range
MIN_PROMINENCE = 0.05       # hand scales
HESITATION_FACTOR = 2.0
QUALITY = {"minFps": 20, "minCoverage": 0.9, "minScalePx": 40, "maxScalePx": 400, "minEvents": 3}
MAX_SERIES_POINTS = 600


# ---- math.ts ----
def percentile(values, p: float) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    pos = p * (len(s) - 1)
    lo, hi = math.floor(pos), math.ceil(pos)
    return s[lo] + (s[hi] - s[lo]) * (pos - lo)


def median(v) -> float:
    return percentile(v, 0.5)


def mean(v) -> float:
    return sum(v) / len(v) if v else 0.0


def std(v) -> float:  # population
    if not v:
        return 0.0
    m = mean(v)
    return math.sqrt(sum((x - m) ** 2 for x in v) / len(v))


def cv(v) -> float:
    if len(v) < 2:
        return 0.0
    m = mean(v)
    return 0.0 if m == 0 else std(v) / m


def slope(x, y) -> float:
    n = min(len(x), len(y))
    if n < 2:
        return 0.0
    mx, my = mean(x[:n]), mean(y[:n])
    num = sum((x[i] - mx) * (y[i] - my) for i in range(n))
    den = sum((x[i] - mx) ** 2 for i in range(n))
    return 0.0 if den == 0 else num / den


def dist2(a: dict, b: dict) -> float:
    return math.hypot(a["x"] - b["x"], a["y"] - b["y"])


def _js_round(x: float) -> int:  # Math.round: halves round up
    return math.floor(x + 0.5)


def _round(x: float, d: int) -> float:
    return _js_round(x * 10 ** d) / 10 ** d


# ---- oneEuro.ts ----
def _alpha(cutoff_hz: float, dt_s: float) -> float:
    tau = 1.0 / (2 * math.pi * cutoff_hz)
    return 1.0 / (1.0 + tau / dt_s)


class OneEuroFilter:
    def __init__(self, min_cutoff=ONE_EURO_MIN_CUTOFF, beta=ONE_EURO_BETA, d_cutoff=ONE_EURO_D_CUTOFF):
        self.min_cutoff, self.beta, self.d_cutoff = min_cutoff, beta, d_cutoff
        self.x_prev: float | None = None
        self.dx_prev = 0.0
        self.t_prev = 0.0

    def filter(self, x: float, t_ms: float) -> float:
        if self.x_prev is None:
            self.x_prev, self.dx_prev, self.t_prev = x, 0.0, t_ms
            return x
        dt = (t_ms - self.t_prev) / 1000.0
        if not dt > 0:
            return self.x_prev
        dx = (x - self.x_prev) / dt
        a_d = _alpha(self.d_cutoff, dt)
        dx_hat = a_d * dx + (1 - a_d) * self.dx_prev
        cutoff = self.min_cutoff + self.beta * abs(dx_hat)
        a = _alpha(cutoff, dt)
        x_hat = a * x + (1 - a) * self.x_prev
        self.x_prev, self.dx_prev, self.t_prev = x_hat, dx_hat, t_ms
        return x_hat


# ---- peaks.ts ----
class PeakDetector:
    def __init__(self):
        self.trough = None  # (t, v, idx)
        self.cand = None
        self.last_peak_t = -math.inf

    def reset_segment(self):
        self.trough = None
        self.cand = None

    def push(self, t: float, v: float, idx: int, thr: float):
        if self.trough is None or v < self.trough[1]:
            self.trough, self.cand = (t, v, idx), None
            return None
        if self.cand is None or v > self.cand[1]:
            self.cand = (t, v, idx)
            return None
        c, tr = self.cand, self.trough
        if c[1] - v >= thr and c[1] - tr[1] >= thr:
            self.trough, self.cand = (t, v, idx), None
            if c[0] - self.last_peak_t < MIN_SEPARATION_MS:
                return None
            self.last_peak_t = c[0]
            return {"t": c[0], "v": c[1], "idx": c[2], "troughV": tr[1], "troughIdx": tr[2]}
        return None


def prominence_threshold(p5: float, p95: float) -> float:
    return max(PROMINENCE_FRACTION * (p95 - p5), MIN_PROMINENCE)


# ---- signal.ts ----
def _has_hand(f: dict) -> bool:
    h = f.get("hand")
    return bool(h) and isinstance(h.get("landmarks"), list) and len(h["landmarks"]) >= 21


def sorted_frames(frames) -> list[dict]:
    ok = [f for f in frames if isinstance(f.get("t"), (int, float)) and math.isfinite(f["t"])]
    return sorted(ok, key=lambda f: f["t"])  # stable, like Array.prototype.sort


def hand_scale(frames) -> float:
    s = [dist2(f["hand"]["landmarks"][WRIST], f["hand"]["landmarks"][MIDDLE_MCP]) for f in frames if _has_hand(f)]
    return median(s) if s else 0.0


def tap_distance(lm) -> float:
    return dist2(lm[THUMB_TIP], lm[INDEX_TIP])


def build_segments(frames, value, scale: float) -> list[dict]:
    segs: list[dict] = []
    if not scale > 0:
        return segs
    cur = None
    pending: list[float] = []
    for fr in frames:
        if not _has_hand(fr):
            if cur is not None:
                pending.append(fr["t"])
            continue
        v = value(fr["hand"]["landmarks"]) / scale
        if not math.isfinite(v):
            if cur is not None:
                pending.append(fr["t"])
            continue
        if cur is not None and pending:
            t0, v0 = cur["t"][-1], cur["raw"][-1]
            if fr["t"] - t0 <= MAX_GAP_MS:
                for tp in pending:
                    cur["t"].append(tp)
                    cur["raw"].append(v0 + ((v - v0) * (tp - t0)) / (fr["t"] - t0))
            else:
                segs.append(cur)
                cur = None
        pending = []
        if cur is None:
            cur = {"t": [], "raw": []}
        cur["t"].append(fr["t"])
        cur["raw"].append(v)
    if cur is not None:
        segs.append(cur)
    for s in segs:
        oe = OneEuroFilter()
        s["f"] = [oe.filter(x, s["t"][i]) for i, x in enumerate(s["raw"])]
    return segs


def downsample(t, v, max_points: int = MAX_SERIES_POINTS) -> dict:
    n = len(t)
    if n <= max_points:
        return {"t": [float(x) for x in t], "v": [float(x) for x in v]}
    idx = [_js_round(i * (n - 1) / (max_points - 1)) for i in range(max_points)]
    return {"t": [float(t[k]) for k in idx], "v": [float(v[k]) for k in idx]}


# ---- tap.ts ----
def empty_tap_features() -> dict:
    return {"tapCount": 0, "rateHz": 0.0, "meanAmplitude": 0.0, "amplitudeCV": 0.0, "decrementSlopePct": 0.0,
            "decrementRatio": 1.0, "itiMeanMs": 0.0, "itiCV": 0.0, "hesitations": 0, "openSpeed": 0.0,
            "closeSpeed": 0.0, "extraneousMotion": 0.0}


def _velocity(t, f) -> list[float]:
    n = len(f)
    out = [0.0] * n
    if n < 2:
        return out
    for i in range(n):
        a, b = max(0, i - 1), min(n - 1, i + 1)
        dt = (t[b] - t[a]) / 1000.0
        out[i] = (f[b] - f[a]) / dt if dt > 0 else 0.0
    return out


def _amp_timing(feats: dict, amps: list[float], itis: list[float], duration_ms: float) -> None:
    n = len(amps)
    feats["tapCount"] = n
    if n > 0:
        feats["meanAmplitude"] = mean(amps)
        feats["amplitudeCV"] = cv(amps)
    if itis:
        feats["itiMeanMs"] = mean(itis)
        feats["itiCV"] = cv(itis)
        feats["rateHz"] = 1000.0 / feats["itiMeanMs"]
        med = median(itis)
        feats["hesitations"] = sum(1 for x in itis if x > HESITATION_FACTOR * med)
    elif n > 0 and duration_ms > 0:
        feats["rateHz"] = n / (duration_ms / 1000.0)
    if n >= 3:
        third = n // 3
        first, last = mean(amps[:third]), mean(amps[n - third:])
        sl = slope(list(range(n)), amps)
        feats["decrementSlopePct"] = (sl / first) * 100 if first > 0 else 0.0
        feats["decrementRatio"] = last / first if first > 0 else 1.0


def features_from_events(times_ms, amps, duration_ms: float = 0.0) -> dict:
    """Amplitude/timing features from one contiguous run of tap events (same rules as tap_analysis).
    Speeds and extraneous motion are left at 0. Used by the synthetic demo seed."""
    feats = empty_tap_features()
    t = list(times_ms)
    _amp_timing(feats, list(amps), [b - a for a, b in zip(t, t[1:])], duration_ms)
    return feats


def tap_analysis(frames, scale: float, duration_ms: float) -> dict:
    segments = build_segments(frames, tap_distance, scale)
    feats = empty_tap_features()
    all_f = [x for s in segments for x in s["f"]]
    if not all_f:
        return {"features": feats, "events": [], "segments": segments}
    thr = prominence_threshold(percentile(all_f, 0.05), percentile(all_f, 0.95))
    det = PeakDetector()
    amps, peak_times, itis, open_s, close_s = [], [], [], [], []
    for s in segments:
        det.reset_segment()
        peaks = []
        for i, fv in enumerate(s["f"]):
            p = det.push(s["t"][i], fv, i, thr)
            if p:
                peaks.append(p)
        vel = _velocity(s["t"], s["f"])
        for k, p in enumerate(peaks):
            amps.append(p["v"] - p["troughV"])
            peak_times.append(p["t"])
            if k > 0:
                itis.append(p["t"] - peaks[k - 1]["t"])
            vo = 0.0
            for i in range(p["troughIdx"], p["idx"] + 1):
                vo = max(vo, vel[i])
            end = peaks[k + 1]["troughIdx"] if k + 1 < len(peaks) else len(s["f"]) - 1
            vc = 0.0
            for i in range(p["idx"], end + 1):
                vc = max(vc, -vel[i])
            open_s.append(vo)
            close_s.append(vc)
    _amp_timing(feats, amps, itis, duration_ms)
    if amps:
        feats["openSpeed"] = median(open_s)
        feats["closeSpeed"] = median(close_s)
    wx = [fr["hand"]["landmarks"][WRIST]["x"] for fr in frames if fr.get("hand") and len(fr["hand"]["landmarks"]) >= 21]
    wy = [fr["hand"]["landmarks"][WRIST]["y"] for fr in frames if fr.get("hand") and len(fr["hand"]["landmarks"]) >= 21]
    if len(wx) > 1 and scale > 0:
        feats["extraneousMotion"] = math.hypot(std(wx), std(wy)) / scale
    events = [{"t": t, "amplitude": a} for t, a in zip(peak_times, amps)]
    return {"features": feats, "events": events, "segments": segments}


# ---- quality.ts ----
def measured_fps(frames) -> float:
    if len(frames) < 2:
        return 0.0
    span = frames[-1]["t"] - frames[0]["t"]
    return (len(frames) - 1) * 1000.0 / span if span > 0 else 0.0


def compute_quality(rec: dict, events: int | None = None) -> dict:
    frames = sorted_frames(rec.get("frames") or [])
    fps = measured_fps(frames)
    with_hand = sum(1 for f in frames if f.get("hand") and len(f["hand"]["landmarks"]) >= 21)
    coverage = with_hand / len(frames) if frames else 0.0
    scale_px = hand_scale(frames) * FRAME_WIDTH_PX
    reasons: list[str] = []
    if not frames:
        reasons.append("No video frames were recorded. Please try again.")
    else:
        if fps < QUALITY["minFps"]:
            reasons.append(f"The camera was too slow ({_fmt(_round(fps, 1))} frames per second; at least {QUALITY['minFps']} needed). Try more light or close other apps.")
        if coverage < QUALITY["minCoverage"]:
            reasons.append(f"Your hand was only seen in {_js_round(coverage * 100)}% of the recording. Keep your whole hand inside the frame.")
        if with_hand > 0 and scale_px < QUALITY["minScalePx"]:
            reasons.append("Your hand looks too small. Move a little closer to the camera.")
        if with_hand > 0 and scale_px > QUALITY["maxScalePx"]:
            reasons.append("Your hand looks too big. Move a little further from the camera.")
        if events is not None and events < QUALITY["minEvents"]:
            reasons.append(f"Too few taps were found ({events}). Tap your thumb and index finger together, as big and fast as you can.")
    return {"fps": _round(fps, 2), "coverage": _round(coverage, 4), "handScalePx": _round(scale_px, 1),
            "ok": not reasons, "reasons": reasons}


def _fmt(x: float) -> str:  # JS number -> string for integral floats ("15" not "15.0")
    return str(int(x)) if float(x).is_integer() else repr(x)


# ---- analyze.ts (tap path) ----
def analyze(recording: dict) -> dict:
    if recording.get("task") != "tap":
        raise ValueError("Python mirror implements the tap task only")
    frames = sorted_frames(recording.get("frames") or [])
    scale = hand_scale(frames)
    duration_ms = frames[-1]["t"] - frames[0]["t"] if len(frames) > 1 else (recording.get("durationMs") or 0)
    r = tap_analysis(frames, scale, duration_ms)
    t = [x for s in r["segments"] for x in s["t"]]
    v = [x for s in r["segments"] for x in s["f"]]
    return {
        "task": "tap",
        "quality": compute_quality(recording, r["features"]["tapCount"]),
        "features": r["features"],
        "events": r["events"],
        "series": downsample(t, v, MAX_SERIES_POINTS),
    }
