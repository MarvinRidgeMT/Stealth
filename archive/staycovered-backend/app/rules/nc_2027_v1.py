"""North Carolina Medicaid work and community engagement rule table, version nc-2027-v1.

Source: NC Medicaid, "The Work and Community Engagement Requirement"
https://medicaid.ncdhhs.gov/beneficiaries/impact-hr-1-and-federal-changes-medicaid/nc-medicaid-work-and-community-engagement-requirements
and the NCDHHS grace-period announcement of Nov 25, 2026.

This table is data, not logic, so another state's rules can be dropped in as a
new file without touching the engine.
"""

from dataclasses import dataclass, field
from datetime import date


@dataclass(frozen=True)
class RuleTable:
    version: str
    state: str
    source_url: str
    hours_per_month: float
    income_per_month: float
    # Job search may count, but only for less than half of the monthly hours.
    job_search_max_share: float
    # Renewal look-back: meet the rule in `renewal_months_required` of the
    # previous `renewal_lookback_months` months (not necessarily in a row).
    renewal_lookback_months: int
    renewal_months_required: int
    # Applicants: this many months in a row before applying.
    application_consecutive_months: int
    seasonal_average_months: int
    grace_start: date
    grace_end: date
    effective_date: date
    activity_kinds: tuple[str, ...] = field(default_factory=tuple)
    income_kinds_counted: tuple[str, ...] = field(default_factory=tuple)
    income_kinds_excluded: tuple[str, ...] = field(default_factory=tuple)


RULES = RuleTable(
    version="nc-2027-v1",
    state="NC",
    source_url=(
        "https://medicaid.ncdhhs.gov/beneficiaries/impact-hr-1-and-federal-changes-medicaid/"
        "nc-medicaid-work-and-community-engagement-requirements"
    ),
    hours_per_month=80.0,
    income_per_month=580.0,
    job_search_max_share=0.5,
    renewal_lookback_months=6,
    renewal_months_required=3,
    application_consecutive_months=3,
    seasonal_average_months=6,
    grace_start=date(2027, 1, 1),
    grace_end=date(2027, 6, 30),
    effective_date=date(2027, 1, 1),
    activity_kinds=(
        "work",            # paid work or self-employment, including gig apps
        "in_kind_work",
        "volunteer",       # structured volunteering / community service
        "training",        # job training, internships
        "caregiving",      # unpaid family caregiving when no exemption applies
        "job_search",      # capped, see job_search_max_share
        "school",          # hours of class; half-time enrollment passes alone
    ),
    income_kinds_counted=(
        "earned",          # wages, gig payouts, self-employment
        "unemployment",
        "alimony",         # divorce finalized before 2019
        "rental",
        "investment",      # interest, dividends, capital gains
    ),
    income_kinds_excluded=(
        "child_support",
        "veterans_benefits",
        "workers_comp",
        "tanf",
        "snap",
        "gift",
        "inheritance",
    ),
)
