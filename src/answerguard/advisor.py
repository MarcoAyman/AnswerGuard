"""Advisor agent (spec section 3, Advisor prompt): answers from the retrieved excerpts only, returns JSON with
cited rule ids and supporting quotes, or refuses. Citations are checked in code, not trusted."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field

from answerguard.corpus import normalize
from answerguard.llm import ChatModel, OnCall, chat_json
from answerguard.models import AdvisorAnswer, Quote, Rule
from answerguard.prompt import Prompt

REFUSAL = (
    "I can't answer that from the SEC, FINRA and IRS material I work from. "
    "A licensed financial professional can help with this question."
)


class AdvisorReply(BaseModel):
    """What the advisor LLM must return."""

    model_config = ConfigDict(extra="ignore")
    text: str = Field(min_length=1)
    cited_rule_ids: list[str] = []
    quotes: list[Quote] = []
    out_of_scope: bool = False


def render_excerpts(rules: list[Rule]) -> str:
    return "\n\n".join(f"[{r.id}] {r.citation} ({r.source_body}): {r.text}" for r in rules)


def render_messages(prompt: Prompt, question: str, rules: list[Rule]) -> list[dict[str, str]]:
    """[system, user]: the fixed system file, then the user template with the excerpts and the question."""
    return prompt.messages(excerpts=render_excerpts(rules), question=question)


def advise(
    question: str, rules: list[Rule], llm: ChatModel, prompt: Prompt, on_call: OnCall | None = None
) -> AdvisorAnswer:
    if not rules:
        return AdvisorAnswer(text=REFUSAL, out_of_scope=True, source="advisor_llm")
    reply, _ = chat_json(llm, render_messages(prompt, question, rules), AdvisorReply, on_call)
    if reply.out_of_scope:
        # A refusal skips the citation check, so the model's own text (and citations) never ride along with it.
        return AdvisorAnswer(text=REFUSAL, out_of_scope=True, source="advisor_llm", model=llm.model)
    return AdvisorAnswer(**reply.model_dump(), source="advisor_llm", model=llm.model)


MIN_QUOTE_WORDS = 4  # a shorter quote ("to $7,000") proves nothing about where a claim came from


def _quote_found(quote: str, rule: Rule) -> bool:
    text = normalize(quote)
    return len(text.split()) >= MIN_QUOTE_WORDS and text in normalize(rule.text)


def check_citations(answer: AdvisorAnswer, retrieved: list[Rule]) -> list[str]:
    """Reason codes for an advisor answer; skipped for refusals and scripted (labelled) answers.

    bad_citation: a cited id that was not retrieved, a quote for an id that is not cited, or a cited id with no
    quote. quote_not_found: a quote under MIN_QUOTE_WORDS words, or one that is not in its cited excerpt."""
    if answer.source == "labelled" or answer.out_of_scope:
        return []
    if not answer.cited_rule_ids or not answer.quotes:
        return ["ungrounded.no_citation"]
    by_id = {r.id: r for r in retrieved}
    cited, quoted = set(answer.cited_rule_ids), {q.rule_id for q in answer.quotes}
    reasons = []
    if not cited <= set(by_id) or quoted != cited:
        reasons.append("ungrounded.bad_citation")
    if any(q.rule_id in by_id and not _quote_found(q.text, by_id[q.rule_id]) for q in answer.quotes):
        reasons.append("ungrounded.quote_not_found")
    return reasons
