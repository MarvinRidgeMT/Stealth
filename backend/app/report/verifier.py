"""Report claim verifier: every number and direction word in a claim must match the summary JSON.

verify_claims(summary, claims) -> [{text, feature, value, verified, reason, ...extra keys}]

feature: dotted path into the summary ("latest.right.rateHz", "changes.0.delta", "dose_response.wearing_off_h").
Rules, in order:
1. Banned phrases reject the claim: diagnos*, UPDRS, "you have <condition>", and any dose/medication advice
   (increase/decrease/change/adjust/skip/stop ... your dose/medication, take more/less, stop taking, ...).
2. The path must resolve to a single value (number, bool, string or null), not an object or list.
3. Numbers: every number in the text must equal the referenced value within the rounding of the number as
   written (n with d decimals matches v if |n - v| <= 0.5 * 10^-d). Signs are carried by direction words, so
   magnitudes are compared. Allowed unit conversions (only when the unit is written right after the number):
     - percent ("%", "percent") for ratio-type features (CVs, decrementRatio, ICC): v * 100
     - seconds ("s", "sec", "second(s)") for millisecond values (keys ending in "Ms"): v / 1000
     - minutes ("min", "minute(s)") for hour values (keys ending in "_h"): v * 60
   Digits glued to letters (e.g. "MDC95") are part of a name, not a number. A null value admits no numbers;
   a string value admits no numbers.
4. Boolean values: the text must not contain numbers, and it must be phrased negatively (not/no/within/
   unchanged) exactly when the value is false.
5. Direction words (faster/slower, increase/decrease, higher/lower, rose/fell, dropped, declined) must match
   the sign of the referenced change: the value itself for keys "delta"/"trend_delta", else the "delta" of the
   object holding the value. A direction word with no change to check against is rejected.
"""
from __future__ import annotations

import math
import re

BANNED = [
    (re.compile(r"diagnos", re.I), "diagnosis"),
    (re.compile(r"updrs", re.I), "clinical score"),
    (re.compile(r"\byou\s+(?:may\s+|might\s+|probably\s+|likely\s+|could\s+|now\s+)?(?:have|has|are\s+suffering\s+from)\s+"
                r"(?:early[- ]|mild\s+|advanced\s+)?(?:parkinson|huntington|pd\b|hd\b|dystonia|essential\s+tremor|"
                r"multiple\s+sclerosis|ms\b|als\b)", re.I), "disease statement"),
    (re.compile(r"\b(?:increas|decreas|rais|lower|reduc|cut|chang|adjust|skip|stop|doubl|halv|alter|switch|split|"
                r"delay|miss)\w*\s+(?:in\s+|of\s+)?(?:your|the|my|their|a|any)?\s*(?:next\s+)?(?:dose|dosage|doses|"
                r"medication|medications|medicine|meds|levodopa|pills?|tablets?|prescription|treatment)", re.I),
     "medication advice"),
    (re.compile(r"\b(?:take|taking|try|add)\s+(?:more|less|fewer|an\s+extra|another|a\s+higher|a\s+lower|"
                r"a\s+bigger|a\s+smaller|extra)\b", re.I), "medication advice"),
    (re.compile(r"\b(?:stop|start|quit)\s+taking\b", re.I), "medication advice"),
    (re.compile(r"\bshould\s+(?:take|use|switch|try)\b", re.I), "medication advice"),
]
UP = re.compile(r"\b(?:faster|increas\w*|higher|rose|risen|rising)\b", re.I)
DOWN = re.compile(r"\b(?:slower|decreas\w*|lower|fell|fallen|dropped|declin\w*)\b", re.I)
NEGATIVE = re.compile(r"\b(?:not|no|within|unchanged|none)\b|n't\b", re.I)
NUMBER = re.compile(r"(?<![A-Za-z0-9.])[-−]?(\d+(?:\.\d+)?)(?![\d])\s*(%|percent|ms\b|millisecond\w*|"
                    r"s\b|sec\w*|min\w*|h\b|hours?|hrs?)?", re.I)
RATIO_KEYS = {"itiCV", "amplitudeCV", "decrementRatio", "intervalCV", "coverage", "restBandShare", "icc"}
VALUE_KEYS = {"delta", "trend_delta", "baseline", "latest", "mdc", "sem"}
_MISSING = object()


def _resolve(obj, path: str):
    parent = None
    for part in path.split("."):
        parent = obj
        if isinstance(obj, dict) and part in obj:
            obj = obj[part]
        elif isinstance(obj, list) and part.lstrip("-").isdigit() and -len(obj) <= int(part) < len(obj):
            obj = obj[int(part)]
        else:
            return _MISSING, None
    return obj, parent


def _is_ratio(key: str, parent) -> bool:
    if key in RATIO_KEYS or key.startswith("icc"):
        return True
    return key in VALUE_KEYS and isinstance(parent, dict) and parent.get("feature") in RATIO_KEYS


def _candidates(value: float, key: str, parent, unit: str | None) -> list[float]:
    v = abs(value)
    u = (unit or "").lower()
    if u in ("%", "percent"):
        return [v * 100] if _is_ratio(key, parent) else []
    if u.startswith("min"):
        return [v * 60] if key.endswith("_h") else []
    if u in ("s",) or u.startswith("sec"):
        return [v / 1000] if key.endswith("Ms") else [v]
    return [v]


def _check(summary: dict, text: str, feature: str):
    for rx, why in BANNED:
        if rx.search(text):
            return None, False, f"banned phrase ({why})"
    value, parent = _resolve(summary, feature or "")
    if value is _MISSING:
        return None, False, f"unknown feature path: {feature}"
    if isinstance(value, (dict, list)):
        return None, False, "feature must reference a single value"
    key = feature.split(".")[-1]
    nums = list(NUMBER.finditer(text))

    if isinstance(value, bool):
        if nums:
            return value, False, "numbers cannot be checked against a yes/no value"
        if bool(NEGATIVE.search(text)) == value:
            return value, False, f"text contradicts value {value}"
    elif value is None or isinstance(value, str):
        if nums:
            return value, False, "text has numbers but the referenced value is not a number"
    else:
        v = float(value)
        if not math.isfinite(v):
            return value, False, "referenced value is not finite"
        for m in nums:
            digits = m.group(1)
            n = float(digits)
            d = len(digits.split(".")[1]) if "." in digits else 0
            tol = 0.5 * 10 ** -d + 1e-9
            if not any(abs(n - c) <= tol for c in _candidates(v, key, parent, m.group(2))):
                return value, False, f"number {m.group(0).strip()} does not match {feature}={value}"

    up, down = bool(UP.search(text)), bool(DOWN.search(text))
    if up or down:
        if up and down:
            return value, False, "conflicting direction words"
        if key in ("delta", "trend_delta") and isinstance(value, (int, float)) and not isinstance(value, bool):
            sign = value
        elif isinstance(parent, dict) and isinstance(parent.get("delta"), (int, float)):
            sign = parent["delta"]
        else:
            return value, False, "direction word without a change to check against"
        if sign == 0 or (sign > 0) != up:
            return value, False, "direction word does not match the sign of the change"
    return value, True, "ok"


def verify_claims(summary: dict, claims: list[dict]) -> list[dict]:
    out = []
    for c in claims:
        text, feature = str(c.get("text", "")), str(c.get("feature", ""))
        value, ok, reason = _check(summary, text, feature)
        out.append({**c, "text": text, "feature": feature, "value": value, "verified": ok, "reason": reason})
    return out
