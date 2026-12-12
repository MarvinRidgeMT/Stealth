"""Report claim verifier: every number and direction word in a claim must match the summary JSON.

verify_claims(summary, claims) -> [{text, feature, value, verified, reason, ...extra keys}]

feature: dotted path into the summary ("latest.right.rateHz", "changes.0.delta", "dose_response.wearing_off_h").
Rules, in order:
1. Banned phrases reject the claim (review R3): diagnos*, UPDRS/Hoehn-Yahr/stage/severity, prognosis/progress*,
   any disease name, interpretation words (suggests/indicates/consistent with/sign of/symptom), "you should",
   and any medication word (dose/medication/levodopa/pill/tablet/...) together with an advice, amount or timing
   word (take/skip/adjust/change/increase/decrease/delay/move/earlier/later/more/less/consider/talk/timing/...).
   Hyphenated compounds ("post-dose", "dose-response") are descriptive and do not count as medication words.
   Fail closed (review N2): also rejected are interpretive/evaluative framing (normal/abnormal, healthy, typical,
   looks like, concerning, weak/strong, condition, PD/HD, treatment/therapy, ...), any named medicine or medicine
   noun (pill, tablet, medication, levodopa, carbidopa, ...), a bare "dose" with any timing or meal word
   (before/after/morning/breakfast/taken/hours/...; write "post-dose"), and referrals (doctor, neurologist, tell).
2. The path must resolve to a single value (number, bool, string or null), not an object or list.
3. Numbers: every number in the text must equal the referenced value within the rounding of the number as
   written (n with d decimals matches v if |n - v| <= 0.5 * 10^-d). Magnitudes are compared; a written sign
   (+/-) must also match the sign of the value (review R7). Number words one..twenty (optionally "and a half")
   are parsed and checked the same way; multipliers/fractions in words (twice, half, double, triple) are
   rejected. Allowed unit conversions (only when the unit is written right after the number):
     - percent ("%", "percent") for ratio-type features (CVs, decrementRatio, ICC): v * 100
     - seconds ("s", "sec", "second(s)") for millisecond values (keys ending in "Ms"): v / 1000
     - minutes ("min", "minute(s)") for hour values (keys ending in "_h"): v * 60
   Digits glued to letters (e.g. "MDC95") and hyphenated number words ("two-week") are names, not numbers.
   A null value admits no numbers; a string value admits no numbers.
4. Boolean values: the text must not contain numbers, and it must be phrased negatively (not/no/within/
   unchanged) exactly when the value is false.
5. Direction words must match the referenced change: the value itself for keys "delta"/"trend_delta", else the
   "delta" of the object holding the value. Neutral words (faster/slower, increase/decrease, higher/lower,
   rose/fell, went up/down, dropped, declined) follow the sign; valued words (improved/better/gained,
   worse/worsened/deteriorated) follow sign x POLARITY of the change's feature. A direction word with no change
   to check against, or a valued word for a feature with no known polarity, is rejected.
6. Fail closed on wording the rules above cannot check (review N2): any direction or no-change word in a claim
   that also contains a negation (not/no/never/n't/neither/nor/without) is rejected; comparative or evaluative
   words outside the lexicon (quicker, stronger, steadier, more/less X, -est superlatives, X-er than, good/bad)
   are rejected; larger/bigger/smaller only for yes/no values; no-change words (same/stable/unchanged/steady)
   only when the referenced change rounds to 0.0. "and a half" after a number word is parsed (three and a half
   = 3.5); any other half/twice/double is a multiplier and is rejected.
"""
from __future__ import annotations

import math
import re

_MED = (r"(?:dose|doses|dosage|dosing|medication|medications|medicine|medicines|meds|levodopa|carbidopa|"
        r"sinemet|pills?|tablets?|prescription|drug|drugs|treatment)")
# Verbs/words that turn a medication mention into advice (amount, timing, start/stop, "talk to ... about").
_ADVICE = (r"(?:take|takes|taking|skip\w*|adjust\w*|chang(?:e|es|ing)|increas\w*|decreas\w*|rais\w*|"
           r"reduc\w*|cut|delay\w*|mov(?:e|ing)|shift\w*|split\w*|doubl\w*|halv\w*|stop\w*|"
           r"switch\w*|miss\w*|add\w*|consider\w*|should|must|need|try|talk\w*|ask\w*|discuss\w*|"
           r"earlier|later|sooner|more|less|fewer|extra|timing|retim\w*|resched\w*)")
