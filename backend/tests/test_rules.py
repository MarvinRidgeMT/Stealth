from datetime import date

import pytest

from app.rules import (
    Evidence,
    ExemptionAnswers,
    evaluate_application,
    evaluate_month,
    evaluate_months,
    evaluate_renewal,
    screen_exemptions,
    split_by_month,
)

JAN = "2027-01"


def work(start, end, hours=0.0, income=0.0, source="DoorDash", **kw):
    return Evidence(kind="work", period_start=start, period_end=end, hours=hours, income=income, source=source, **kw)


# --- month tests -----------------------------------------------------------

def test_exactly_80_hours_meets():
    r = evaluate_month(JAN, [work(date(2027, 1, 1), date(2027, 1, 31), hours=80)])
    assert r.status == "met" and r.passed_by == "hours"


def test_79_hours_is_partial_with_gap():
    r = evaluate_month(JAN, [work(date(2027, 1, 1), date(2027, 1, 31), hours=79)])
    assert r.status == "partial"
    assert r.hours_needed == 1


def test_income_alone_meets():
    r = evaluate_month(JAN, [work(date(2027, 1, 1), date(2027, 1, 31), hours=20, income=580)])
    assert r.status == "met" and r.passed_by == "income"


def test_hours_combine_across_activities():
    ev = [
        work(date(2027, 1, 1), date(2027, 1, 31), hours=60),
        Evidence(kind="volunteer", period_start=date(2027, 1, 10), period_end=date(2027, 1, 10), hours=20,
                 source="Loaves & Fishes"),
    ]
    r = evaluate_month(JAN, ev)
    assert r.status == "met" and r.qualifying_hours == 80


def test_job_search_capped_below_half():
    ev = [
        Evidence(kind="job_search", period_start=date(2027, 1, 1), period_end=date(2027, 1, 31), hours=60),
        work(date(2027, 1, 1), date(2027, 1, 31), hours=40),
    ]
    r = evaluate_month(JAN, ev)
    # 40 work + 39.99 job search = 79.99 -> not enough
    assert r.status == "partial"
    assert r.qualifying_hours == pytest.approx(79.99)


def test_excluded_income_does_not_count():
    ev = [
        Evidence(kind="income", period_start=date(2027, 1, 1), period_end=date(2027, 1, 31), income=700,
                 income_kind="child_support"),
    ]
    r = evaluate_month(JAN, ev)
    assert r.status == "none" or r.status == "partial"
    assert r.counted_income == 0
    assert any("does not count" in x for x in r.reasons)


def test_halftime_school_meets_alone():
    ev = [Evidence(kind="school", period_start=date(2027, 1, 1), period_end=date(2027, 5, 15),
                   halftime_school=True, source="CPCC")]
    r = evaluate_month(JAN, ev)
    assert r.status == "met" and r.passed_by == "school"


def test_non_qualifying_activity_ignored():
    ev = [Evidence(kind="hobby", period_start=date(2027, 1, 1), period_end=date(2027, 1, 31), hours=100)]
    r = evaluate_month(JAN, ev)
    assert r.qualifying_hours == 0
    assert r.status == "none"


def test_empty_month():
    r = evaluate_month(JAN, [])
    assert r.status == "none" and r.hours_needed == 80 and r.income_needed == 580


# --- proration ------------------------------------------------------------

def test_week_spanning_months_is_prorated_by_days():
    ev = work(date(2027, 1, 29), date(2027, 2, 4), hours=21, income=280)
    parts = dict(split_by_month(ev))
    assert parts["2027-01"].hours == pytest.approx(9)     # 3 of 7 days
    assert parts["2027-02"].hours == pytest.approx(12)    # 4 of 7 days
    assert parts["2027-01"].income + parts["2027-02"].income == pytest.approx(280)


def test_bad_period_raises():
    with pytest.raises(ValueError):
        split_by_month(work(date(2027, 2, 1), date(2027, 1, 1), hours=1))


# --- seasonal --------------------------------------------------------------

def test_seasonal_average_rescues_low_month():
    ev = [
        work(date(2026, 8, 1), date(2026, 8, 31), income=1500, source="Farm"),
        work(date(2026, 9, 1), date(2026, 9, 30), income=1500, source="Farm"),
        work(date(2026, 10, 1), date(2026, 10, 31), income=1500, source="Farm"),
        work(date(2027, 1, 1), date(2027, 1, 31), income=100, source="Farm"),
    ]
    plain = evaluate_months([JAN], ev)[0]
    seasonal = evaluate_months([JAN], ev, seasonal=True)[0]
    assert plain.status == "partial"
    assert seasonal.status == "met" and seasonal.passed_by == "seasonal_income"


# --- renewal / application -----------------------------------------------

def _met_month(y, m):
    import calendar
    last = calendar.monthrange(y, m)[1]
    return work(date(y, m, 1), date(y, m, last), hours=85)


def test_renewal_three_of_six_not_consecutive():
    ev = [_met_month(2027, 1), _met_month(2027, 3), _met_month(2027, 5)]
    result, months = evaluate_renewal(date(2027, 7, 15), ev, today=date(2027, 7, 1))
    assert result.window == ["2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06"]
    assert result.months_met == 3 and result.compliant
    assert not result.in_grace_period


def test_renewal_two_of_six_fails_outside_grace():
    ev = [_met_month(2027, 2), _met_month(2027, 4)]
    result, _ = evaluate_renewal(date(2027, 8, 1), ev, today=date(2027, 8, 1))
    assert not result.compliant and result.months_still_needed == 1


def test_renewal_in_grace_period_flagged():
    result, _ = evaluate_renewal(date(2027, 3, 1), [], today=date(2027, 1, 5))
    assert result.in_grace_period
    assert any("grace period" in r for r in result.reasons)


def test_application_needs_consecutive_months():
    ev = [_met_month(2027, 6), _met_month(2027, 8)]
    ok, months = evaluate_application(date(2027, 9, 10), ev)
    assert not ok
    ev.append(_met_month(2027, 7))
    ok, _ = evaluate_application(date(2027, 9, 10), ev)
    assert ok


# --- exemptions ------------------------------------------------------------

def test_parent_of_young_child_exempt():
    r = screen_exemptions(ExemptionAnswers(birth_date=date(1985, 4, 2), cares_for_child_under_14=True),
                          on=date(2027, 1, 2))
    assert not r.subject_to_rule
    assert r.exemptions[0].code == "child_u14"


def test_age_outside_range():
    r = screen_exemptions(ExemptionAnswers(birth_date=date(1960, 1, 1)), on=date(2027, 1, 2))
    assert not r.subject_to_rule


def test_short_term_exception_still_subject():
    r = screen_exemptions(ExemptionAnswers(birth_date=date(1990, 1, 1), inpatient_last_3mo=True),
                          on=date(2027, 1, 2))
    assert r.subject_to_rule and r.exemptions[0].short_term


def test_no_exemption():
    r = screen_exemptions(ExemptionAnswers(birth_date=date(1985, 1, 1)), on=date(2027, 1, 2))
    assert r.subject_to_rule and not r.exemptions
