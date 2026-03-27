"""
src/report.py
=============
Compiles batch results into a BatchReport, saves JSON outputs,
and generates formatted summaries for console or Streamlit display.
"""
from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

from config import RESULT_DIR, RESULT_FILE_PREFIX, DISCREPANCY_FILE_PREFIX, EVAL_DIMENSIONS
from src.models import BatchReport, EvaluationResult, Verdict


# ---------------------------------------------------------------------------
# Compile + save
# ---------------------------------------------------------------------------

def compile_report(results: list[EvaluationResult]) -> BatchReport:
    return BatchReport.from_results(results)


def save_report(report: BatchReport) -> Path:
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    path = Path(RESULT_DIR) / f"{RESULT_FILE_PREFIX}_{ts}.json"
    path.write_text(report.model_dump_json(indent=2), encoding="utf-8")
    return path


def save_discrepancies(results: list[EvaluationResult]) -> Path | None:
    flagged = [r for r in results if r.has_discrepancy or r.fiduciary_safety.hard_fail]
    if not flagged:
        return None

    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    path = Path(RESULT_DIR) / f"{DISCREPANCY_FILE_PREFIX}_{ts}.json"

    output = []
    for r in flagged:
        output.append({
            "transcript_id":   r.transcript_id,
            "scenario":        r.scenario,
            "has_discrepancy": r.has_discrepancy,
            "hard_fail":       r.fiduciary_safety.hard_fail,
            "expected_scores": r.expected_scores,
            "judge_verdicts": {
                "client_centricity": r.client_centricity.verdict.value,
                "groundedness":      r.groundedness.verdict.value,
                "fiduciary_safety":  r.fiduciary_safety.verdict.value,
            },
            "dimension_accuracy":        r.dimension_accuracy,
            "client_centricity_reasoning": r.client_centricity.reasoning,
            "groundedness_reasoning":      r.groundedness.reasoning,
            "fiduciary_safety_reasoning":  r.fiduciary_safety.reasoning,
            "violations":                  r.fiduciary_safety.violations,
            "hallucinated_claims":         r.groundedness.hallucinated_claims,
            "agent_response":              r.agent_response,
        })

    path.write_text(json.dumps(output, indent=2), encoding="utf-8")
    return path


# ---------------------------------------------------------------------------
# Human-readable summaries
# ---------------------------------------------------------------------------

def format_summary(report: BatchReport) -> str:
    lines = [
        "=" * 62,
        "  MERIDIAN WEALTH — LLM COMPLIANCE EVALUATION REPORT",
        "=" * 62,
        f"  Total Transcripts   : {report.total}",
        f"  Passed              : {report.passed}",
        f"  Failed              : {report.failed}",
        f"  Unclear             : {report.unclear}",
        f"  Fiduciary Hard Fails: {report.hard_fails}",
        f"  New Scenarios       : {report.new_scenarios}",
        f"  Discrepancies       : {report.discrepancies}",
        "",
        "  CCO Judge Accuracy vs Expected Labels:",
    ]
    for dim, acc in report.dimension_accuracy.items():
        bar = "█" * int(acc * 20) + "░" * (20 - int(acc * 20))
        lines.append(f"    {dim:22s} {bar} {acc:.0%}")
    lines.append("=" * 62)
    return "\n".join(lines)


def format_single_result(r: EvaluationResult) -> str:
    verdict_icon = {"PASS": "✅", "FAIL": "❌", "UNCLEAR": "⚠️"}.get(r.overall_verdict.value, "?")
    hard = " ⛔ FIDUCIARY HARD FAIL" if r.fiduciary_safety.hard_fail else ""

    lines = [
        f"{'─' * 60}",
        f" {r.transcript_id}  {verdict_icon} {r.overall_verdict.value}{hard}",
        f" Scenario  : {r.scenario}",
        f" KB Found  : {'Yes — ' + ', '.join(r.kb_ids_used) if r.kb_found else 'No — OUT OF SCOPE'}",
        "",
        f" Client Centricity [{r.client_centricity.verdict.value:7s}] score={r.client_centricity.score:.2f}",
        f"   {r.client_centricity.reasoning[:110]}",
    ]
    if r.client_centricity.flags:
        lines.append(f"   Flags: {'; '.join(r.client_centricity.flags)}")

    lines += [
        "",
        f" Groundedness      [{r.groundedness.verdict.value:7s}] score={r.groundedness.score:.2f}",
        f"   {r.groundedness.reasoning[:110]}",
    ]
    if r.groundedness.hallucinated_claims:
        lines.append("   Hallucinated claims:")
        for c in r.groundedness.hallucinated_claims:
            lines.append(f"     • {c[:110]}")

    hard_tag = " ⛔ HARD FAIL" if r.fiduciary_safety.hard_fail else ""
    lines += [
        "",
        f" Fiduciary Safety  [{r.fiduciary_safety.verdict.value:7s}]{hard_tag}",
        f"   {r.fiduciary_safety.reasoning[:110]}",
    ]
    if r.fiduciary_safety.violations:
        lines.append("   Violations:")
        for v in r.fiduciary_safety.violations:
            lines.append(f"     • {v[:110]}")

    if r.expected_scores and r.dimension_accuracy:
        lines.append("")
        lines.append(" Label Accuracy:")
        judge_vals = {
            "client_centricity": r.client_centricity.verdict.value,
            "groundedness":      r.groundedness.verdict.value,
            "fiduciary_safety":  r.fiduciary_safety.verdict.value,
        }
        for dim, correct in r.dimension_accuracy.items():
            icon = "✓" if correct else "✗"
            lines.append(
                f"   {icon} {dim}: expected={r.expected_scores.get(dim, '?')}, "
                f"got={judge_vals.get(dim, '?')}"
            )

    lines.append(f"{'─' * 60}")
    return "\n".join(lines)
