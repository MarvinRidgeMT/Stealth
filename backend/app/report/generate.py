"""Verified report generation.

build_context(patient, summary, dose_response) -> the JSON the verifier (and the LLM) see. It holds no name.
build_report(ctx, llm=None):
  - Only POST /report/regenerate calls build_report (the LLM path); GET /report and report.pdf use
    cached_or_template(ctx), which never calls the LLM (review R11).
  - llm: callable(prompt:str) -> str. Defaults to Claude when ANTHROPIC_API_KEY is set and the `anthropic`
    package is installed. The model gets ONLY the context JSON and must return JSON claims tagged with a
    feature path. Claims are verified; on any failure we regenerate with the failure reasons (max 2 retries),
    then fall back to the deterministic template generator.
  - Summaries are composed ONLY from verified claims (prefixed "Synthetic demo data." for synthetic patients).
    The exact disclaimer is returned in `disclaimer` and must be rendered by every client.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import re

from ..schemas import DISCLAIMER, SYNTHETIC_LABEL
from .verifier import verify_claims

log = logging.getLogger("motorprint.report")
MODEL = "claude-sonnet-5-5"
MAX_RETRIES = 2
MIN_LLM_CLAIMS_PER_AUDIENCE = 3
AUDIENCES = ("patient", "clinician")

LABEL = {"rateHz": "tapping rate", "meanAmplitude": "mean tap amplitude", "amplitudeCV": "amplitude CV",
         "decrementRatio": "amplitude decrement ratio (last third / first third)", "itiCV": "inter-tap interval CV"}
UNIT = {"rateHz": "Hz", "meanAmplitude": "hand-scale units"}
PCT = {"amplitudeCV", "decrementRatio", "itiCV"}
PLAIN = {"meanAmplitude": "tap size", "amplitudeCV": "unevenness of tap size",
         "decrementRatio": "ability to keep tap size up", "itiCV": "unevenness of tap rhythm"}


def build_context(patient, summary: dict, dr: dict) -> dict:
    latest = {h: {k: v for k, v in f.items() if k != "session_id"} for h, f in summary.get("latest", {}).items()}
    series = [e for e in summary.get("index_series", []) if e.get("index") is not None]
    return {
        "patient": {"synthetic": bool(getattr(patient, "synthetic", False)),
                    "condition": getattr(patient, "condition", None)},
        "n_sessions": len(summary.get("index_series", [])),
        "baseline": summary.get("baseline", {}),
        "latest": latest,
        "mdc": summary.get("mdc", {}),
        "mdc_source": summary.get("mdc_source"),
        "changes": summary.get("changes", []),
        "dose_matching": summary.get("dose_matching") or {"method": "none"},
        "any_sustained_change": any(c.get("exceeds_mdc") for c in summary.get("changes", [])),
        "index_mdc": summary.get("index_mdc"),
        "latest_index": series[-1]["index"] if series else None,
        "dose_response": {k: dr.get(k) for k in ("time_to_on_h", "wearing_off_h", "peak_h")}
                         | {"n_points": len(dr.get("points", []))},
        # hours between the most recent logged dose and the latest check (null if no dose within 6 h):
        # lets readers see whether the latest check was likely taken in an ON or OFF period.
        "latest_hours_since_dose": next((p["hours_since_dose"] for p in dr.get("points", [])
                                         if series and p["session_id"] == series[-1]["session_id"]), None),
    }


# ---------------------------------------------------------------- template generator
def _fmt_change(c: dict, unit_word: str, pct: bool, decimals: int) -> tuple[str, bool]:
    mag = abs(c["delta"]) * (100 if pct else 1)
    if round(mag, decimals) == 0:
        return "", False
    word = "higher" if c["delta"] > 0 else "lower"
    return (f"{mag:.{decimals}f}{' percentage points' if pct else ' ' + unit_word} {word}"), True


def template_claims(ctx: dict) -> list[dict]:
    claims: list[dict] = []

    def add(aud, text, feature):
        claims.append({"audience": aud, "text": text, "feature": feature})

    latest, base, changes = ctx.get("latest", {}), ctx.get("baseline", {}), ctx.get("changes", [])
    hands = [h for h in ("right", "left", "unspecified") if h in latest]
    dr = ctx.get("dose_response", {})
    n = ctx.get("n_sessions", 0)

    if not hands:
        add("patient", "No movement checks have been recorded yet.", "latest_index")
        add("clinician", "No finger-tapping sessions recorded yet; no baseline is available.", "latest_index")
        return claims

    # ---- patient (plain language)
    h = hands[0]
    hw = "" if h == "unspecified" else f"{h} "
    add("patient", f"This report looks at {n} movement checks.", "n_sessions")
    L, B = latest[h], base.get(h, {})
    if "rateHz" in L:
        add("patient", f"In your most recent check, your {hw}hand tapped {L['rateHz']:.1f} times per second.",
            f"latest.{h}.rateHz")
    if "rateHz" in B:
        add("patient", f"When you started, your {hw}hand tapped {base[h]['rateHz']:.1f} times per second.",
            f"baseline.{h}.rateHz")
    matched = ctx.get("dose_matching", {}).get("method") == "on_window"
    if matched:
        add("patient", "To be fair, only checks from matching post-dose windows are compared.",
            "dose_matching.method")
    for i, c in enumerate(changes):
        if c["hand"] == h and c["feature"] == "rateHz":
            if round(abs(c["delta"]), 1) == 0:
                add("patient", "Your tapping speed is about the same as when you started.", f"changes.{i}.delta")
            else:
                add("patient", f"Your {hw}hand now taps {abs(c['delta']):.1f} times per second "
                               f"{'faster' if c['delta'] > 0 else 'slower'} than when you started.",
                    f"changes.{i}.delta")
            add("patient", "This change is larger than the usual day-to-day ups and downs, and it has lasted."
                if c["exceeds_mdc"] else "This change is not larger than the usual day-to-day ups and downs.",
                f"changes.{i}.exceeds_mdc")
    for i, c in enumerate(changes):
        if c["exceeds_mdc"] and c["feature"] in PLAIN and c["delta"] != 0:
            hand_w = "" if c["hand"] == "unspecified" else f"{c['hand']}-hand "
            add("patient", f"Your {hand_w}{PLAIN[c['feature']]} is now {'higher' if c['delta'] > 0 else 'lower'} "
                           f"than when you started, and this change has lasted.", f"changes.{i}.delta")
    if "decrementRatio" in L:
        add("patient", f"Near the end of a tapping test, your taps were {L['decrementRatio'] * 100:.0f}% "
                       f"as big as at the start.", f"latest.{h}.decrementRatio")
    if dr.get("time_to_on_h") is not None:
        add("patient", f"Your movement usually picks up about "
                       f"{dr['time_to_on_h'] * 60:.0f} minutes post-dose.", "dose_response.time_to_on_h")
    else:
        add("patient", "There are not enough checks yet to show how your movement varies post-dose.",
            "dose_response.time_to_on_h")
    if dr.get("wearing_off_h") is not None:
        add("patient", f"This effect usually fades about {dr['wearing_off_h']:.1f} hours post-dose.",
            "dose_response.wearing_off_h")

    # ---- clinician
    # no digits in prose other than the referenced value: the verifier reads every number
    src = {"test_retest": "SEM from this patient's test-retest ICC", "test_retest_pooled": "SEM from pooled test-retest ICC",
           "placeholder": "placeholder SEM pending test-retest data"}.get(ctx.get("mdc_source"), "unknown SEM source")
    for hand in hands:
        L, B = latest[hand], base.get(hand, {})
        if "rateHz" in L:
            add("clinician", f"Latest {hand}-hand tapping rate: {L['rateHz']:.2f} Hz.", f"latest.{hand}.rateHz")
        if "rateHz" in B:
            add("clinician", f"Baseline {hand}-hand tapping rate (mean of first full sessions): "
                             f"{B['rateHz']:.2f} Hz.", f"baseline.{hand}.rateHz")
        if "itiCV" in L:
            add("clinician", f"Latest {hand}-hand inter-tap interval CV: {L['itiCV'] * 100:.1f}%.",
                f"latest.{hand}.itiCV")
    if "rateHz" in ctx.get("mdc", {}):
        add("clinician", f"MDC95 for tapping rate: {ctx['mdc']['rateHz']:.2f} Hz ({src}).", "mdc.rateHz")
    if matched:
        add("clinician", "Flags are dose-phase matched: baseline and follow-up checks are compared only "
                         "within matching post-dose windows (ON period).", "dose_matching.method")
        add("clinician", f"Matched window starts at {ctx['dose_matching']['window_h'][0]:.1f} h post-dose.", "dose_matching.window_h.0")
        add("clinician", f"Matched window ends at {ctx['dose_matching']['window_h'][1]:.1f} h post-dose.", "dose_matching.window_h.1")
        add("clinician", f"Matched follow-up checks used for change flags: {ctx['dose_matching']['n_latest']}.",
            "dose_matching.n_latest")
    flagged = [(i, c) for i, c in enumerate(changes) if c["exceeds_mdc"]]
    for i, c in flagged:
        f = c["feature"]
        mag, ok = _fmt_change(c, UNIT.get(f, "units"), f in PCT, 1 if f in PCT else 2)
        if ok:
            when = " at a matched post-dose time" if matched else ""
            add("clinician", f"{c['hand'].capitalize()}-hand {LABEL[f]}: {mag} than baseline{when}; exceeds MDC95 "
                             f"and is sustained on the robust two-week trend.", f"changes.{i}.delta")
    if not flagged:
        add("clinician", "No feature change exceeds MDC95 with a sustained trend.", "any_sustained_change")
        ctx.setdefault("any_sustained_change", False)
    if ctx.get("latest_hours_since_dose") is not None:
        add("clinician", f"Latest check was recorded {ctx['latest_hours_since_dose']:.1f} h post-dose.", "latest_hours_since_dose")
    if dr.get("time_to_on_h") is not None:
        add("clinician", f"Estimated time to ON (LOWESS fit crosses OFF level + index MDC95): "
                         f"{dr['time_to_on_h']:.1f} h post-dose.", "dose_response.time_to_on_h")
    if dr.get("wearing_off_h") is not None:
        add("clinician", f"Estimated wearing-off: {dr['wearing_off_h']:.1f} h post-dose.", "dose_response.wearing_off_h")
    if dr.get("time_to_on_h") is None and dr.get("wearing_off_h") is None:
        add("clinician", "Dose-response timing not determinable from current data.", "dose_response.time_to_on_h")
    return claims


# ---------------------------------------------------------------- LLM generator
SYSTEM = (
    "You write short movement-measurement summaries for MotorPrint. You receive ONLY a JSON summary of "
    "finger-tapping features. Rules: never diagnose, never name a disease the person has, never mention "
    "clinical rating scales or scores, never give medication or dose advice. Every claim must reference exactly "
    "one value in the JSON by a dotted path (e.g. latest.right.rateHz, changes.0.delta, "
    "dose_response.wearing_off_h); every number in the claim must be that value (rounded), percent only for "
    "ratios, minutes only for *_h values. Use faster/slower/higher/lower only for change values and match the "
    "sign; better/worse/improved only for change values, matching the feature's polarity. Never mention a "
    "disease, stage, symptom, progression or prognosis, and never mention dose amount or timing in advice form. "
    "Write numbers as digits, never as words or multipliers (no 'twice', 'half'). "
    "Write numbers only for the referenced value (no counts of days, no other figures). Patient claims: "
    "plain language, grade 6 reading level. Clinician claims: concise, technical. "
    "Exactly one number per claim. Forbidden words (claims using them are rejected): suggest, indicate, "
    "consistent with, sign of, symptom, normal, typical, significant, clinical, decline in function, weak, "
    "impaired, risk, condition, treatment, therapy, doctor, clinician, neurologist, tell, call, contact, should, "
    "pill, medication, medicine, levodopa, drug. Never write the bare word dose/doses/dosing; for *_h values "
    "write 'N hours post-dose' only. Words like steady, stable, unchanged or same only when the change value is 0. "
    "Return ONLY JSON: "
    '{"claims":[{"audience":"patient"|"clinician","text":"...","feature":"path"}]} with 5-8 claims per audience.'
)


def anthropic_llm():
    if not os.environ.get("ANTHROPIC_API_KEY"):
        return None
    try:
        import anthropic
    except ImportError:
        return None
    client = anthropic.Anthropic(timeout=40.0, max_retries=1)

    def call(prompt: str) -> str:
        # Sonnet 5.5 thinks by default and the thinking ate the 2000-token budget, truncating the JSON
        # (verified live on Anish's machine 06:30 EST). "between_tools" turns pre-answer thinking off on this model.
        msg = client.messages.create(model=MODEL, max_tokens=4000, system=SYSTEM,
                                     thinking={"type": "between_tools"},
                                     messages=[{"role": "user", "content": prompt}])
        return "".join(getattr(b, "text", "") for b in msg.content)
    return call


def _parse(raw: str) -> list[dict]:
    """Accepts plain JSON, JSON inside ```json fences, or JSON surrounded by prose."""
    text = raw.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fence:
        text = fence.group(1).strip()
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start == -1 or end <= start:
            raise
        data = json.loads(text[start:end + 1])
    claims = data.get("claims", []) if isinstance(data, dict) else []
    return [{"audience": c.get("audience") if c.get("audience") in AUDIENCES else "clinician",
             "text": str(c.get("text", "")), "feature": str(c.get("feature", ""))} for c in claims if isinstance(c, dict)]


def verify_all(ctx: dict, claims: list[dict]) -> list[dict]:
    return verify_claims(ctx, claims)


def _acceptable(verified: list[dict]) -> bool:
    return (bool(verified) and all(c["verified"] for c in verified)
            and all(sum(c["audience"] == a for c in verified) >= MIN_LLM_CLAIMS_PER_AUDIENCE for a in AUDIENCES))


def render(ctx: dict, verified: list[dict], generated_by: str) -> dict:
    synthetic = bool(ctx.get("patient", {}).get("synthetic"))
    prefix = f"{SYNTHETIC_LABEL}. " if synthetic else ""

    def summary(aud):
        body = " ".join(c["text"].strip() for c in verified if c["audience"] == aud and c["verified"])
        tail = " Share these results with your clinician." if aud == "patient" else ""
        # The disclaimer is returned in its own field (and shown by every client): it contains the word
        # "diagnose", so it is kept out of the verified prose that is scanned for banned phrases.
        return f"{prefix}{body}{tail}".strip()

    out = {"summary_patient": summary("patient"), "summary_clinician": summary("clinician"), "claims": verified,
           "verified_count": sum(c["verified"] for c in verified), "total_claims": len(verified),
           "disclaimer": DISCLAIMER, "generated_by": generated_by,
           "synthetic_label": SYNTHETIC_LABEL if synthetic else None}
    return out


_CACHE: dict[str, dict] = {}  # context hash -> last verified LLM report for exactly that data
_CACHE_MAX = 512


def _ctx_key(ctx: dict) -> str:
    return hashlib.sha256(json.dumps(ctx, sort_keys=True, default=str).encode()).hexdigest()


def template_report(ctx: dict) -> dict:
    return render(ctx, verify_all(ctx, template_claims(ctx)), "template")


def cached_or_template(ctx: dict) -> dict:
    """For GET routes: never calls the LLM. Returns the cached verified LLM report if the data is unchanged
    since the last explicit regeneration, else the deterministic template report."""
    return _CACHE.get(_ctx_key(ctx)) or template_report(ctx)


def build_report(ctx: dict, llm=None) -> dict:
    """Calls the LLM (explicit `llm`, else Claude when configured). Used only by POST /report/regenerate."""
    use_default = llm is None
    llm = llm or anthropic_llm()
    key = _ctx_key(ctx)
    attempts = []
    last_verified = None
    if llm is not None:
        prompt = json.dumps(ctx, default=str)
        for attempt in range(1 + MAX_RETRIES):
            raw = ""
            try:
                raw = llm(prompt)
                verified = verify_all(ctx, _parse(raw))
            except Exception as e:  # network, parse or schema errors -> retry, then template
                attempts.append(f"attempt {attempt + 1}: {type(e).__name__}")
                log.warning("LLM report attempt %d failed: %s: %s; reply starts %r", attempt + 1,
                            type(e).__name__, str(e)[:160], raw[:200])
                continue
            if _acceptable(verified):
                out = render(ctx, verified, "llm")
                out["attempts"] = attempt + 1
                if use_default:
                    if len(_CACHE) >= _CACHE_MAX:
                        _CACHE.pop(next(iter(_CACHE)))
                    _CACHE[key] = out
                return out
            bad = [f"- {c['text']!r} ({c['feature']}): {c['reason']}" for c in verified if not c["verified"]]
            attempts.append(f"attempt {attempt + 1}: {len(bad)} unverified claims")
            prompt = (json.dumps(ctx, default=str) + "\n\nYour previous claims failed verification:\n"
                      + "\n".join(bad[:20] or ["- too few claims per audience"]) + "\nFix them and return JSON only.")
            last_verified = verified
    # Salvage: keep only verified claims when enough remain for each audience (every shown number verified).
    if last_verified is not None:
        kept = [c for c in last_verified if c["verified"]]
        if all(sum(c["audience"] == a for c in kept) >= MIN_LLM_CLAIMS_PER_AUDIENCE for a in AUDIENCES):
            out = render(ctx, kept, "llm")
            out["attempts"] = len(attempts)
            out["dropped_claims"] = len(last_verified) - len(kept)
            if use_default:
                if len(_CACHE) >= _CACHE_MAX:
                    _CACHE.pop(next(iter(_CACHE)))
                _CACHE[key] = out
            return out
    out = template_report(ctx)
    if attempts:
        out["llm_attempts"] = attempts
    return out
