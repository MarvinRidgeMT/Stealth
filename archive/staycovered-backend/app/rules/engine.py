"""Compliance engine: evidence -> per-month status -> renewal / application verdict.

Every result carries a list of plain-language `reasons` so the UI and the
renewal packet can explain exactly why a month passed or fell short.
"""

from __future__ import annotations

import calendar
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Iterable, Literal

from .nc_2027_v1 import RULES, RuleTable

Status = Literal["met", "partial", "none"]


@dataclass(frozen=True)
class Evidence:
    """One confirmed piece of proof. Only confirmed evidence reaches the engine."""

    kind: str                     # an activity kind, or "income"
    period_start: date
    period_end: date              # inclusive
    hours: float = 0.0
    income: float = 0.0
    income_kind: str = "earned"
    source: str = ""              # e.g. "DoorDash", "Harris Teeter", "Loaves & Fishes"
    halftime_school: bool = False  # enrollment proof for at least half-time
    id: str | None = None

    def days(self) -> int:
        return (self.period_end - self.period_start).days + 1


@dataclass
class MonthResult:
    month: str                    # "2027-01"
    status: Status
    qualifying_hours: float
    counted_income: float
    hours_by_kind: dict[str, float]
    hours_needed: float
    income_needed: float
    passed_by: str | None         # "hours" | "income" | "school" | None
    reasons: list[str] = field(default_factory=list)
    evidence_ids: list[str] = field(default_factory=list)
    rule_version: str = RULES.version


@dataclass
class RenewalResult:
    renewal_date: date
    window: list[str]             # months checked, oldest first
    months_met: int
    months_required: int
    compliant: bool
    in_grace_period: bool
    months_still_needed: int
    reasons: list[str] = field(default_factory=list)
    rule_version: str = RULES.version


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def month_key(d: date) -> str:
    return f"{d.year:04d}-{d.month:02d}"


def month_bounds(key: str) -> tuple[date, date]:
    y, m = (int(p) for p in key.split("-"))
    last = calendar.monthrange(y, m)[1]
    return date(y, m, 1), date(y, m, last)


def add_months(key: str, n: int) -> str:
    y, m = (int(p) for p in key.split("-"))
    idx = y * 12 + (m - 1) + n
    return f"{idx // 12:04d}-{idx % 12 + 1:02d}"


def split_by_month(ev: Evidence) -> list[tuple[str, Evidence]]:
    """Split evidence that spans months, prorating hours and income by days.

    A DoorDash week of Jan 29 - Feb 4 with 21 hours puts 9 hours in January
    (3 of 7 days) and 12 in February.
    """
    if ev.period_end < ev.period_start:
        raise ValueError("period_end is before period_start")
    total_days = ev.days()
    parts: list[tuple[str, Evidence]] = []
    cursor = ev.period_start
    while cursor <= ev.period_end:
        key = month_key(cursor)
        _, last = month_bounds(key)
        seg_end = min(last, ev.period_end)
        seg_days = (seg_end - cursor).days + 1
        share = seg_days / total_days
        parts.append(
            (
                key,
                Evidence(
                    kind=ev.kind,
                    period_start=cursor,
                    period_end=seg_end,
                    hours=round(ev.hours * share, 2),
                    income=round(ev.income * share, 2),
                    income_kind=ev.income_kind,
                    source=ev.source,
                    halftime_school=ev.halftime_school,
                    id=ev.id,
                ),
            )
        )
        cursor = seg_end + timedelta(days=1)
    return parts


# ---------------------------------------------------------------------------
# Month evaluation
# ---------------------------------------------------------------------------

def evaluate_month(
    key: str,
    evidence: Iterable[Evidence],
    rules: RuleTable = RULES,
) -> MonthResult:
    """Evaluate one month. `evidence` may include items outside the month;
    they are split and only the in-month share counts."""
    hours_by_kind: dict[str, float] = {}
    income = 0.0
    excluded_income = 0.0
    school = False
    ids: list[str] = []
    reasons: list[str] = []

    for ev in evidence:
        for k, part in split_by_month(ev):
            if k != key:
                continue
            if part.id and part.id not in ids:
                ids.append(part.id)
            if part.halftime_school:
                school = True
            if part.hours:
                if part.kind not in rules.activity_kinds:
                    reasons.append(f"Ignored {part.hours:g} h of '{part.kind}': not a qualifying activity.")
                else:
                    hours_by_kind[part.kind] = hours_by_kind.get(part.kind, 0.0) + part.hours
            if part.income:
                if part.income_kind in rules.income_kinds_counted:
                    income += part.income
                else:
                    excluded_income += part.income

    job_cap = rules.hours_per_month * rules.job_search_max_share
    raw_job = hours_by_kind.get("job_search", 0.0)
    # "Less than half": cap just under the limit.
    counted_job = min(raw_job, job_cap - 0.01) if raw_job >= job_cap else raw_job
    if raw_job >= job_cap:
        reasons.append(
            f"Job search counts for less than half of {rules.hours_per_month:g} h, "
            f"so {raw_job:g} h was capped at {counted_job:.2f} h."
        )

    qualifying = round(sum(v for k, v in hours_by_kind.items() if k != "job_search") + counted_job, 2)
    income = round(income, 2)
    if excluded_income:
        reasons.append(f"${excluded_income:,.2f} of income does not count (e.g. child support, SNAP, gifts).")

    passed_by: str | None = None
    if school:
        passed_by = "school"
        reasons.insert(0, "Enrolled at least half-time in school, which meets the rule on its own.")
    elif qualifying >= rules.hours_per_month:
        passed_by = "hours"
        reasons.insert(0, f"{qualifying:g} qualifying hours (needs {rules.hours_per_month:g}).")
    elif income >= rules.income_per_month:
        passed_by = "income"
        reasons.insert(0, f"${income:,.2f} counted income (needs ${rules.income_per_month:,.0f}).")

    hours_needed = max(0.0, round(rules.hours_per_month - qualifying, 2))
    income_needed = max(0.0, round(rules.income_per_month - income, 2))

    if passed_by:
        status: Status = "met"
        hours_needed = income_needed = 0.0
    elif qualifying > 0 or income > 0:
        status = "partial"
        reasons.insert(
            0,
            f"Short: {hours_needed:g} more hours OR ${income_needed:,.2f} more counted income "
            f"(have {qualifying:g} h, ${income:,.2f}).",
        )
    else:
        status = "none"
        reasons.insert(0, "No proof saved for this month yet.")

    return MonthResult(
        month=key,
        status=status,
        qualifying_hours=qualifying,
        counted_income=income,
        hours_by_kind={k: round(v, 2) for k, v in hours_by_kind.items()},
        hours_needed=hours_needed,
        income_needed=income_needed,
        passed_by=passed_by,
        reasons=reasons,
        evidence_ids=ids,
        rule_version=rules.version,
    )


