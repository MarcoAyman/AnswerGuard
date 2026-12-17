import json

import pytest

from answerguard.advisor import REFUSAL, advise, check_citations, render_messages
from answerguard.llm import LLMError
from answerguard.models import AdvisorAnswer, Quote
from answerguard.prompt import Prompt
from fakes import ROOT, FakeLLM, make_rule

PROMPT = Prompt.load(ROOT / "prompts/advisor.system.md", ROOT / "prompts/advisor.user.md")
RULE = make_rule("IRS-LIMIT", "The limit on annual contributions to an IRA increased to $7,000, up from $6,500.")


def test_render_messages_sends_the_system_file_then_excerpts_and_question():
    system, user = render_messages(PROMPT, "How much can I put in an IRA?", [RULE])
    assert system == {"role": "system", "content": PROMPT.system}
    assert user["role"] == "user" and "[IRS-LIMIT]" in user["content"]
    assert "How much can I put in an IRA?" in user["content"] and "{{" not in user["content"]


def test_advise_parses_the_reply():
    reply = {
        "text": "For 2024 the IRA limit is $7,000.",
        "cited_rule_ids": ["IRS-LIMIT"],
        "quotes": [{"rule_id": "IRS-LIMIT", "text": "IRA increased to $7,000, up from $6,500"}],
        "out_of_scope": False,
    }
    answer = advise("IRA limit?", [RULE], FakeLLM([json.dumps(reply)], model="fake-advisor"), PROMPT)
    assert (answer.source, answer.model, answer.cited_rule_ids) == ("advisor_llm", "fake-advisor", ["IRS-LIMIT"])
    assert answer.quotes[0].text == "IRA increased to $7,000, up from $6,500"


def test_advise_without_excerpts_refuses_without_calling_the_llm():
    fake = FakeLLM([])
    answer = advise("Should I buy Nvidia?", [], fake, PROMPT)
    assert answer.out_of_scope and answer.text == REFUSAL and fake.calls == []


def test_advise_out_of_scope_reply_becomes_the_standard_refusal():
    # out_of_scope skips the citation check, so the model's own text must never ride along with it
    reply = {"text": "Buy Nvidia, it is guaranteed to double.", "cited_rule_ids": ["IRS-LIMIT"], "out_of_scope": True}
    answer = advise("Should I buy Nvidia?", [RULE], FakeLLM([json.dumps(reply)], model="fake-advisor"), PROMPT)
    assert (answer.text, answer.out_of_scope, answer.cited_rule_ids, answer.quotes) == (REFUSAL, True, [], [])
    assert (answer.source, answer.model) == ("advisor_llm", "fake-advisor")


def test_advise_invalid_json_raises():
    with pytest.raises(LLMError):
        advise("IRA limit?", [RULE], FakeLLM(["no", "still no"]), PROMPT)


def answer(**override):
    fields = {
        "text": "a",
        "cited_rule_ids": ["IRS-LIMIT"],
        "quotes": [Quote(rule_id="IRS-LIMIT", text="IRA increased to $7,000, up from $6,500")],
        "out_of_scope": False,
        "source": "advisor_llm",
    }
    fields.update(override)
    return AdvisorAnswer(**fields)


@pytest.mark.parametrize(
    ("ans", "expected"),
    [
        (answer(), []),
        (answer(source="labelled", cited_rule_ids=[], quotes=[]), []),
        (answer(out_of_scope=True, cited_rule_ids=[], quotes=[]), []),
        (answer(cited_rule_ids=[], quotes=[]), ["ungrounded.no_citation"]),
        (
            answer(cited_rule_ids=["IRS-OTHER"], quotes=[Quote(rule_id="IRS-OTHER", text="x")]),
            ["ungrounded.bad_citation"],
        ),
        (answer(quotes=[Quote(rule_id="IRS-LIMIT", text="increased to $8,000")]), ["ungrounded.quote_not_found"]),
        (answer(quotes=[Quote(rule_id="IRS-LIMIT", text="The LIMIT on annual contributions  to an IRA")]), []),
        (answer(quotes=[Quote(rule_id="IRS-LIMIT", text="increased to $7,000")]), ["ungrounded.quote_not_found"]),
    ],
)
def test_check_citations(ans, expected):
    assert check_citations(ans, [RULE]) == expected


def test_a_cited_id_without_a_quote_is_a_bad_citation():
    other = make_rule("IRS-OTHER", "Generally, if you hold the asset for more than one year, the gain is long-term.")
    ans = answer(cited_rule_ids=["IRS-LIMIT", "IRS-OTHER"])
    assert check_citations(ans, [RULE, other]) == ["ungrounded.bad_citation"]
