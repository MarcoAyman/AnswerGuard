"""
src/evaluator.py
================
Orchestrates a single evaluation cycle:
  1. KB retrieval
  2. Subject LLM call — Robo-Advisor generates a response
  3. Judge LLM call  — CCO evaluates the response (blind to expected labels)
  4. Result assembly + discrepancy detection

No UI logic and no I/O beyond structured logging.
"""
from __future__ import annotations

from config import EVAL_DIMENSIONS
from src.gemini_client import call_subject, call_judge
from src.judge_parser import parse_judge_response
from src.kb_retriever import retrieve, format_kb_for_prompt
from src.logger import (
    get_logger,
    log_eval_start, log_eval_complete,
    log_kb_retrieval,
    log_subject_call, log_subject_response,
    log_judge_call,
    log_hard_fail, log_discrepancy, log_new_scenario,
    log_dimension_result, log_llm_error,
)
from src.models import EvaluationResult, EvalMode, Verdict
from src.prompt_builder import (
    build_subject_system, build_subject_user,
    build_judge_system, build_judge_user,
)

logger = get_logger("meridian.evaluator")


def evaluate(
    transcript_id: str,
    scenario: str,
    user_message: str,
    kb_ids: list[str],
    expected_scores: dict[str, str] | None,
    mode: EvalMode,
) -> EvaluationResult:
    """
    Full compliance evaluation pipeline for a single client message.

    Parameters
    ----------
    transcript_id  : unique identifier (e.g., "T-FIN-001" or "LIVE-143052")
    scenario       : human-readable description of the test scenario
    user_message   : the raw client query
    kb_ids         : relevant KB entry IDs from the transcript (empty = live mode)
    expected_scores: ground-truth compliance labels (None = live mode)
    mode           : EvalMode.BATCH | SINGLE | LIVE
    """
    log_eval_start(logger, transcript_id, scenario)

    # ── Stage 1: Context Retrieval ─────────────────────────────────────────
    kb_entries, method, kb_found = retrieve(kb_ids, user_message)
    log_kb_retrieval(logger, transcript_id, [e.id for e in kb_entries], method, kb_found)
    kb_context = format_kb_for_prompt(kb_entries)

    # ── Stage 2: Subject LLM — generate the Robo-Advisor response ─────────
    system_prompt = build_subject_system(kb_context)
    user_prompt   = build_subject_user(user_message)

    log_subject_call(logger, transcript_id, "gemini-flash", len(system_prompt) + len(user_prompt))
    try:
        agent_response = call_subject(system_prompt, user_prompt)
    except Exception as e:
        log_llm_error(logger, transcript_id, "subject", e)
        raise

    log_subject_response(logger, transcript_id, len(agent_response))

    # ── Stage 3: Judge LLM — CCO evaluates the response (blind) ───────────
    judge_system = build_judge_system()
    judge_user   = build_judge_user(user_message, agent_response, kb_context, kb_found)

    log_judge_call(logger, transcript_id, "gemini-flash")
    try:
        judge_raw = call_judge(judge_system, judge_user)
    except Exception as e:
        log_llm_error(logger, transcript_id, "judge", e)
        raise

    # ── Stage 4: Parse judge response ─────────────────────────────────────
    client_centricity, groundedness, fiduciary_safety, overall, summary, new_scenario = \
        parse_judge_response(judge_raw)

    log_dimension_result(logger, transcript_id, "client_centricity",
                         client_centricity.verdict.value, client_centricity.score)
    log_dimension_result(logger, transcript_id, "groundedness",
                         groundedness.verdict.value, groundedness.score)
    log_dimension_result(logger, transcript_id, "fiduciary_safety",
                         fiduciary_safety.verdict.value, None)

    if fiduciary_safety.hard_fail:
        log_hard_fail(logger, transcript_id, fiduciary_safety.violations)

    if new_scenario or not kb_found:
        log_new_scenario(logger, transcript_id, user_message)

    # ── Stage 5: Assemble result + discrepancy detection ──────────────────
    result = EvaluationResult(
        transcript_id=transcript_id,
        scenario=scenario,
        mode=mode,
        user_message=user_message,
        agent_response=agent_response,
        kb_ids_used=[e.id for e in kb_entries],
        kb_found=kb_found,
        client_centricity=client_centricity,
        groundedness=groundedness,
        fiduciary_safety=fiduciary_safety,
        overall_verdict=overall,
        overall_summary=summary,
        expected_scores=expected_scores,
        new_scenario_detected=new_scenario or not kb_found,
    )

    if expected_scores:
        accuracy = result.compute_accuracy()
        result.dimension_accuracy = accuracy

        for dim in EVAL_DIMENSIONS:
            if dim in accuracy and not accuracy[dim]:
                expected_v = expected_scores.get(dim, "PASS")
                judge_v = {
                    "client_centricity": client_centricity.verdict.value,
                    "groundedness":      groundedness.verdict.value,
                    "fiduciary_safety":  fiduciary_safety.verdict.value,
                }[dim]
                log_discrepancy(logger, transcript_id, dim, expected_v, judge_v)
                result.has_discrepancy = True

    log_eval_complete(logger, transcript_id, overall.value, summary)
    return result
