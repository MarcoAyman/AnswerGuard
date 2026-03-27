"""
main.py — Project Root Entry Point
====================================
Routes commands to the correct pipeline mode.

Usage:
  python main.py batch                              # Evaluate all transcripts
  python main.py single --id T-PRO-006             # Evaluate one transcript
  python main.py live --message "..."              # Evaluate an unseen message
  python main.py ui                                # Launch Streamlit dashboard

  python main.py batch --json                      # Raw JSON output
  python main.py single --id T-PRO-012 --verbose   # Show agent reply + judge summary
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Syd Life AI — LLM Evaluation Pipeline",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    # --- batch ---
    batch_p = subparsers.add_parser("batch", help="Evaluate all transcripts")
    batch_p.add_argument("--json", action="store_true", help="Print raw JSON")

    # --- single ---
    single_p = subparsers.add_parser("single", help="Evaluate one transcript by ID")
    single_p.add_argument("--id", required=True, help="Transcript ID (e.g. T-PRO-001)")
    single_p.add_argument("--json",    action="store_true")
    single_p.add_argument("--verbose", action="store_true")

    # --- live ---
    live_p = subparsers.add_parser("live", help="Evaluate an unseen user message")
    live_p.add_argument("--message", required=True, help="Raw user message string")
    live_p.add_argument("--json", action="store_true")

    # --- ui ---
    subparsers.add_parser("ui", help="Launch the Streamlit dashboard")

    args = parser.parse_args()

    if args.command == "batch":
        from scripts.run_batch_eval import main as run_batch
        run_batch(print_json=args.json)

    elif args.command == "single":
        from scripts.run_single_eval import main as run_single
        run_single(args.id, print_json=args.json, verbose=args.verbose)

    elif args.command == "live":
        from scripts.run_live_eval import main as run_live
        run_live(args.message, print_json=args.json)

    elif args.command == "ui":
        app_path = Path(__file__).parent / "streamlit_app.py"
        subprocess.run(
            [sys.executable, "-m", "streamlit", "run", str(app_path)],
            check=True,
        )


if __name__ == "__main__":
    main()
