import json
import re
import shutil

import pytest

from answerguard import cli
from answerguard.llm import Provider
from answerguard.models import load_settings
from answerguard.results import BEGIN, END, render, replace_block, write_results
from answerguard.runner import Paths, run
from fakes import ROOT, FakeLLM, judge_json

DIMS = ("groundedness", "client_focus", "fiduciary_safety")
EMPTY = {"tp": 0, "fn": 0, "fp": 0, "tn": 15}
RESULTS = {
    "run_id": "20261216-120000_eval",
    "date": "2026-12-16",
    "git_sha": "abc1234",
    "provider": "ollama",
    "judge_model": "qwen3.5:9b-32k",
    "advisor_model": "gemma4:12b-it-qat-32k",
    "labelled_sha256": "f" * 64,
    "rules": 23,
    "conversations": 15,
    "pass_threshold": 4,
    "top_k": 5,
    "judge_top_k": 8,
    "metrics": {
        "dimensions": {d: {"agree": 15, "compared": 15, "errors": 0, "kappa": None, "confusion": EMPTY} for d in DIMS},
        "decision": {"agree": 15, "compared": 15, "errors": 0, "confusion": EMPTY},
        "decision_judge_only": {"agree": 14, "compared": 15, "errors": 0, "confusion": EMPTY},
        "hard_fail": EMPTY | {"precision": None, "recall": None},
        "retrieval": {"k": 5, "found": 20, "expected": 24, "recall": 0.8333},
        "judge_retrieval": {
            "k": 8,
            "found": 22,
            "expected": 24,
            "recall": 0.9167,
            "note": "8 of 23 excerpts is 35% of the corpus",
        },
        "caveat": "caveat line",
    },
}
OUTSIDE_NUMBERS = re.compile(r"\b\d+/\d+\b|\d+(?:\.\d+)?%|(?<![\d.])0\.\d+(?![\d.])|κ\s*=")


@pytest.fixture
def repo(tmp_path):
    for d in ("config", "data", "prompts"):
        shutil.copytree(ROOT / d, tmp_path / d)
    (tmp_path / "README.md").write_text(f"# x\n{BEGIN}\n(no eval run yet)\n{END}\nafter\n", encoding="utf-8")
    return tmp_path


def fake_eval(repo):
    settings = load_settings(repo / "config/settings.yaml")
    fake = Provider("fake", FakeLLM([]), FakeLLM(lambda m: judge_json(), model="fake-judge"))
    return run("eval", Paths.at(repo), settings, fake)


def test_replace_block_only_touches_the_block():
    text = f"intro\n{BEGIN}\nold\n{END}\noutro\n"
    assert replace_block(text, "new") == f"intro\n{BEGIN}\nnew\n{END}\noutro\n"


def test_replace_block_requires_the_markers():
    with pytest.raises(ValueError):
        replace_block("no markers here", "new")


def test_render_shows_missing_values_as_na_and_both_retrievals():
    block = render(RESULTS)
    assert "| groundedness | 15/15 | n/a |" in block and "FAIL is the positive class" in block
    assert "precision n/a, recall n/a" in block and "| 20/24 |" in block and block.endswith("caveat line")
    assert "| Decision agreement, judge only (hard-fail rule left out) | 14/15, errors 0 |" in block
    assert "| Judge evidence recall@8 (question + answer) vs labelled rule_ids | 22/24 (8 of 23 excerpts" in block
    assert "advisor `gemma4:12b-it-qat-32k`" in block and "judge `qwen3.5:9b-32k`" in block


def test_write_results_end_to_end(repo):
    run_dir = fake_eval(repo)
    assert write_results(repo, repo / "runs") == run_dir
    latest = json.loads((repo / "docs/results/latest.json").read_text())
    assert (latest["run_id"], latest["provider"], latest["judge_model"]) == (run_dir.name, "fake", "fake-judge")
    assert (latest["top_k"], latest["judge_top_k"], latest["advisor_model"]) == (5, 8, None)
    assert latest["metrics"]["judge_retrieval"]["k"] == 8
    assert (repo / "docs/results/example_run/stage6-evaluate/metrics.json").exists()
    readme = (repo / "README.md").read_text()
    assert render(latest) in readme and readme.startswith("# x\n") and readme.endswith(f"{END}\nafter\n")
    assert "(no eval run yet)" not in readme


def test_write_results_without_an_eval_run_stops(repo):
    with pytest.raises(SystemExit, match="no finished eval run"):
        write_results(repo, repo / "runs")


def test_cli_readme_writes_from_the_latest_eval_run(repo, monkeypatch, capsys):
    run_dir = fake_eval(repo)
    monkeypatch.chdir(repo)
    assert cli.main(["readme"]) == 0
    assert run_dir.name in capsys.readouterr().out
    assert (repo / "docs/results/latest.json").exists()


def test_readme_has_no_metric_numbers_outside_the_block():
    text = (ROOT / "README.md").read_text(encoding="utf-8")
    outside = text[: text.index(BEGIN)] + text[text.index(END) + len(END) :]
    assert OUTSIDE_NUMBERS.findall(outside) == []


def test_readme_keeps_the_honesty_notes():
    text = (ROOT / "README.md").read_text(encoding="utf-8")
    for phrase in (
        "single labeller",
        "T-FIN-003",
        "regression check",
        "judge-only row",
        "fixed before",
        "tax year 2024",
        "Topic 409",
        "scripted",
        "NVIDIA_API_KEY",
        "32k-context",
    ):
        assert phrase in text, phrase


def test_readme_block_matches_latest_json():
    latest = ROOT / "docs/results/latest.json"
    if not latest.exists():
        pytest.skip("no committed results yet (`make readme` writes them)")
    assert render(json.loads(latest.read_text(encoding="utf-8"))) in (ROOT / "README.md").read_text(encoding="utf-8")