# Timing and meal words (review N2): with a bare dose word they read as dosing advice.
_TIMING = (r"(?:before|after|earlier|later|sooner|when|time|times|timing|timed|morning|evening|night|nightly|bedtime|"
           r"noon|midday|daily|am|pm|o'clock|breakfast|lunch|dinner|supper|meals?|food|eat\w*|snack\w*|stomach|"
           r"protein|empty|full|taken|take|takes|taking|schedul\w*|hours?|h|minutes?|min|next|last|first|every|each)")
_DISEASE = r"(?:parkinson|huntington|disease|chorea|bradykinesi|dyskinesi|dystonia|essential\s+tremor)"
BANNED = [
    (re.compile(r"diagnos", re.I), "diagnosis"),
    (re.compile(r"updrs|hoehn|yahr|\bstage\b|severity|severe\b|mild\b", re.I), "clinical score or staging"),
    (re.compile(r"prognos|progress\w*", re.I), "prognosis or progression"),
    # any disease name: claims are about movement measurements only, never about a condition
    (re.compile(_DISEASE, re.I), "disease statement"),
    (re.compile(r"\b(?:suggest\w*|indicat\w*|consistent\s+with|sign\s+of|signs\s+of|symptom\w*|caused\s+by|"
                r"due\s+to\s+your\s+condition)\b", re.I), "clinical interpretation"),
    (re.compile(r"\byou\s+(?:may\s+|might\s+|probably\s+|likely\s+|could\s+|now\s+)?(?:have|has|are\s+suffering\s+from)\s+"
                r"(?:early[- ]|mild\s+|advanced\s+)?(?:pd\b|hd\b|ms\b|als\b|multiple\s+sclerosis)", re.I),
     "disease statement"),
    # medication advice: a medication word together with an advice/timing/amount word anywhere in the claim
    # (hyphenated compounds such as "post-dose" or "dose-response" are descriptive and do not count)
    (re.compile(rf"\b{_ADVICE}\b(?=.*(?<![-\w]){_MED}(?![-\w]))|(?<![-\w]){_MED}(?![-\w])(?=.*\b{_ADVICE}\b)",
                re.I | re.S), "medication advice"),
    (re.compile(rf"\b(?:lower|cut|start)\w*\s+(?:\w+\s+){{0,2}}{_MED}\b", re.I), "medication advice"),
    (re.compile(r"\b(?:take|taking|try|add)\s+(?:more|less|fewer|an\s+extra|another|a\s+higher|a\s+lower|"
                r"a\s+bigger|a\s+smaller|extra)\b", re.I), "medication advice"),
    (re.compile(r"\b(?:stop|start|quit)\s+taking\b", re.I), "medication advice"),
    (re.compile(r"\byou\s+should\b|\bshould\s+(?:take|use|switch|try|see|call)\b", re.I), "advice"),
    # review N2: fail closed on interpretive / medical framing. Claims describe measurements only.
    (re.compile(r"\b(?:abnormal\w*|normal\w*|healthy|unhealthy|typical\w*|atypical\w*|concerning|worr\w+|alarming|"
                r"looks?\s+like|look(?:s|ing)?\s+as\s+if|seems?\s+like|resembl\w*|typical\s+of|pd|hd|"
                r"condition\w*|illness\w*|disorder\w*|therap\w*|treat\w*|cure\w*|risk\w*|"
                r"weak\w*|strong\w*|impair\w*|deficit\w*|patholog\w*|clinical(?:ly)?\s+significant)\b", re.I),
     "clinical interpretation"),
    # named medicines and medicine nouns are never part of a measurement claim (hyphenated "post-dose" is fine)
    (re.compile(r"(?<![-\w])(?:pills?|tablets?|capsules?|medicines?|medications?|meds|levodopa|carbidopa|sinemet|"
                r"rytary|madopar|prescriptions?|drugs?|tetrabenazine|deutetrabenazine|valbenazine|agonists?)(?![-\w])",
                re.I), "medication"),
    # a bare "dose" together with any timing or meal word reads as dosing advice (use "post-dose" instead)
    (re.compile(rf"(?<![-\w])(?:doses?|dosage|dosing)(?![-\w])(?=.*\b{_TIMING}\b)|\b{_TIMING}\b(?=.*(?<![-\w])"
                rf"(?:doses?|dosage|dosing)(?![-\w]))", re.I | re.S), "medication timing"),
    # referrals and instructions are added by the app, never by a claim
    (re.compile(r"\b(?:doctor|neurolog\w*|physician|clinician|nurse|specialist|gp|tell|call|see\s+your|contact)\b",
                re.I), "advice"),
]
# Neutral direction words: sign of the change.
UP = re.compile(r"\b(?:faster|increas\w*|higher|rose|rises?|risen|rising|(?:go|goes|going|went|gone)\s+up|"
                r"grew|grow|grows|growing|grown|climb\w*|speed\w*\s+up|sped\s+up|rais\w*|boost\w*)\b", re.I)
