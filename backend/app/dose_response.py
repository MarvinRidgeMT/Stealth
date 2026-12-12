"""Dose-response: motor index vs hours since the most recent prior dose.

points  : every non-retest session with an index and a dose 0-6 h before it.
fit     : LOWESS (statsmodels, frac=FRAC, it=1) on a 0.1 h grid spanning the observed hours within 0-6 h.
band    : 95% percentile residual bootstrap (N_BOOT, fixed seed): y* = fit(x) + resampled residuals, refit.
          Residual (fixed-design) resampling keeps the observed hours, so sparse gaps between check times do
          not produce wild extrapolations the way case resampling does. Clamped so lo <= fit <= hi.
off_level  = lowest fitted value before the peak (the pre-absorption trough, i.e. the OFF state).
threshold  = off_level + index MDC95 (the smallest index change that is not measurement noise).
time_to_on_h  = first grid hour before the peak where the fit rises to >= threshold.
wearing_off_h = first grid hour after the peak where the fit falls back below threshold.
Each is null when not determinable: < MIN_POINTS points, the peak does not exceed threshold, or the
fit never crosses back (e.g. no late-interval checks).
"""
from __future__ import annotations

import warnings
from datetime import datetime

import numpy as np
from statsmodels.nonparametric.smoothers_lowess import lowess

from .schemas import to_utc_naive

MAX_H = 6.0
GRID_STEP = 0.1
MIN_POINTS = 25
FRAC = 0.3
N_BOOT = 200
BOOT_SEED = 20261212
DEFINITION = ("off_level = lowest LOWESS fit before the peak; threshold = off_level + index MDC95; "
              "time_to_on_h = first hour the fit reaches the threshold; wearing_off_h = first hour after the "
              "peak the fit falls back below it. Index: higher = better movement.")


def _parse(ts: str) -> datetime:
    return to_utc_naive(datetime.fromisoformat(ts.replace("Z", "+00:00")))


def _fit(x, y, grid):
    return lowess(y, x, frac=FRAC, it=1, xvals=grid)


def dose_response(index_series: list[dict], dose_times: list[datetime], index_mdc: float | None) -> dict:
    doses = sorted(to_utc_naive(d) for d in dose_times)
    points = []
    for e in index_series:
        if e.get("index") is None or e.get("kind") == "retest":
            continue
        t = _parse(e["recorded_at"])
        prior = [d for d in doses if d <= t]
        if not prior:
            continue
        h = (t - prior[-1]).total_seconds() / 3600
        if h <= MAX_H:
            points.append({"session_id": e["session_id"], "hours_since_dose": round(h, 3), "index": e["index"]})
    out = {"points": points, "curve": [], "time_to_on_h": None, "wearing_off_h": None, "peak_h": None,
           "off_level": None, "threshold": None, "index_mdc": index_mdc, "definition": DEFINITION,
           "method": {"smoother": "LOWESS", "frac": FRAC, "bootstrap": N_BOOT, "seed": BOOT_SEED, "max_h": MAX_H}}
    if len(points) < MIN_POINTS or index_mdc is None:
        out["note"] = f"Need at least {MIN_POINTS} checks within {MAX_H:g} h of a logged dose (have {len(points)})."
        return out

    x = np.array([p["hours_since_dose"] for p in points])
    y = np.array([p["index"] for p in points])
    lo_h = np.ceil(x.min() / GRID_STEP) * GRID_STEP
    grid = np.round(np.arange(lo_h, x.max() + 1e-9, GRID_STEP), 2)
    rng = np.random.default_rng(BOOT_SEED)
    boots = np.full((N_BOOT, len(grid)), np.nan)
    # Guard: where checks cluster at a few hours, LOWESS is numerically degenerate on parts of the grid and
    # returns NaN there. Such grid points are dropped from the curve (never imputed); bootstrap NaNs are
    # skipped per resample (nanpercentile).
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        fit = _fit(x, y, grid)
        fitted_at_x = _fit(x, y, x)
        resid = np.where(np.isfinite(fitted_at_x), y - fitted_at_x, 0.0)
        for b in range(N_BOOT):
            boots[b] = _fit(x, fitted_at_x + rng.choice(resid, len(resid), replace=True), grid)
        ok = np.isfinite(fit) & np.isfinite(boots).any(axis=0)
        out["method"]["bootstrap_valid_min"] = int(np.isfinite(boots[:, ok]).sum(axis=0).min()) if ok.any() else 0
        grid, fit, boots = grid[ok], fit[ok], boots[:, ok]
        lo = np.minimum(np.nanpercentile(boots, 2.5, axis=0), fit) if ok.any() else fit
        hi = np.maximum(np.nanpercentile(boots, 97.5, axis=0), fit) if ok.any() else fit
    out["curve"] = [{"h": float(g), "fit": round(float(f), 4), "lo": round(float(a), 4), "hi": round(float(c), 4)}
                    for g, f, a, c in zip(grid, fit, lo, hi)]
    if len(grid) < 2:
        out["note"] = "The fitted response could not be estimated from the current check times."
        return out

    ip = int(np.argmax(fit))
    off_level = float(fit[: ip + 1].min())
    thr = off_level + index_mdc
    out.update(peak_h=float(grid[ip]), off_level=round(off_level, 4), threshold=round(thr, 4))
    if fit[ip] < thr:
        out["note"] = "The fitted response does not rise above measurement noise."
        return out
    i_trough = int(np.argmin(fit[: ip + 1]))
    on = next(j for j in range(i_trough, ip + 1) if fit[j] >= thr)
    out["time_to_on_h"] = float(grid[on])
    off = next((j for j in range(ip, len(grid)) if fit[j] < thr), None)
    out["wearing_off_h"] = float(grid[off]) if off is not None else None
    return out
