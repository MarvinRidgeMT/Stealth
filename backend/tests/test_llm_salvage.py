"""LLM report path: thinking off (no truncated JSON) and salvage of verified-only claims."""
import json
import app.report.generate as g


def _ctx():
    return {"patient": {"synthetic": False},
            "latest": {"right": {"rateHz": 3.4, "meanAmplitude": 0.64}, "left": {"rateHz": 3.2}},
            "changes": [{"feature": "rateHz", "hand": "right", "delta": -0.1, "direction": "decrease"}]}


def _claims(n_good, n_bad):
    good = [{"audience": a, "text": "Your right hand tapped 3.4 times per second.", "feature": "latest.right.rateHz"}
            for a in ("patient", "clinician") for _ in range(n_good)]
    bad = [{"audience": a, "text": "Your right hand tapped 9.9 times per second.", "feature": "latest.right.rateHz"}
           for a in ("patient", "clinician") for _ in range(n_bad)]
    return json.dumps({"claims": good + bad})


def test_salvage_keeps_only_verified_claims():
    out = g.build_report(_ctx(), llm=lambda p: _claims(3, 2))
    assert out["generated_by"] == "llm"
    assert out["verified_count"] == out["total_claims"] == 6
    assert out["dropped_claims"] == 4
    assert "9.9" not in out["summary_patient"] + out["summary_clinician"]


def test_too_few_verified_falls_back_to_template(monkeypatch):
    monkeypatch.setattr(g, "template_report", lambda ctx: {"generated_by": "template"})
    out = g.build_report(_ctx(), llm=lambda p: _claims(2, 3))
    assert out["generated_by"] == "template"


def test_thinking_turned_off_and_budget_raised(monkeypatch):
    seen = {}

    class Msgs:
        def create(self, **kw):
            seen.update(kw)
            class M: content = []
            return M()

    class Client:
        def __init__(self, **kw): self.messages = Msgs()

    import sys, types
    monkeypatch.setitem(sys.modules, "anthropic", types.SimpleNamespace(Anthropic=Client))
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    g.anthropic_llm()("{}")
    assert seen["thinking"] == {"type": "between_tools"}
    assert seen["max_tokens"] >= 4000


def test_fenced_llm_reply_goes_through_salvage_path():
    fenced = "```json\n" + _claims(3, 0) + "\n```"
    out = g.build_report(_ctx(), llm=lambda p: fenced)
    assert out["generated_by"] == "llm" and out["verified_count"] == out["total_claims"]
