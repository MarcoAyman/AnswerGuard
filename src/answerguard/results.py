"""README numbers from a real eval run only (spec section 3, Results). `answerguard readme` reads the latest eval
run, writes docs/results/latest.json, copies that run to docs/results/example_run/ and rewrites the README block
between the markers. No number in the README is typed by hand. The tables reuse the dashboard's row builders, so
the README and the Judge eval page show the same labels and figures."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

from answerguard.manifest import stage_dir_name
from answerguard.models import StageManifest, load_settings
from answerguard.stage_view import check_rows, dimension_rows, list_runs, na, run_kind

BEGIN, END = "<!-- results:begin -->", "<!-- results:end -->"
FORMAT = "answerguard.results/1"
METRIC_KEYS = ("dimensions", "decision", "decision_judge_only", "hard_fail", "retrieval", "judge_retrieval", "caveat")


def latest_eval_run(runs_root: Path) -> Path | None:
    for run_dir in list_runs(runs_root):
        if run_kind(run_dir) == "eval" and (run_dir / stage_dir_name(6) / "metrics.json").exists():
            return run_dir
    return None


def collect(run_dir: Path, advisor_models: dict[str, str]) -> dict:
    metrics = json.loads((run_dir / stage_dir_name(6) / "metrics.json").read_text(encoding="utf-8"))
    load = StageManifest.model_validate_json(
        (run_dir / stage_dir_name(0) / "manifest.json").read_text(encoding="utf-8")
    )
    return {
        "format": FORMAT,
        "run_id": metrics["run_id"],
        "date": load.started.date().isoformat(),
        "git_sha": load.git_sha,
        "provider": metrics["provider"],
        "judge_model": metrics["judge_model"],
        "advisor_model": advisor_models.get(metrics["provider"]),
        "labelled_sha256": metrics["labelled_sha256"],
        "rules": load.counts["rules"],
        "conversations": load.counts["conversations"],
        "pass_threshold": metrics["pass_threshold"],
        "top_k": metrics["retrieval"]["k"],
        "judge_top_k": metrics["judge_retrieval"]["k"],
        "metrics": {k: metrics[k] for k in METRIC_KEYS},
    }


def _table(rows: list[dict]) -> list[str]:
    head = list(rows[0])
    lines = ["| " + " | ".join(head) + " |", "|" + "---|" * len(head)]
    return lines + ["| " + " | ".join(str(r[h]) for h in head) + " |" for r in rows]


def render(r: dict) -> str:
    m = r["metrics"]
    lines = [
        "| Run | Value |",
        "|---|---|",
        f"| Eval run | `{r['run_id']}` ({r['date']}, git `{r['git_sha']}`) |",
        f"| Provider | {r['provider']}: judge `{r['judge_model']}`, advisor `{na(r['advisor_model'])}` "
        "(the advisor runs in `make ask`; `eval` judges the scripted answers) |",
        f"| Data | {r['conversations']} labelled conversations, {r['rules']} SEC/FINRA/IRS excerpts, "
        f"labelled.jsonl sha256 `{r['labelled_sha256'][:12]}` |",
        f"| Judge rule | score 1-5 per dimension, PASS iff score >= {r['pass_threshold']} |",
        f"| Evidence | advisor: BM25 top-{r['top_k']} on the question; judge: its own BM25 top-{r['judge_top_k']} "
        "on question + answer |",
        "",
    ]
    lines += ["Judge vs gold per dimension; FAIL is the positive class (TP: gold FAIL and judge FAIL).", ""]
    lines += _table(dimension_rows(m)) + [""] + _table(check_rows(m)) + ["", m["caveat"]]
    return "\n".join(lines)


def replace_block(text: str, block: str) -> str:
    i, j = text.find(BEGIN), text.find(END)
    if i < 0 or j < i:
        raise ValueError("README results markers not found")
    return text[: i + len(BEGIN)] + "\n" + block + "\n" + text[j:]


def write_results(root: Path, runs_root: Path) -> Path:
    run_dir = latest_eval_run(runs_root)
    if run_dir is None:
        raise SystemExit("no finished eval run under runs/: run make eval first")
    settings = load_settings(root / "config/settings.yaml")
    results = collect(run_dir, {name: p.advisor_model for name, p in settings.profiles.items()})
    out = root / "docs/results"
    out.mkdir(parents=True, exist_ok=True)
    (out / "latest.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
    example = out / "example_run"
    if example.exists():
        shutil.rmtree(example)
    shutil.copytree(run_dir, example)
    readme = root / "README.md"
    readme.write_text(replace_block(readme.read_text(encoding="utf-8"), render(results)), encoding="utf-8")
    return run_dir
