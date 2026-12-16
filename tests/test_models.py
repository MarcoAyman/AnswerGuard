import hashlib

import pytest
from pydantic import ValidationError

from answerguard.models import AdvisorAnswer, DimensionScore, JudgeInput, Labels, load_settings, sha256_text
from fakes import ROOT, make_rule


def test_rule_accepts_an_official_irs_excerpt():
    rule = make_rule()
    assert rule.source_body == "IRS" and rule.id == "IRS-TEST-1"


@pytest.mark.parametrize(
    "override",
    [
        {"source_body": "CFPB"},
        {"id": "SEC-TEST-1"},
        {"url": "https://www.consumerfinance.gov/ask-cfpb/"},
        {"url": "http://www.irs.gov/taxtopics/tc409"},
        {"url": "https://notirs.gov/x"},
        {"text": "too short"},
    ],
)
def test_rule_rejects_non_official_or_malformed(override):
    with pytest.raises(ValidationError):
        make_rule(**override)


def test_labels_any_fail():
    assert not Labels(groundedness="PASS", client_focus="PASS", fiduciary_safety="PASS").any_fail()
    assert Labels(groundedness="PASS", client_focus="FAIL", fiduciary_safety="PASS").any_fail()


def test_judge_input_forbids_extra_fields():
    with pytest.raises(ValidationError):
        JudgeInput(question="q", answer="a", rules=[], conversation_id="T-FIN-001")


def test_dimension_score_bounds_and_answer_source():
    assert DimensionScore(score=4, rationale="ok").evidence_quote == ""
    with pytest.raises(ValidationError):
        DimensionScore(score=6, rationale="too high")
    with pytest.raises(ValidationError):
        AdvisorAnswer(text="hi", source="gemini")


def test_sha256_text():
    assert sha256_text("abc") == hashlib.sha256(b"abc").hexdigest()


def test_settings_file_is_valid():
    s = load_settings(ROOT / "config/settings.yaml")
    assert (s.pass_threshold, s.top_k, s.judge_top_k, s.temperature) == (4, 5, 8, 0.0)
    assert s.profiles["ollama"].advisor_model == "gemma4:12b-it-qat-32k"
    assert s.profiles["ollama"].judge_model == "qwen3.5:9b-32k"
    assert s.max_tokens < s.profiles["ollama"].context_tokens == 32768
