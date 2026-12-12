"""Small, dependency-light statistics used by the change detector.

ICC(3,1) (Shrout & Fleiss 1979; two-way mixed, consistency, single measurement):
    ICC = (MS_rows - MS_error) / (MS_rows + (k - 1) * MS_error)
SEM = SD * sqrt(1 - ICC);  MDC95 = 1.96 * sqrt(2) * SEM.
"""
from __future__ import annotations

import math

import numpy as np
from scipy.stats import theilslopes


def icc_3_1(x) -> float:
    """x: n_subjects x k_trials matrix (no NaNs). Returns ICC(3,1) (can be negative when trials disagree more than subjects differ)."""
    x = np.asarray(x, dtype=float)
    n, k = x.shape
    if n < 2 or k < 2:
        raise ValueError("ICC needs >= 2 subjects and >= 2 trials")
    grand = x.mean()
    ss_rows = k * ((x.mean(axis=1) - grand) ** 2).sum()
    ss_cols = n * ((x.mean(axis=0) - grand) ** 2).sum()
    ss_err = ((x - grand) ** 2).sum() - ss_rows - ss_cols
    ms_rows = ss_rows / (n - 1)
    ms_err = ss_err / ((n - 1) * (k - 1))
    denom = ms_rows + (k - 1) * ms_err
    if denom <= 0:
        return 1.0
    return float((ms_rows - ms_err) / denom)


def mdc95_from(sd: float, icc: float) -> tuple[float, float]:
    sem = sd * math.sqrt(max(0.0, 1.0 - min(1.0, icc)))
    return sem, 1.96 * math.sqrt(2) * sem


def mdc95(sem: float) -> float:
    return 1.96 * math.sqrt(2) * sem


def theil_sen_level(t, y, at: float) -> float:
    """Robust (Theil-Sen) linear trend of y over t, evaluated at time `at`."""
    t, y = np.asarray(t, float), np.asarray(y, float)
    if len(t) < 2 or np.ptp(t) == 0:
        return float(np.median(y))
    slope = theilslopes(y, t)[0]
    intercept = float(np.median(y - slope * t))  # median-residual intercept: robust to an outlier at either end
    return float(intercept + slope * at)
