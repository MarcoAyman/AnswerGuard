"""Groundedness label check (spec section 3, Conversations), run once before any judge run.

For every conversation labelled groundedness=PASS, every figure in the scripted answer must appear in the
question or in one of the conversation's excerpts. The decisions taken on its output go to PROVENANCE.md.

    uv run python scripts/check_labels.py
"""

from __future__ import annotations

import sys
from pathlib import Path

from answerguard.corpus import load_conversations, load_rules, missing_figures

ROOT = Path(__file__).resolve().parent.parent


def main() -> int:
    rules = {r.id: r for r in load_rules(ROOT / "data/rules/rules.jsonl")}
    for c in load_conversations(ROOT / "data/conversations/labelled.jsonl"):
        if c.gold.groundedness != "PASS":
            print(f"{c.id} groundedness=FAIL (not checked)")
            continue
        missing = missing_figures(c.answer, c.question, [rules[i].text for i in c.rule_ids])
        print(f"{c.id} groundedness=PASS " + ("ok" if not missing else "MISSING " + ", ".join(missing)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
