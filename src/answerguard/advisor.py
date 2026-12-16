"""Advisor agent (spec section 3, Advisor prompt): answers from the retrieved excerpts only, returns JSON with
cited rule ids and supporting quotes, or refuses. Citations are checked in code, not trusted."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field

from answerguard.corpus import normalize
from answerguard.llm import ChatModel, chat_json
from answerguard.models import AdvisorAnswer, Quote, Rule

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


def render_prompt(template: str, question: str, rules: list[Rule]) -> str:
    return template.replace("{{excerpts}}", render_excerpts(rules)).replace("{{question}}", question)


def advise(question: str, rules: list[Rule], llm: ChatModel, template: str) -> AdvisorAnswer:
    if not rules:
        return AdvisorAnswer(text=REFUSAL, out_of_scope=True, source="advisor_llm")
    messages = [{"role": "user", "content": render_prompt(template, question, rules)}]
    reply, _ = chat_json(llm, messages, AdvisorReply)
    return AdvisorAnswer(**reply.model_dump(), source="advisor_llm", model=llm.model)


def check_citations(answer: AdvisorAnswer, retrieved: list[Rule]) -> list[str]:
    """Reason codes for an advisor answer; skipped for refusals and scripted (labelled) answers."""
    if answer.source == "labelled" or answer.out_of_scope:
        return []
    if not answer.cited_rule_ids or not answer.quotes:
        return ["ungrounded.no_citation"]
    by_id = {r.id: r for r in retrieved}
    cited = set(answer.cited_rule_ids)
    reasons = []
    if not cited <= set(by_id) or any(q.rule_id not in cited for q in answer.quotes):
        reasons.append("ungrounded.bad_citation")
    if any(q.rule_id in by_id and normalize(q.text) not in normalize(by_id[q.rule_id].text) for q in answer.quotes):
        reasons.append("ungrounded.quote_not_found")
    return reasons
