"""Exemption screener for NC Medicaid expansion work rules (nc-2027-v1).

Returns which exemptions *may* apply and what proof to keep. It is a guide,
not a determination: only the county DSS decides.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date


@dataclass
class ExemptionAnswers:
    birth_date: date | None = None
    on_expansion: bool = True
    cares_for_child_under_14: bool = False
    cares_for_person_with_disability: bool = False
    pregnant_or_postpartum_12mo: bool = False
    medicare_eligible: bool = False
    gets_ssi_or_ssdi: bool = False
    veteran_100_disabled: bool = False
    meets_snap_work_rules: bool = False
    meets_work_first_rules: bool = False
    foster_youth_under_26: bool = False
    american_indian_alaska_native: bool = False
    released_from_incarceration_3mo: bool = False
    in_substance_use_treatment: bool = False
    has_disability_or_condition: bool = False
    inpatient_last_3mo: bool = False
    county_disaster_or_high_unemployment: bool = False


@dataclass
class Exemption:
    code: str
    label: str
    proof: str
    short_term: bool = False


@dataclass
class ScreenResult:
    subject_to_rule: bool
    exemptions: list[Exemption] = field(default_factory=list)
    message: str = ""


_CATALOG: list[tuple[str, str, str, str, bool]] = [
    ("cares_for_child_under_14", "child_u14", "Parent or caretaker of a child under 14",
     "Child's birth certificate or school record showing they live with you", False),
    ("cares_for_person_with_disability", "caretaker_disability", "Caretaker of a person with a disability",
     "Note from the person's doctor or benefits letter, plus proof you care for them", False),
    ("pregnant_or_postpartum_12mo", "pregnancy", "Pregnant, or pregnant in the last 12 months",
     "Note from your doctor or clinic with dates", False),
    ("medicare_eligible", "medicare", "Eligible for Medicare", "Medicare card or letter", False),
    ("gets_ssi_or_ssdi", "ssi_ssdi", "Receive SSI or SSDI", "SSA award letter", False),
    ("veteran_100_disabled", "vet_100", "Veteran rated 100% disabled", "VA rating letter", False),
    ("meets_snap_work_rules", "snap", "Meeting SNAP (FNS) work rules", "Your SNAP approval or work-rule letter", False),
    ("meets_work_first_rules", "work_first", "Meeting Work First (TANF) rules", "Work First letter", False),
    ("foster_youth_under_26", "foster", "Current or former foster youth under 26", "Foster care letter from DSS", False),
    ("american_indian_alaska_native", "aian", "American Indian, Alaska Native, or IHS-eligible",
     "Tribal enrollment card or IHS eligibility letter", False),
    ("released_from_incarceration_3mo", "reentry", "Released from jail or prison in the last 3 months",
     "Release papers with the date", False),
    ("in_substance_use_treatment", "sud_treatment", "In drug or alcohol treatment",
     "Letter from your treatment program", False),
    ("has_disability_or_condition", "medically_frail",
     "Disability or serious condition that limits work (NC is still defining this)",
     "Doctor's note describing how it limits work", False),
    ("inpatient_last_3mo", "inpatient", "Hospital or nursing facility stay in the last 3 months (short-term)",
     "Discharge papers", True),
    ("county_disaster_or_high_unemployment", "county",
     "Your county has a declared emergency or high unemployment (short-term)",
     "Nothing to upload; DSS checks this", True),
]


def _age(birth: date, on: date) -> int:
    return on.year - birth.year - ((on.month, on.day) < (birth.month, birth.day))


def screen_exemptions(a: ExemptionAnswers, on: date | None = None) -> ScreenResult:
    on = on or date.today()
    if not a.on_expansion:
        return ScreenResult(False, [], "The work rule only applies to NC Medicaid expansion coverage.")
    if a.birth_date is not None:
        age = _age(a.birth_date, on)
        if age < 19 or age > 64:
            return ScreenResult(
                False,
                [Exemption("age", f"Age {age}: the rule covers ages 19-64", "Nothing extra; DSS has your birth date")],
                "You're outside the 19-64 age range, so the rule doesn't apply.",
            )

    found = [
        Exemption(code, label, proof, short)
        for attr, code, label, proof, short in _CATALOG
        if getattr(a, attr)
    ]
    lasting = [e for e in found if not e.short_term]
    if lasting:
        msg = "You may be exempt. Save the proof listed below and report the exemption to DSS."
        return ScreenResult(False, found, msg)
    if found:
        msg = "A short-term exception may cover recent months, but plan to meet the rule after it ends."
        return ScreenResult(True, found, msg)
    return ScreenResult(
        True, [], "The rule likely applies to you. StayCovered will track your hours and income each month."
    )
