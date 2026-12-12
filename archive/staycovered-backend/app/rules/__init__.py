"""Deterministic Medicaid work-requirement rules.

AI never decides compliance. It only reads documents; every decision here is
plain, tested Python that cites the rule version it applied.
"""

from .engine import (
    Evidence,
    MonthResult,
    RenewalResult,
    evaluate_month,
    evaluate_months,
    evaluate_renewal,
    evaluate_application,
    split_by_month,
)
from .exemptions import ExemptionAnswers, screen_exemptions
from .nc_2027_v1 import RULES as NC_2027_V1

__all__ = [
    "Evidence",
    "MonthResult",
    "RenewalResult",
    "evaluate_month",
    "evaluate_months",
    "evaluate_renewal",
    "evaluate_application",
    "split_by_month",
    "ExemptionAnswers",
    "screen_exemptions",
    "NC_2027_V1",
]