def evaluate_months(
    keys: list[str],
    evidence: Iterable[Evidence],
    rules: RuleTable = RULES,
    seasonal: bool = False,
) -> list[MonthResult]:
    """Evaluate several months. With `seasonal`, income is averaged over the
    rule's seasonal window ending at each month (NC: 6 months)."""
    evidence = list(evidence)
    results = [evaluate_month(k, evidence, rules) for k in keys]
    if not seasonal:
        return results

    out: list[MonthResult] = []
    for r in results:
        window = [add_months(r.month, -i) for i in range(rules.seasonal_average_months)]
        incomes = [evaluate_month(k, evidence, rules).counted_income for k in window]
        avg = round(sum(incomes) / len(incomes), 2)
        if r.status != "met" and avg >= rules.income_per_month:
            r.status = "met"
            r.passed_by = "seasonal_income"
            r.hours_needed = r.income_needed = 0.0
            r.reasons = [
                f"Seasonal worker: ${avg:,.2f} average monthly income over "
                f"{rules.seasonal_average_months} months (needs ${rules.income_per_month:,.0f})."
            ]
        out.append(r)
    return out


# ---------------------------------------------------------------------------
# Renewal and application
# ---------------------------------------------------------------------------

def renewal_window(renewal_date: date, rules: RuleTable = RULES) -> list[str]:
    """The `lookback` full months before the renewal month, oldest first."""
    current = month_key(renewal_date)
    return [add_months(current, -i) for i in range(rules.renewal_lookback_months, 0, -1)]


def evaluate_renewal(
    renewal_date: date,
    evidence: Iterable[Evidence],
    rules: RuleTable = RULES,
    seasonal: bool = False,
    today: date | None = None,
) -> tuple[RenewalResult, list[MonthResult]]:
    window = renewal_window(renewal_date, rules)
    months = evaluate_months(window, evidence, rules, seasonal=seasonal)
    met = sum(1 for m in months if m.status == "met")
    needed = rules.renewal_months_required
    in_grace = rules.grace_start <= renewal_date <= rules.grace_end
    compliant = met >= needed

    # Months in the window that haven't happened yet can still be filled.
    today = today or date.today()
    future = [m for m in months if month_bounds(m.month)[1] >= today]
    still = max(0, needed - met)

    reasons = [f"Met the rule in {met} of the last {len(window)} months (needs {needed})."]
    if in_grace:
        reasons.append(
            f"Renewal falls in NC's grace period ({rules.grace_start:%b %-d} - {rules.grace_end:%b %-d, %Y}): "
            "coverage can't end for this rule, but keep building proof."
        )
    if not compliant:
        if len(future) >= still:
            reasons.append(f"Still possible: meet the rule in {still} more month(s) before renewal.")
        else:
            reasons.append(
                "Not enough months left in the window. Check exemptions, gather missing proof, "
                "or call the NC Medicaid Ombudsman at 1-877-201-3750."
            )

    return (
        RenewalResult(
            renewal_date=renewal_date,
            window=window,
            months_met=met,
            months_required=needed,
            compliant=compliant,
            in_grace_period=in_grace,
            months_still_needed=still,
            reasons=reasons,
            rule_version=rules.version,
        ),
        months,
    )


def evaluate_application(
    apply_date: date,
    evidence: Iterable[Evidence],
    rules: RuleTable = RULES,
) -> tuple[bool, list[MonthResult]]:
    """Applicants must meet the rule in the N months in a row before applying."""
    current = month_key(apply_date)
    keys = [add_months(current, -i) for i in range(rules.application_consecutive_months, 0, -1)]
    months = evaluate_months(keys, evidence, rules)
    return all(m.status == "met" for m in months), months