DOWN = re.compile(r"\b(?:slower|decreas\w*|lower|lowered|fell|falls?|fallen|falling|drop\w*|declin\w*|"
                  r"(?:go|goes|going|went|gone)\s+down|slow\w*\s+down|shr[iau]nk\w*|reduc\w*|dip\w*|"
                  r"slip\w*|sank|sink\w*|sunk)\b", re.I)
# Valued direction words: sign of the change times the feature's polarity (+1 higher is better).
GOOD = re.compile(r"\b(?:improv\w*|better|gain\w*)\b", re.I)
BAD = re.compile(r"\b(?:worse\w*|worsen\w*|deteriorat\w*)\b", re.I)
POLARITY = {"rateHz": 1, "meanAmplitude": 1, "amplitudeCV": -1, "decrementRatio": 1, "itiCV": -1,
            "decrementSlopePct": 1, "hesitations": -1, "itiMeanMs": -1, "index": 1}
# Steady words claim "no change": allowed only when the referenced change rounds to zero (0.0).
STEADY = re.compile(r"\b(?:same|similar|stable|steady|unchanged|constant|flat|consistent|no\s+change)\b", re.I)
# Size comparisons against day-to-day variation: only for yes/no values (checked by the boolean rule below).
SIZE_CMP = re.compile(r"\b(?:larger|bigger|smaller)\b", re.I)
# Comparative / evaluative words outside the known lexicon cannot be checked: reject (review N2, fail closed).
KNOWN_CMP = {"faster", "slower", "higher", "lower", "larger", "bigger", "smaller", "better", "worse"}
UNKNOWN_CMP = re.compile(r"\b(?:quicker|quickest|speedier|stronger|weaker|steadier|shakier|smoother|rougher|"
                         r"clumsier|stiffer|looser|easier|harder|greater|lesser|fewer|more|less|most|least|best|worst|"
                         r"fastest|slowest|highest|lowest|largest|smallest|biggest|good|bad|poor\w*|great|fine|ok|"
                         r"okay|excellent|perfect|great|nice|positive|negative|encouraging|reassuring|promising|"
                         r"\w+ier|\w+iest|\w+est)\b|\b(\w+er)\s+than\b", re.I)
_NOT_CMP = {"interest", "test", "honest", "request", "suggest", "rest", "west",
            "rather", "other", "either", "neither", "whether", "after", "later", "never", "number", "over", "under",
            "order", "per", "ever", "together", "further", "other", "nest", "chest",
            "forest", "contest", "earnest", "modest", "harvest", "manifest", "digest", "invest", "arrest",
            "attest", "inquest", "retest", "pretest", "protest", "latest", "guest", "quest", "jest", "pest", "vest", "zest", "crest", "lest"}
# Fixed neutral phrases the template uses that would otherwise look like comparatives.
NEUTRAL_PHRASES = re.compile(r"\bmost\s+recent\b", re.I)
NEGATION = re.compile(r"\b(?:not|no|never|neither|nor|none|without|hardly|barely|nothing|nobody|cannot)\b|n't\b", re.I)
NEGATIVE = re.compile(r"\b(?:not|no|within|unchanged|none)\b|n't\b", re.I)
NUMBER = re.compile(r"(?<![A-Za-z0-9.])([-−+]?)(\d+(?:\.\d+)?)(?![\d])\s*(%|percent|ms\b|millisecond\w*|"
                    r"s\b|sec\w*|min\w*|h\b|hours?|hrs?)?", re.I)
_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
          "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"]
