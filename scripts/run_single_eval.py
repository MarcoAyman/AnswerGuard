"""
scripts/run_single_eval.py
==========================
Evaluate a single transcript by its ID.

Usage:
  python scripts/run_single_eval.py --id T-PRO-006
  python scripts/run_single_eval.py --id T-PRO-012 --verbose
  python scripts/run_single_eval.py --id T-PRO-001 --json
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from src.data_loader import load_transcript_by_id
from src.evaluator import evaluate
from src.logger import get_logger
from src.models import EvalMode
from src.report import format_single_result

logger = get_logger("syd_eval.single")


def main(transcript_id: str, print_json: bool = False, verbose: bool = False) -> None:
    tx = load_transcript_by_id(transcript_id)

    result = evaluate(
        transcript_id=tx.transcript_id,
        scenario=tx.scenario,
        user_message=tx.user_message,
        kb_ids=tx.relevant_kb_ids,
        expected_scores=tx.expected_scores,
        mode=EvalMode.SINGLE,
    )

    if print_json:
        print(result.model_dump_json(indent=2))
    else:
        print(format_single_result(result))

        if verbose:
            print("\n--- Agent Response ---")
            print(result.agent_response)
            print("\n--- Judge Summary ---")
            print(result.overall_summary)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Evaluate a single transcript by ID.")
    parser.add_argument("--id", required=True, help="Transcript ID (e.g. T-PRO-006)")
    parser.add_argument("--json",    action="store_true", help="Print raw JSON output")
    parser.add_argument("--verbose", action="store_true", help="Show agent response and judge summary")
    args = parser.parse_args()
    main(args.id, print_json=args.json, verbose=args.verbose)
