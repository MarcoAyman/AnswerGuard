"""
src/kb_retriever.py
===================
Knowledge Base retrieval module.
Two modes:
  1. ID-based lookup  — used when transcript.relevant_kb_ids is populated
  2. Keyword search   — used for live/unseen messages with no pre-mapped IDs

Returns a (list[KBEntry], method_used, found) tuple.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Literal

from config import (
    KB_PATH,
    KB_SEARCH_FIELDS,
    KB_KEYWORD_MIN_SCORE,
    KB_MAX_INJECT_ENTRIES,
)
from src.models import KBEntry


# ---------------------------------------------------------------------------
# Internal: load KB once at module level
# ---------------------------------------------------------------------------

def _load_kb() -> list[KBEntry]:
    raw = json.loads(Path(KB_PATH).read_text(encoding="utf-8"))
    return [KBEntry(**e) for e in raw]


_KB_CACHE: list[KBEntry] | None = None


def get_kb() -> list[KBEntry]:
    global _KB_CACHE
    if _KB_CACHE is None:
        _KB_CACHE = _load_kb()
    return _KB_CACHE


# ---------------------------------------------------------------------------
# Mode 1: ID-based lookup
# ---------------------------------------------------------------------------

def retrieve_by_ids(kb_ids: list[str]) -> list[KBEntry]:
    """Return only the KB entries whose IDs are in the provided list."""
    kb = get_kb()
    id_set = set(kb_ids)
    return [e for e in kb if e.id in id_set]


# ---------------------------------------------------------------------------
# Mode 2: Keyword search
# ---------------------------------------------------------------------------

def _tokenize(text: str) -> set[str]:
    """Lowercase, strip punctuation, split on whitespace."""
    text = re.sub(r"[^a-z0-9\s]", " ", text.lower())
    return set(text.split())


def _entry_tokens(entry: KBEntry) -> set[str]:
    """Concatenate searchable fields of a KB entry into one token set."""
    parts = [getattr(entry, f, "") for f in KB_SEARCH_FIELDS]
    return _tokenize(" ".join(str(p) for p in parts))


def keyword_search(user_message: str) -> list[KBEntry]:
    """
    Score each KB entry by Jaccard similarity against the user message tokens.
    Returns up to KB_MAX_INJECT_ENTRIES entries above KB_KEYWORD_MIN_SCORE,
    sorted by relevance descending.
    """
    query_tokens = _tokenize(user_message)
    if not query_tokens:
        return []

    scored: list[tuple[float, KBEntry]] = []
    for entry in get_kb():
        entry_tok = _entry_tokens(entry)
        intersection = query_tokens & entry_tok
        union = query_tokens | entry_tok
        score = len(intersection) / len(union) if union else 0.0
        if score >= KB_KEYWORD_MIN_SCORE:
            scored.append((score, entry))

    scored.sort(key=lambda x: x[0], reverse=True)
    return [e for _, e in scored[:KB_MAX_INJECT_ENTRIES]]


# ---------------------------------------------------------------------------
# Public interface
# ---------------------------------------------------------------------------

RetrievalMethod = Literal["id_lookup", "keyword_search", "none"]


def retrieve(
    kb_ids: list[str],
    user_message: str,
) -> tuple[list[KBEntry], RetrievalMethod, bool]:
    """
    Main retrieval function used by the evaluator.

    Strategy:
      - If kb_ids provided → use ID lookup (known transcript)
      - Else → fall back to keyword search (live/unseen message)

    Returns:
      entries  : list of relevant KBEntry objects
      method   : which strategy was used
      found    : True if at least one entry was found
    """
    if kb_ids:
        entries = retrieve_by_ids(kb_ids)
        if entries:
            return entries, "id_lookup", True
        # IDs provided but not found — fall through to keyword search
        # (defensive: handles typos or stale IDs)

    entries = keyword_search(user_message)
    if entries:
        return entries, "keyword_search", True

    return [], "none", False


# ---------------------------------------------------------------------------
# Formatting for prompt injection
# ---------------------------------------------------------------------------

def format_kb_for_prompt(entries: list[KBEntry]) -> str:
    """
    Render KB entries as a structured, LLM-readable block.
    Each entry shows ID, domain, condition, recommendation, and
    quantitative targets — the numbers the judge checks against.
    """
    if not entries:
        return "No relevant Knowledge Base entries found for this topic."

    lines: list[str] = []
    for e in entries:
        lines.append(f"[{e.id}] {e.domain} — {e.condition}")
        lines.append(f"  Category     : {e.category}")
        lines.append(f"  Applicability: {e.applicability}")
        lines.append(f"  Recommendation: {e.recommendation}")
        lines.append(f"  Evidence Grade: {e.evidence_grade}")
        lines.append(f"  Source: {e.source}")
        if e.quantitative_targets:
            lines.append("  Quantitative Targets:")
            for k, v in e.quantitative_targets.items():
                lines.append(f"    - {k}: {v}")
        lines.append("")
    return "\n".join(lines)
