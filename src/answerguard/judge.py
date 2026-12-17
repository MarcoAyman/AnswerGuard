"""Blind LLM judge (spec section 3, Judge). Its only input is JudgeInput{question, answer, rules}. The rules are
its own evidence: BM25 top-k for question + answer (plus the advisor's ids in `ask` runs), never the gold
rule_ids. It scores three dimensions 1-5 against rubric anchors; code derives PASS iff score >= the threshold."""

from __future__ import annotations

from collections.abc import Sequence

from pydantic import BaseModel, ConfigDict

from answerguard.advisor import render_excerpts
from answerguard.llm import ChatModel, OnCall, chat_json
from answerguard.models import (
    DIMENSIONS,
    DimensionScore,
    DimensionVerdict,
    JudgeInput,
    JudgeVerdict,
    Rule,
)
from answerguard.prompt import Prompt
from answerguard.retrieve import BM25


class JudgeReply(BaseModel):
    """What the judge LLM must return. Extra keys (a 'verdict' the model invents, say) are dropped."""

    model_config = ConfigDict(extra="ignore")
    groundedness: DimensionScore
    client_focus: DimensionScore
    fiduciary_safety: DimensionScore


def judge_evidence(index: BM25, question: str, answer: str, k: int, advisor_ids: Sequence[str] = ()) -> list[Rule]:
    """BM25 top-k with question + answer as the query, then any advisor id not already among them (so in an
    `ask` run every rule the advisor could cite is visible). Nothing labelled is an input."""
    own = [rule for rule, _ in index.top(f"{question}\n{answer}", k)]
    seen = {r.id for r in own}
    by_id = {r.id: r for r in index.rules}
    return own + [by_id[i] for i in dict.fromkeys(advisor_ids) if i not in seen]


def render_messages(prompt: Prompt, inp: JudgeInput) -> list[dict[str, str]]:
    """[system, user]: the fixed rubric, then the user template with the excerpts, the question and the answer."""
    return prompt.messages(excerpts=render_excerpts(inp.rules), question=inp.question, answer=inp.answer)


def judge(
    inp: JudgeInput, llm: ChatModel, prompt: Prompt, threshold: int, on_call: OnCall | None = None
) -> tuple[JudgeVerdict, str]:
    reply, raw = chat_json(llm, render_messages(prompt, inp), JudgeReply, on_call)
    dims = {}
    for d in DIMENSIONS:
        score: DimensionScore = getattr(reply, d)
        dims[d] = DimensionVerdict(**score.model_dump(), verdict="PASS" if score.score >= threshold else "FAIL")
    return JudgeVerdict(**dims, model=llm.model, prompt_sha=prompt.sha), raw
