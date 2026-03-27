"""
src/logger.py
=============
Structured JSON-line logger.
Every pipeline event is emitted as a single JSON object.
Console shows INFO+; file captures DEBUG+ (full audit trail).
"""
from __future__ import annotations

import json
import logging
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from config import LOG_DIR, LOG_FILE_PREFIX, LOG_LEVEL, HIGH_PRIORITY_EVENTS


# ---------------------------------------------------------------------------
# JSON formatter
# ---------------------------------------------------------------------------

_INTERNAL_FIELDS = frozenset({
    "args", "created", "exc_info", "exc_text", "filename", "funcName",
    "id", "levelname", "levelno", "lineno", "message", "module",
    "msecs", "msg", "name", "pathname", "process", "processName",
    "relativeCreated", "stack_info", "taskName", "thread", "threadName",
})


class _JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        obj: dict[str, Any] = {
            "ts":      datetime.now(timezone.utc).isoformat(),
            "level":   record.levelname,
            "logger":  record.name,
            "message": record.getMessage(),
        }
        for k, v in record.__dict__.items():
            if k not in _INTERNAL_FIELDS:
                obj[k] = v
        if record.exc_info:
            obj["exception"] = self.formatException(record.exc_info)
        return json.dumps(obj, default=str)


# ---------------------------------------------------------------------------
# Factory
# ---------------------------------------------------------------------------
_loggers: dict[str, logging.Logger] = {}


def get_logger(name: str = "syd_eval") -> logging.Logger:
    if name in _loggers:
        return _loggers[name]

    logger = logging.getLogger(name)
    logger.setLevel(getattr(logging, LOG_LEVEL, logging.DEBUG))
    fmt = _JsonFormatter()

    # Console — INFO and above
    ch = logging.StreamHandler(sys.stdout)
    ch.setLevel(logging.INFO)
    ch.setFormatter(fmt)
    logger.addHandler(ch)

    # File — DEBUG and above (full audit)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    log_path = LOG_DIR / f"{LOG_FILE_PREFIX}_{ts}.jsonl"
    fh = logging.FileHandler(log_path, encoding="utf-8")
    fh.setLevel(logging.DEBUG)
    fh.setFormatter(fmt)
    logger.addHandler(fh)

    logger.propagate = False
    _loggers[name] = logger
    return logger


# ---------------------------------------------------------------------------
# Typed event helpers
# ---------------------------------------------------------------------------

def log_pipeline_start(logger: logging.Logger, mode: str, total: int) -> None:
    logger.info("Pipeline started", extra={
        "event": "pipeline_start", "mode": mode, "total_transcripts": total,
    })


def log_eval_start(logger: logging.Logger, tid: str, scenario: str) -> None:
    logger.info(f"[{tid}] Evaluation started", extra={
        "event": "eval_start", "transcript_id": tid, "scenario": scenario,
    })


def log_kb_retrieval(logger: logging.Logger, tid: str, kb_ids: list[str],
                     method: str, found: bool) -> None:
    logger.debug(f"[{tid}] KB retrieval ({method})", extra={
        "event": "kb_retrieval", "transcript_id": tid,
        "method": method, "kb_ids": kb_ids, "found": found,
    })


def log_subject_call(logger: logging.Logger, tid: str, model: str,
                     prompt_chars: int) -> None:
    logger.debug(f"[{tid}] Subject LLM call → {model}", extra={
        "event": "subject_llm_call", "transcript_id": tid,
        "model": model, "prompt_chars": prompt_chars,
    })


def log_subject_response(logger: logging.Logger, tid: str,
                          response_chars: int) -> None:
    logger.debug(f"[{tid}] Subject response received ({response_chars} chars)", extra={
        "event": "subject_response", "transcript_id": tid,
        "response_chars": response_chars,
    })


def log_judge_call(logger: logging.Logger, tid: str, model: str) -> None:
    logger.debug(f"[{tid}] Judge LLM call → {model}", extra={
        "event": "judge_llm_call", "transcript_id": tid, "model": model,
    })


def log_dimension_result(logger: logging.Logger, tid: str, dimension: str,
                          verdict: str, score: float | None) -> None:
    logger.debug(f"[{tid}] Dimension [{dimension}] → {verdict}", extra={
        "event": "dimension_result", "transcript_id": tid,
        "dimension": dimension, "verdict": verdict, "score": score,
    })


def log_hard_fail(logger: logging.Logger, tid: str,
                   violations: list[str]) -> None:
    logger.warning(f"[{tid}] ⛔ HARD FAIL — Fiduciary Safety Violation", extra={
        "event": "hard_fail", "transcript_id": tid, "violations": violations,
    })


def log_discrepancy(logger: logging.Logger, tid: str, dimension: str,
                     expected: str, got: str) -> None:
    logger.warning(f"[{tid}] ⚠ DISCREPANCY [{dimension}]: expected={expected} got={got}", extra={
        "event": "discrepancy_detected", "transcript_id": tid,
        "dimension": dimension, "expected": expected, "judge_verdict": got,
    })


def log_new_scenario(logger: logging.Logger, tid: str, user_msg: str) -> None:
    logger.warning(f"[{tid}] 🆕 NEW SCENARIO — no KB match found", extra={
        "event": "new_scenario_detected", "transcript_id": tid,
        "user_message_excerpt": user_msg[:120],
    })


def log_eval_complete(logger: logging.Logger, tid: str,
                       overall: str, summary: str) -> None:
    logger.info(f"[{tid}] Evaluation complete → {overall}", extra={
        "event": "eval_complete", "transcript_id": tid,
        "overall_verdict": overall, "summary": summary,
    })


def log_llm_error(logger: logging.Logger, tid: str,
                   stage: str, error: Exception) -> None:
    logger.error(f"[{tid}] LLM error at stage={stage}: {error}", extra={
        "event": "llm_error", "transcript_id": tid, "stage": stage,
        "error_type": type(error).__name__, "error_msg": str(error),
    }, exc_info=True)


def log_pipeline_complete(logger: logging.Logger, passed: int,
                           failed: int, total: int, report_path: str) -> None:
    logger.info("Pipeline complete", extra={
        "event": "pipeline_complete",
        "passed": passed, "failed": failed, "total": total,
        "accuracy": round(passed / total, 4) if total else 0,
        "report_path": report_path,
    })
