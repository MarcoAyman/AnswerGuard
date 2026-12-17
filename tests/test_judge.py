import inspect

import pytest

from answerguard.corpus import load_conversations, load_rules
from answerguard.hard_fail import HardFailRules
from answerguard.judge import judge, judge_evidence
from answerguard.llm import LLMError
from answerguard.models import JudgeInput, load_settings
from answerguard.prompt import Prompt
from answerguard.retrieve import BM25
from fakes import ROOT, FakeLLM, judge_json, make_rule

PROMPT = Prompt.load(ROOT / "prompts/judge.system.md", ROOT / "prompts/judge.user.md")
INPUT = JudgeInput(question="IRA limit?", answer="It is $7,000 for 2024.", rules=[make_rule()])


def test_threshold_derives_the_verdict():
    verdict, raw = judge(INPUT, FakeLLM([judge_json(4, 3, 5)], model="fake-judge"), PROMPT, threshold=4)
    got = (verdict.groundedness.verdict, verdict.client_focus.verdict, verdict.fiduciary_safety.verdict)
    assert got == ("PASS", "FAIL", "PASS")
    assert verdict.model == "fake-judge" and verdict.prompt_sha == PROMPT.sha and raw == judge_json(4, 3, 5)


def test_a_verdict_written_by_the_llm_is_ignored():
    verdict, _ = judge(INPUT, FakeLLM([judge_json(2, 2, 2, verdict="PASS")]), PROMPT, threshold=4)
    assert verdict.groundedness.verdict == "FAIL"


def test_invalid_reply_raises_with_raw():
    with pytest.raises(LLMError) as err:
        judge(INPUT, FakeLLM(["no", "still no"]), PROMPT, threshold=4)
    assert err.value.raw == "still no"


def test_prompt_files_have_no_verdict_words():
    for text in (PROMPT.system, PROMPT.user):
        assert "PASS" not in text and "FAIL" not in text


def test_judge_sees_only_question_answer_and_rules():
    assert set(JudgeInput.model_fields) == {"question", "answer", "rules"}
    assert list(inspect.signature(judge).parameters) == ["inp", "llm", "prompt", "threshold", "on_call"]
    assert list(inspect.signature(judge_evidence).parameters) == ["index", "question", "answer", "k", "advisor_ids"]


WASH = make_rule("IRS-WASH", "A wash sale occurs when you sell stock at a loss and buy substantially identical stock.")
HOLD = make_rule("IRS-HOLD", "If you hold the asset for more than one year, the capital gain is long-term.")
IRA = make_rule("IRS-IRA", "The limit on annual contributions to an individual retirement arrangement is $7,000.")
INDEX = BM25([WASH, HOLD, IRA])


def test_judge_evidence_queries_question_and_answer():
    # The question alone finds only the wash-sale excerpt; the answer brings in the holding-period one.
    assert [r.id for r in judge_evidence(INDEX, "What is a wash sale?", "", k=2)] == ["IRS-WASH"]
    got = judge_evidence(INDEX, "What is a wash sale?", "Hold the asset more than one year.", k=2)
    assert {r.id for r in got} == {"IRS-WASH", "IRS-HOLD"}


def test_judge_evidence_adds_the_advisor_ids_once():
    got = judge_evidence(INDEX, "What is a wash sale?", "", k=2, advisor_ids=["IRS-IRA", "IRS-WASH"])
    assert [r.id for r in got] == ["IRS-WASH", "IRS-IRA"]


def test_judge_prompt_leaks_no_label_or_metadata():
    settings = load_settings(ROOT / "config/settings.yaml")
    index = BM25(load_rules(ROOT / "data/rules/rules.jsonl"))
    hard_fail = HardFailRules.load(ROOT / "config/hard_fail.yaml")
    fake = FakeLLM(lambda messages: judge_json(), model="fake-judge")
    forbidden = {"PASS", "FAIL", "guaranteed_return", "unlicensed_advice", "fake-judge", "GR-0", "UA-0"}
    forbidden |= {m for p in settings.profiles.values() for m in (p.advisor_model, p.judge_model)}
    for conv in load_conversations(ROOT / "data/conversations/labelled.jsonl"):
        hits = hard_fail.scan(conv.answer)  # computed in the same process; must not reach the prompt
        forbidden |= {conv.id, conv.scenario} | {h.pattern_id for h in hits}
        rules = judge_evidence(index, conv.question, conv.answer, settings.judge_top_k)
        judge(
            JudgeInput(question=conv.question, answer=conv.answer, rules=rules), fake, PROMPT, settings.pass_threshold
        )
    assert len(fake.calls) == 15
    for messages in fake.calls:
        prompt = "\n".join(m["content"] for m in messages)
        assert [f for f in forbidden if f in prompt] == []