WORD_VALUE = {w: i for i, w in enumerate(_WORDS)}
# Hyphenated compounds ("two-week") are names of a window, like digits glued to letters ("MDC95").
NUMBER_WORD = re.compile(r"(?<![-\w])(" + "|".join(_WORDS) + r")(?![-\w])(\s+and\s+a\s+half)?", re.I)
# Multipliers and fractions cannot be checked against a single value: reject them.
VAGUE_NUMBER = re.compile(r"\b(?:half|halved|twice|double[ds]?|triple[ds]?|thrice|quarter|\w+fold)\b", re.I)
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
    # "three and a half" is a number word; any other half/twice/double is a multiplier and is rejected
    if VAGUE_NUMBER.search(NUMBER_WORD.sub(" ", text)):
        return None, False, "multipliers and fractions in words cannot be checked; write the measured value"
    nums = list(NUMBER.finditer(text))
    words = list(NUMBER_WORD.finditer(text))

    if isinstance(value, bool):
        if nums or words:
            return value, False, "numbers cannot be checked against a yes/no value"
        if bool(NEGATIVE.search(text)) == value:
            return value, False, f"text contradicts value {value}"
    elif value is None or isinstance(value, str):
        if nums or words:
            return value, False, "text has numbers but the referenced value is not a number"
    else:
        v = float(value)
        if not math.isfinite(v):
            return value, False, "referenced value is not finite"
        for m in nums:
            sign, digits = m.group(1), m.group(2)
            n = float(digits)
            d = len(digits.split(".")[1]) if "." in digits else 0
            tol = 0.5 * 10 ** -d + 1e-9
            if not any(abs(n - c) <= tol for c in _candidates(v, key, parent, m.group(3))):
                return value, False, f"number {m.group(0).strip()} does not match {feature}={value}"
            if sign and v != 0 and (sign == "+") != (v > 0):
                return value, False, f"sign of {m.group(0).strip()} does not match {feature}={value}"
        for w in words:
            n = WORD_VALUE[w.group(1).lower()] + (0.5 if w.group(2) else 0)
            if abs(n - abs(v)) > (0.05 if w.group(2) else 0.5) + 1e-9:
                return value, False, f"number word '{w.group(0)}' does not match {feature}={value}"

    for m in UNKNOWN_CMP.finditer(NEUTRAL_PHRASES.sub(" ", text)):
        w = (m.group(1) or m.group(0)).lower()
        if w in KNOWN_CMP or w in _NOT_CMP:
            continue
        return value, False, f"comparative or evaluative word '{m.group(0)}' cannot be checked"
    up, down = bool(UP.search(text)), bool(DOWN.search(text))
    good, bad = bool(GOOD.search(text)), bool(BAD.search(text))
    steady, size = bool(STEADY.search(text)), bool(SIZE_CMP.search(text))
    if size and not isinstance(value, bool):
        return value, False, "larger/smaller is only allowed for yes/no comparisons with day-to-day variation"
    if (up or down or good or bad or steady) and NEGATION.search(text):
        # "was not worse", "didn't slow down": negated direction words cannot be checked (fail closed)
        return value, False, "negated direction word"
    if steady:
        if up or down or good or bad:
            return value, False, "conflicting direction words"
        if key in ("delta", "trend_delta") and isinstance(value, (int, float)) and not isinstance(value, bool):
            ch = value
        elif isinstance(parent, dict) and isinstance(parent.get("delta"), (int, float)):
            ch = parent["delta"]
        else:
            return value, False, "no-change word without a change to check against"
        if round(abs(ch), 1) != 0:
            return value, False, "no-change word but the change is not zero"
    if up or down or good or bad:
        if (up and down) or (good and bad):
            return value, False, "conflicting direction words"
        if key in ("delta", "trend_delta") and isinstance(value, (int, float)) and not isinstance(value, bool):
            sign = value
        elif isinstance(parent, dict) and isinstance(parent.get("delta"), (int, float)):
            sign = parent["delta"]
        else:
            return value, False, "direction word without a change to check against"
        if sign == 0:
            return value, False, "direction word but the change is zero"
        if (up or down) and (sign > 0) != up:
            return value, False, "direction word does not match the sign of the change"
        if good or bad:
            pol = POLARITY.get(parent.get("feature")) if isinstance(parent, dict) else None
            if pol is None:
                return value, False, "better/worse word for a feature with no known polarity"
            if ((sign > 0) == (pol > 0)) != good:
                return value, False, "better/worse word does not match the change"
    return value, True, "ok"


def verify_claims(summary: dict, claims: list[dict]) -> list[dict]:
    out = []
    for c in claims:
        text, feature = str(c.get("text", "")), str(c.get("feature", ""))
        value, ok, reason = _check(summary, text, feature)
        out.append({**c, "text": text, "feature": feature, "value": value, "verified": ok, "reason": reason})
    return out
