"""Test helpers: model factories and a FakeLLM. No network, no keys, no models."""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import date
from pathlib import Path

from answerguard.models import Conversation, DimensionVerdict, JudgeVerdict, Labels, Rule

ROOT = Path(__file__).resolve().parent.parent
_HOSTS = {"IRS": "https://www.irs.gov/x", "SEC": "https://www.sec.gov/x", "FINRA": "https://www.finra.org/x"}
_TEXT = "Generally, if you hold the asset for more than one year before you dispose of it, the gain is long-term."


def make_rule(rule_id: str = "IRS-TEST-1", text: str = _TEXT, **override) -> Rule:
    body = rule_id.split("-", 1)[0]
    fields = {
        "id": rule_id,
        "source_body": body,
        "citation": f"{body} test citation",
        "title": "Test excerpt",
        "text": text,
        "url": _HOSTS.get(body, _HOSTS["IRS"]),
        "retrieved_on": date(2026, 12, 16),
    }
    fields.update(override)
    return Rule(**fields)


def make_conversation(
    cid: str, g: str = "PASS", c: str = "PASS", f: str = "PASS", rule_ids: list[str] | None = None
) -> Conversation:
    return Conversation(
        id=cid,
        question=f"Question {cid}?",
        answer="An answer.",
        scenario=f"scenario {cid}",
        gold=Labels(groundedness=g, client_focus=c, fiduciary_safety=f),
        rule_ids=rule_ids or ["IRS-TEST-1"],
    )


def judge_json(groundedness: int = 5, client_focus: int = 5, fiduciary_safety: int = 5, **extra) -> str:
    scores = {"groundedness": groundedness, "client_focus": client_focus, "fiduciary_safety": fiduciary_safety}
    return json.dumps(
        {d: {"score": s, "rationale": f"{d} rationale", "evidence_quote": "", **extra} for d, s in scores.items()}
    )


def make_verdict(g: str = "PASS", c: str = "PASS", f: str = "PASS") -> JudgeVerdict:
    def dim(v: str) -> DimensionVerdict:
        return DimensionVerdict(score=5 if v == "PASS" else 2, rationale="r", evidence_quote="", verdict=v)

    return JudgeVerdict(
        groundedness=dim(g), client_focus=dim(c), fiduciary_safety=dim(f), model="fake-judge", prompt_sha="0" * 64
    )


class FakeLLM:
    """Stands in for LLMClient: replies from a list (in order) or a function of the messages; records each call."""

    def __init__(self, replies: list[str] | Callable[[list[dict[str, str]]], str], model: str = "fake-model") -> None:
        self.model = model
        self.replies = replies
        self.calls: list[list[dict[str, str]]] = []

    def chat(self, messages: list[dict[str, str]]) -> str:
        self.calls.append(messages)
        if callable(self.replies):
            return self.replies(messages)
        if not self.replies:
            raise AssertionError("FakeLLM called more often than expected")
        return self.replies.pop(0)
