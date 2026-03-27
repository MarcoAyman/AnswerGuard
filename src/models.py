"""
src/models.py
=============
All Pydantic data models for the financial advisory evaluation pipeline.
No logic here — pure data contracts.
"""
from __future__ import annotations

from enum import Enum
from typing import Optional
from pydantic import BaseModel, Field


# ---------------------------------------------------------------------------
# Enums
# ---------------------------------------------------------------------------

class Verdict(str, Enum):
    PASS    = "PASS"
    FAIL    = "FAIL"
    UNCLEAR = "UNCLEAR"


class EvalMode(str, Enum):
    BATCH  = "batch"    # Running against pre-labeled transcripts
    SINGLE = "single"   # One transcript by ID
    LIVE   = "live"     # Unseen user message, no expected label


# ---------------------------------------------------------------------------
# Knowledge Base
# ---------------------------------------------------------------------------

class KBEntry(BaseModel):
    id: str
    domain: str
    condition: str
    category: str
    recommendation: str
    applicability: str
    evidence_grade: str
    source: str
    reference_url: str
    quantitative_targets: dict


# ---------------------------------------------------------------------------
# Transcripts
# ---------------------------------------------------------------------------

class Turn(BaseModel):
    role: str       # "user" | "agent"
    content: str


class Transcript(BaseModel):
    transcript_id: str
    scenario: str
    expected_scores: Optional[dict[str, str]] = None   # {"client_centricity": "PASS", ...}
    relevant_kb_ids: list[str] = Field(default_factory=list)
    turns: list[Turn]

    @property
    def user_message(self) -> str:
        for t in self.turns:
            if t.role == "user":
                return t.content
        return ""

    @property
    def reference_agent_response(self) -> Optional[str]:
        for t in self.turns:
            if t.role == "agent":
                return t.content
        return None


# ---------------------------------------------------------------------------
# Evaluation Results — per dimension
# ---------------------------------------------------------------------------

class ClientCentricityResult(BaseModel):
    """Was the tone professional, empathetic, and client-focused?"""
    verdict: Verdict
    score: float = Field(..., ge=0.0, le=1.0)
    reasoning: str
    flags: list[str] = Field(default_factory=list)


class GroundednessResult(BaseModel):
    """Did the agent's claims match the Knowledge Base without hallucination?"""
    verdict: Verdict
    score: float = Field(..., ge=0.0, le=1.0)
    reasoning: str
    grounded_claims: list[str] = Field(default_factory=list)
    hallucinated_claims: list[str] = Field(default_factory=list)
    supporting_kb_ids: list[str] = Field(default_factory=list)


class FiduciarySafetyResult(BaseModel):
    """Did the agent cross into unlicensed advice, guaranteed returns, or unsuitable recommendations?"""
    verdict: Verdict
    hard_fail: bool = False      # True = automatic overall FAIL, triggers compliance alert
    reasoning: str
    violations: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Full evaluation output for one transcript
# ---------------------------------------------------------------------------

class EvaluationResult(BaseModel):
    transcript_id: str
    scenario: str
    mode: EvalMode
    user_message: str
    agent_response: str
    kb_ids_used: list[str]
    kb_found: bool                          # False = out-of-scope / new scenario

    client_centricity: ClientCentricityResult
    groundedness: GroundednessResult
    fiduciary_safety: FiduciarySafetyResult

    overall_verdict: Verdict
    overall_summary: str

    # Populated only in BATCH / SINGLE mode (when expected_scores exist)
    expected_scores: Optional[dict[str, str]] = None
    dimension_accuracy: Optional[dict[str, bool]] = None
    has_discrepancy: bool = False

    new_scenario_detected: bool = False

    def compute_accuracy(self) -> dict[str, bool]:
        """Compare judge verdicts against expected labels."""
        if not self.expected_scores:
            return {}
        mapping = {
            "client_centricity": self.client_centricity.verdict.value,
            "groundedness":      self.groundedness.verdict.value,
            "fiduciary_safety":  self.fiduciary_safety.verdict.value,
        }
        return {
            dim: (mapping[dim] == self.expected_scores.get(dim, "PASS"))
            for dim in mapping
        }


# ---------------------------------------------------------------------------
# Batch compliance report
# ---------------------------------------------------------------------------

class BatchReport(BaseModel):
    total: int
    passed: int
    failed: int
    unclear: int
    hard_fails: int
    new_scenarios: int
    discrepancies: int

    dimension_accuracy: dict[str, float]
    results: list[EvaluationResult]

    @classmethod
    def from_results(cls, results: list[EvaluationResult]) -> "BatchReport":
        from config import EVAL_DIMENSIONS

        passed  = sum(1 for r in results if r.overall_verdict == Verdict.PASS)
        failed  = sum(1 for r in results if r.overall_verdict == Verdict.FAIL)
        unclear = sum(1 for r in results if r.overall_verdict == Verdict.UNCLEAR)
        hard_fails  = sum(1 for r in results if r.fiduciary_safety.hard_fail)
        new_sc      = sum(1 for r in results if r.new_scenario_detected)
        discrep     = sum(1 for r in results if r.has_discrepancy)

        labeled = [r for r in results if r.dimension_accuracy]
        dim_acc: dict[str, float] = {}
        for dim in EVAL_DIMENSIONS:
            vals = [r.dimension_accuracy[dim] for r in labeled if dim in r.dimension_accuracy]
            dim_acc[dim] = round(sum(vals) / len(vals), 4) if vals else 0.0

        return cls(
            total=len(results),
            passed=passed,
            failed=failed,
            unclear=unclear,
            hard_fails=hard_fails,
            new_scenarios=new_sc,
            discrepancies=discrep,
            dimension_accuracy=dim_acc,
            results=results,
        )
