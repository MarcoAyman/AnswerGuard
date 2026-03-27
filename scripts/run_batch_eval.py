"""
scripts/run_batch_eval.py
=========================
Run the full evaluation pipeline against all transcripts in transcripts.json.
Saves a batch report + discrepancy file to results/.

Usage:
  python scripts/run_batch_eval.py
  python scripts/run_batch_eval.py --json          # print raw JSON report
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

# Ensure project root is on path when run as a script
sys.path.insert(0, str(Path(__file__).parent.parent))

from src.data_loader import load_transcripts
from src.evaluator import evaluate
from src.logger import get_logger, log_pipeline_start, log_pipeline_complete
from src.models import EvalMode
from src.report import (
    compile_report, save_report, save_discrepancies, format_summary,
)

logger = get_logger("syd_eval.batch")


def main(print_json: bool = False) -> None:
    transcripts = load_transcripts()
    log_pipeline_start(logger, "batch", len(transcripts))

    results = []
    for tx in transcripts:
        result = evaluate(
            transcript_id=tx.transcript_id,
            scenario=tx.scenario,
            user_message=tx.user_message,
            kb_ids=tx.relevant_kb_ids,
            expected_scores=tx.expected_scores,
            mode=EvalMode.BATCH,
        )
        results.append(result)

    report = compile_report(results)
    report_path = save_report(report)
    discrep_path = save_discrepancies(results)

    log_pipeline_complete(logger, report.passed, report.failed, report.total, str(report_path))

    if print_json:
        print(report.model_dump_json(indent=2))
    else:
        print(format_summary(report))
        if discrep_path:
            print(f"\n⚠  Discrepancy file saved: {discrep_path}")
        print(f"\n📄 Full report saved: {report_path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run batch evaluation on all transcripts.")
    parser.add_argument("--json", action="store_true", help="Output raw JSON report to stdout")
    args = parser.parse_args()
    main(print_json=args.json)
