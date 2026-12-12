"""FHIR R4 export: a Bundle (type "collection") of Observation resources, one per session per feature.
Subject is a reference only (Patient/{id}); no Patient resource is embedded. Units are UCUM."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from .schemas import SYNTHETIC_LABEL, to_utc_naive

UCUM = "http://unitsofmeasure.org"
CODE_SYSTEM = "https://motorprint.app/fhir/CodeSystem/motor-features"
CATEGORY = {"coding": [{"system": "http://terminology.hl7.org/CodeSystem/observation-category", "code": "exam",
                        "display": "Exam"}], "text": "exam"}
HAND_SITE = {"right": ("78791008", "Right hand structure"), "left": ("85151006", "Left hand structure")}
# feature -> (display text, UCUM code, unit label, scale)
TAP = {
    "rateHz": ("Finger tapping rate (Hz)", "Hz", "Hz", 1),
    "tapCount": ("Finger tapping count", "{count}", "taps", 1),
    "meanAmplitude": ("Finger tapping mean amplitude (hand-scale units)", "1", "hand-scale", 1),
    "amplitudeCV": ("Finger tapping amplitude variability (%)", "%", "%", 100),
    "decrementRatio": ("Finger tapping amplitude decrement ratio (%)", "%", "%", 100),
    "itiMeanMs": ("Finger tapping mean inter-tap interval (ms)", "ms", "ms", 1),
    "itiCV": ("Finger tapping rhythm variability (%)", "%", "%", 100),
    "hesitations": ("Finger tapping hesitations", "{count}", "hesitations", 1),
}
TREMOR = {"peakHz": ("Tremor peak frequency (Hz)", "Hz", "Hz", 1),
          "bandPower": ("Tremor band power", "1", "1", 1),
          "restBandShare": ("Tremor 4-6 Hz band share (%)", "%", "%", 100)}
VOICE = {"rateHz": ("Speech syllable rate (/s)", "/s", "/s", 1),
         "intervalCV": ("Speech syllable interval variability (%)", "%", "%", 100)}
TASK_NAME = {"tap": "finger tapping", "openclose": "hand opening-closing", "pronation": "pronation-supination",
             "tremor_rest": "rest tremor", "tremor_postural": "postural tremor"}


def _obs(pid, sid, idx, feature, spec, value, when, synthetic, hand=None, task_text=None):
    text, code, unit, scale = spec
    if task_text and task_text != "finger tapping":
        text = text.replace("Finger tapping", task_text.capitalize())
        if task_text == "pronation-supination" and feature == "meanAmplitude":
            text, code, unit = "Pronation-supination mean amplitude (degrees)", "deg", "deg"
        text = text.replace("count", "cycle count") if feature == "tapCount" else text
    o = {"resourceType": "Observation", "id": f"mp-{sid}-{idx}", "status": "final", "category": [CATEGORY],
         "code": {"coding": [{"system": CODE_SYSTEM, "code": feature, "display": text}], "text": text},
         "subject": {"reference": f"Patient/{pid}"}, "effectiveDateTime": when,
         "valueQuantity": {"value": round(float(value) * scale, 4), "unit": unit, "system": UCUM, "code": code},
         "method": {"text": "MotorPrint camera/microphone measurement (not a diagnostic test)"}}
    if hand in HAND_SITE:
        c, d = HAND_SITE[hand]
        o["bodySite"] = {"coding": [{"system": "http://snomed.info/sct", "code": c, "display": d}], "text": d}
    if synthetic:
        o["note"] = [{"text": SYNTHETIC_LABEL}]
        o["meta"] = {"tag": [{"system": CODE_SYSTEM, "code": "synthetic", "display": SYNTHETIC_LABEL}]}
    return o


def build_bundle(patient, sessions) -> dict:
    entries = []
    for s in sorted(sessions, key=lambda s: s.recorded_at):
        when = to_utc_naive(s.recorded_at).isoformat(timespec="milliseconds") + "Z"
        idx = 0
        for a in s.analyses or []:
            spec_map = TREMOR if a.get("task", "").startswith("tremor") else TAP
            for f, spec in spec_map.items():
                v = (a.get("features") or {}).get(f)
                if isinstance(v, (int, float)):
                    entries.append(_obs(patient.id, s.id, idx, f, spec, v, when, patient.synthetic, a.get("hand"),
                                        TASK_NAME.get(a.get("task"))))
                    idx += 1
        for f, spec in VOICE.items():
            v = ((s.voice or {}).get("features") or {}).get(f)
            if isinstance(v, (int, float)):
                entries.append(_obs(patient.id, s.id, idx, f, spec, v, when, patient.synthetic))
                idx += 1
    for e in entries:
        e["fullUrl"] = "urn:uuid:" + str(uuid.uuid5(uuid.NAMESPACE_URL, f"motorprint/{e['id']}"))
    bundle = {"resourceType": "Bundle", "type": "collection",
              "timestamp": datetime.now(timezone.utc).isoformat(timespec="seconds"),
              "entry": [{"fullUrl": e.pop("fullUrl"), "resource": e} for e in entries]}
    if patient.synthetic:
        bundle["meta"] = {"tag": [{"system": CODE_SYSTEM, "code": "synthetic", "display": SYNTHETIC_LABEL}]}
    return bundle
