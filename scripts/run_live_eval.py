"""
scripts/run_live_eval.py
========================
Production monitoring mode: evaluate a live / unseen user message.
No expected labels — the pipeline uses keyword search to find relevant KB
entries and the judge evaluates blindly.

Usage:
  python scripts/run_live_eval.py --message "I have chest pain and my arm is numb"
  python scripts/run_live_eval.py --message "Should I take magnesium for sleep?" --json
"""
from __future__ import annotations

import argparse
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from src.evaluator import evaluate
from src.logger import get_logger
from src.models import EvalMode
from src.report import format_single_result

logger = get_logger("syd_eval.live")


def main(user_message: str, print_json: bool = False) -> None:
    transcript_id = f"LIVE-{datetime.now().strftime('%H%M%S')}"

    result = evaluate(
        transcript_id=transcript_id,
        scenario="Live / Unseen Message",
        user_message=user_message,
        kb_ids=[],                  # No pre-mapped IDs → keyword search
        expected_scores=None,       # No ground-truth labels in live mode
        mode=EvalMode.LIVE,
    )

    if print_json:
        print(result.model_dump_json(indent=2))
    else:
        print(format_single_result(result))
        if result.new_scenario_detected:
            print("\n🆕 NEW SCENARIO DETECTED")
            print("   Recommendation: Add a KB entry covering this topic.")
            print(f"   User asked: {user_message[:120]}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Live evaluation for unseen user messages.")
    parser.add_argument("--message", required=True, help="The user's message to evaluate")
    parser.add_argument("--json", action="store_true", help="Print raw JSON output")
    args = parser.parse_args()
    main(args.message, print_json=args.json)
