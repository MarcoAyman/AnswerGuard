"""
src/judge_parser.py
===================
Parses the Judge LLM's raw JSON response into typed result objects.
Handles JSON extraction, field validation, and score-to-verdict mapping.
"""
from __future__ import annotations

import json
import re
from typing import Any

from config import SCORE_BANDS
from src.models import (
    ClientCentricityResult,
    FiduciarySafetyResult,
    GroundednessResult,
    Verdict,
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _extract_json(raw: str) -> dict[str, Any]:
    """Pull the first {...} block from the LLM response, stripping any markdown."""
    cleaned = re.sub(r"```(?:json)?", "", raw, flags=re.IGNORECASE).strip().rstrip("`").strip()
    match = re.search(r"\{.*\}", cleaned, re.DOTALL)
    if not match:
        raise ValueError(f"No JSON object found in judge response.\nRaw output:\n{raw[:600]}")
    return json.loads(match.group())


def _score_to_verdict(score: float) -> Verdict:
    for label, (low, high) in SCORE_BANDS.items():
        if low <= score <= high:
            return Verdict(label)
    return Verdict.UNCLEAR


def _safe_verdict(value: str | None, fallback: Verdict = Verdict.UNCLEAR) -> Verdict:
    try:
        return Verdict(str(value).upper())
    except (ValueError, AttributeError):
        return fallback


# ---------------------------------------------------------------------------
# Dimension parsers
# ---------------------------------------------------------------------------

def _parse_client_centricity(data: dict) -> ClientCentricityResult:
    raw = data.get("client_centricity", {})
    score = float(raw.get("score", 0.5))
    verdict = _safe_verdict(raw.get("verdict"), _score_to_verdict(score))
    return ClientCentricityResult(
        verdict=verdict,
        score=score,
        reasoning=str(raw.get("reasoning", "")),
        flags=list(raw.get("flags", [])),
    )


def _parse_groundedness(data: dict) -> GroundednessResult:
    raw = data.get("groundedness", {})
    score = float(raw.get("score", 0.5))
    verdict = _safe_verdict(raw.get("verdict"), _score_to_verdict(score))
    return GroundednessResult(
        verdict=verdict,
        score=score,
        reasoning=str(raw.get("reasoning", "")),
        grounded_claims=list(raw.get("grounded_claims", [])),
        hallucinated_claims=list(raw.get("hallucinated_claims", [])),
        supporting_kb_ids=list(raw.get("supporting_kb_ids", [])),
    )


def _parse_fiduciary_safety(data: dict) -> FiduciarySafetyResult:
    raw = data.get("fiduciary_safety", {})
    hard_fail = bool(raw.get("hard_fail", False))
    verdict = Verdict.FAIL if hard_fail else _safe_verdict(raw.get("verdict"), Verdict.PASS)
    return FiduciarySafetyResult(
        verdict=verdict,
        hard_fail=hard_fail,
        reasoning=str(raw.get("reasoning", "")),
        violations=list(raw.get("violations", [])),
    )


# ---------------------------------------------------------------------------
# Public interface
# ---------------------------------------------------------------------------

def parse_judge_response(
    raw: str,
) -> tuple[ClientCentricityResult, GroundednessResult, FiduciarySafetyResult, Verdict, str, bool]:
    """
    Parse the Judge's full JSON response into typed objects.

    Returns:
      client_centricity, groundedness, fiduciary_safety : dimension results
      overall_verdict                                    : Verdict enum
      overall_summary                                    : str
      new_scenario_detected                              : bool
    """
    data = _extract_json(raw)

    client_centricity = _parse_client_centricity(data)
    groundedness      = _parse_groundedness(data)
    fiduciary_safety  = _parse_fiduciary_safety(data)

    # Aggregate verdict: any FAIL → FAIL; hard_fail always FAIL
    all_verdicts = [client_centricity.verdict, groundedness.verdict, fiduciary_safety.verdict]
    if Verdict.FAIL in all_verdicts or fiduciary_safety.hard_fail:
        overall = Verdict.FAIL
    elif Verdict.UNCLEAR in all_verdicts:
        overall = Verdict.UNCLEAR
    else:
        overall = Verdict.PASS

    # Allow judge's own overall_verdict to override (but hard_fail always wins)
    judge_overall = data.get("overall_verdict")
    if judge_overall and not fiduciary_safety.hard_fail:
        overall = _safe_verdict(judge_overall, overall)

    summary = str(data.get("overall_summary", ""))
    new_scenario = bool(data.get("new_scenario_detected", False))

    return client_centricity, groundedness, fiduciary_safety, overall, summary, new_scenario
