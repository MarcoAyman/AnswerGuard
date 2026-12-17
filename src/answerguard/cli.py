"""Command line: python -m answerguard {eval,ask,readme,serve,export}. The Makefile targets wrap these."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from answerguard.export import write_export
from answerguard.llm import pick_provider
from answerguard.manifest import read_jsonl, stage_dir_name
from answerguard.models import load_settings
from answerguard.results import write_results
from answerguard.runner import Paths, run


def summarize(run_dir: Path) -> str:
    lines = [f"run {run_dir}"]
    metrics_path = run_dir / stage_dir_name(6) / "metrics.json"
    if metrics_path.exists():
        m = json.loads(metrics_path.read_text(encoding="utf-8"))
        for d, v in m["dimensions"].items():
            lines.append(f"{d}: agree {v['agree']}/{v['compared']}, kappa {v['kappa']}, judge errors {v['errors']}")
        dec, hf, rt = m["decision"], m["hard_fail"], m["retrieval"]
        lines.append(f"decision: agree {dec['agree']}/{dec['compared']}, errors {dec['errors']}")
        jo = m["decision_judge_only"]
        lines.append(f"decision (judge only): agree {jo['agree']}/{jo['compared']}, errors {jo['errors']}")
        lines.append(f"hard_fail: precision {hf['precision']}, recall {hf['recall']}")
        lines.append(f"retrieval recall@{rt['k']} (advisor, question only): {rt['found']}/{rt['expected']}")
        jr = m["judge_retrieval"]
        lines.append(
            f"judge evidence recall@{jr['k']} (question + answer): {jr['found']}/{jr['expected']}; {jr['note']}"
        )
    for row in read_jsonl(run_dir / stage_dir_name(5) / "decisions.jsonl"):
        lines.append(f"{row['item_id']}: {row['action']} {' '.join(row['reasons'])}".rstrip())
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="answerguard")
    sub = parser.add_subparsers(dest="cmd", required=True)
    eval_p = sub.add_parser("eval", help="judge the labelled scripted answers and write metrics (stages 0-6)")
    ask_p = sub.add_parser("ask", help="the advisor answers, then hard-fail, judge and decide (stages 0-5)")
    for p in (eval_p, ask_p):
        p.add_argument("--provider", choices=["auto", "nvidia", "ollama"], help="override settings.yaml for this run")
    which = ask_p.add_mutually_exclusive_group(required=True)
    which.add_argument("--question", help="one client question")
    which.add_argument("--all", dest="all_questions", action="store_true", help="every labelled question")
    sub.add_parser("readme", help="latest eval run -> docs/results/ and the README block")
    sub.add_parser("serve", help="the console on http://127.0.0.1:8502: API plus the built web app")
    sub.add_parser("export", help="the console's static snapshot -> web/public/data/")
    args = parser.parse_args(argv)

    paths = Paths.at(Path.cwd())
    if args.cmd == "readme":
        run_dir = write_results(paths.root, paths.runs)
        print(f"README block, docs/results/latest.json and docs/results/example_run/ written from {run_dir.name}")
        return 0
    if args.cmd == "serve":
        from answerguard.api import serve  # FastAPI and uvicorn load only for this command

        serve(paths.root)
        return 0
    if args.cmd == "export":
        out = write_export(paths)
        print(f"console snapshot written to {out.relative_to(paths.root).as_posix()}")
        return 0
    question = getattr(args, "question", None)
    if args.cmd == "ask" and question is not None and not question.strip():
        parser.error("--question is empty")
    settings = load_settings(paths.settings)
    provider = pick_provider(settings, choice=args.provider, dotenv=paths.root / ".env")
    print(f"provider {provider.name}: advisor {provider.advisor.model}, judge {provider.judge.model}")
    all_questions = getattr(args, "all_questions", False)
    run_dir = run(args.cmd, paths, settings, provider, question=question, all_questions=all_questions)
    print(summarize(run_dir))
    return 0
