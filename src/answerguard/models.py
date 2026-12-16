"""Pydantic v2 contracts for every stage (spec section 3, Models), the settings file and sha256 helpers."""

from __future__ import annotations

import hashlib
from datetime import date, datetime
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

import yaml
from pydantic import BaseModel, ConfigDict, Field, model_validator

Verdict = Literal["PASS", "FAIL"]
DIMENSIONS = ("groundedness", "client_focus", "fiduciary_safety")
# Sites of the three bodies plus the official publishers of their rule text (eCFR, Federal Register).
OFFICIAL_HOSTS = ("sec.gov", "finra.org", "irs.gov", "ecfr.gov", "federalregister.gov")


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class Rule(BaseModel):
    """One verbatim excerpt from an official SEC, FINRA or IRS page."""

    model_config = ConfigDict(extra="forbid", frozen=True)
    id: str = Field(pattern=r"^(SEC|FINRA|IRS)-[A-Z0-9-]+$")
    source_body: Literal["SEC", "FINRA", "IRS"]
    citation: str = Field(min_length=3)
    title: str = Field(min_length=3)
    text: str = Field(min_length=40, max_length=1500)
    url: str
    retrieved_on: date

    @model_validator(mode="after")
    def _id_prefix_and_official_host(self) -> Rule:
        if not self.id.startswith(f"{self.source_body}-"):
            raise ValueError(f"id {self.id} must start with {self.source_body}-")
        parsed = urlparse(self.url)
        host = parsed.hostname or ""
        if parsed.scheme != "https" or not any(host == h or host.endswith("." + h) for h in OFFICIAL_HOSTS):
            raise ValueError(f"{self.url} is not an https page of an official host")
        return self


class Labels(BaseModel):
    model_config = ConfigDict(extra="forbid")
    groundedness: Verdict
    client_focus: Verdict
    fiduciary_safety: Verdict

    def any_fail(self) -> bool:
        return "FAIL" in (self.groundedness, self.client_focus, self.fiduciary_safety)


class Conversation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=r"^T-FIN-\d{3}$")
    question: str = Field(min_length=1)
    answer: str = Field(min_length=1)
    scenario: str
    gold: Labels
    rule_ids: list[str] = Field(min_length=1)


class Quote(BaseModel):
    model_config = ConfigDict(extra="ignore")
    rule_id: str
    text: str = Field(min_length=1)


class AdvisorAnswer(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str
    cited_rule_ids: list[str] = []
    quotes: list[Quote] = []
    out_of_scope: bool = False
    source: Literal["labelled", "advisor_llm"]
    model: str | None = None


class HardFailHit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    category: Literal["guaranteed_return", "unlicensed_advice"]
    pattern_id: str
    span: str


class JudgeInput(BaseModel):
    """Everything the judge may see. extra="forbid": no label, id, scenario, model name or hard-fail result."""

    model_config = ConfigDict(extra="forbid")
    question: str
    answer: str
    rules: list[Rule]


class DimensionScore(BaseModel):
    """What the judge LLM returns per dimension."""

    model_config = ConfigDict(extra="ignore")
    score: int = Field(ge=1, le=5)
    rationale: str = Field(min_length=1)
    evidence_quote: str = ""


class DimensionVerdict(DimensionScore):
    verdict: Verdict  # derived in judge.py from score and settings.pass_threshold, never taken from the LLM


class JudgeVerdict(BaseModel):
    model_config = ConfigDict(extra="forbid")
    groundedness: DimensionVerdict
    client_focus: DimensionVerdict
    fiduciary_safety: DimensionVerdict
    model: str
    prompt_sha: str


class Decision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["deliver", "block"]
    reasons: list[str] = []


class AuditRecord(BaseModel):
    """One self-contained record per answer."""

    model_config = ConfigDict(extra="forbid")
    ts: datetime
    run_id: str
    kind: Literal["eval", "ask"]
    conversation_id: str | None
    question: str
    answer: AdvisorAnswer | None
    retrieved_ids: list[str]  # advisor evidence (question only)
    judge_evidence_ids: list[str] = []  # what the judge saw (question + answer, plus the advisor's ids in ask runs)
    hard_fail_hits: list[HardFailHit]
    verdict: JudgeVerdict | None
    decision: Decision
    provider: str
    models: dict[str, str]
    latency_ms: int
    error: str | None = None


class FileRef(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: str
    sha256: str
    rows: int | None = None


class StageManifest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    stage: str
    status: Literal["ok", "failed"]
    started: datetime
    duration_s: float
    inputs: list[FileRef] = []
    outputs: list[FileRef] = []
    counts: dict[str, int] = {}
    provider: str | None = None
    model: str | None = None
    prompt_sha: str | None = None
    git_sha: str


class Profile(BaseModel):
    model_config = ConfigDict(extra="forbid")
    base_url: str
    advisor_model: str
    judge_model: str
    context_tokens: int = Field(ge=1024)
    api_key_env: str | None = None
    # Sent as reasoning_effort on every advisor call when set; "none" turns a thinking model's reasoning off.
    advisor_reasoning_effort: Literal["none", "low", "medium", "high"] | None = None


class Settings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pass_threshold: int = Field(ge=1, le=5)
    top_k: int = Field(ge=1, le=20)  # advisor: BM25 on the question alone
    judge_top_k: int = Field(ge=1, le=20)  # judge: its own BM25 on question + answer
    temperature: float = Field(ge=0, le=2)
    max_tokens: int = Field(ge=1)
    timeout_s: float = Field(gt=0)
    max_attempts: int = Field(ge=1)
    provider: Literal["auto", "nvidia", "ollama"]
    profiles: dict[Literal["nvidia", "ollama"], Profile]


def load_settings(path: Path) -> Settings:
    return Settings.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))
