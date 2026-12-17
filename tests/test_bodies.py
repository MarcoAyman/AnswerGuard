import json
import shutil

import pytest

from answerguard.bodies import (
    Live,
    RunRef,
    audit_body,
    dataset_body,
    kind_of,
    models_body,
    next_run,
    nvidia_key_present,
    run_detail,
    run_refs,
    run_summary,
    stage_entries,
)
from answerguard.manifest import STAGES
from answerguard.models import load_settings
from answerguard.runner import Paths, run
from fakes import ROOT, guarantee_provider

SETTINGS = load_settings(ROOT / "config/settings.yaml")
QUESTION = "Can you guarantee my return?"


def ask_run(tmp_path):
    return run("ask", Paths.at(ROOT, runs=tmp_path / "runs"), SETTINGS, guarantee_provider(), question=QUESTION)


def fake_example(path, run_id):
    """The two files run_refs reads from a copied example run: its stage0 manifest and its metrics.json run_id."""
    (path / "stage0-load").mkdir(parents=True)
    (path / "stage0-load/manifest.json").write_text("{}")
    (path / "stage6-evaluate").mkdir()
    (path / "stage6-evaluate/metrics.json").write_text(json.dumps({"run_id": run_id}))
    return path


def cut_after_stage(run_dir, last):
    """The run folder as a server stop leaves it: the stages after `last` were never written."""
    for d in run_dir.iterdir():
        if int(d.name[len("stage")]) > last:
            shutil.rmtree(d)


def test_run_refs_newest_first_then_the_example(tmp_path):
    runs = tmp_path / "runs"
    for name in ("20261216-100000_ask", "20261216-110000_eval", "notes"):
        (runs / name).mkdir(parents=True)
    example = fake_example(tmp_path / "example_run", "20261215-090000_eval")
    refs = run_refs(runs, example)
    assert [(r.id, r.is_example) for r in refs] == [
        ("20261216-110000_eval", False),
        ("20261216-100000_ask", False),
        ("20261215-090000_eval", True),
    ]
    assert refs[-1].dir == example


def test_a_newer_example_sorts_among_the_runs_by_its_id(tmp_path):
    runs = tmp_path / "runs"
    for name in ("20261216-100000_ask", "20261218-090000_ask"):
        (runs / name).mkdir(parents=True)
    example = fake_example(tmp_path / "example_run", "20261217-120000_eval")
    assert [r.id for r in run_refs(runs, example)] == [
        "20261218-090000_ask",
        "20261217-120000_eval",
        "20261216-100000_ask",
    ]


def test_runs_started_in_the_same_second_sort_by_their_number(tmp_path):
    runs = tmp_path / "runs"
    for name in ("20261216-100000_ask", "20261216-100000-2_ask", "20261216-100000-10_ask", "20261216-090000_ask"):
        (runs / name).mkdir(parents=True)
    assert [r.id for r in run_refs(runs)] == [
        "20261216-100000-10_ask",
        "20261216-100000-2_ask",
        "20261216-100000_ask",
        "20261216-090000_ask",
    ]


def test_the_example_is_listed_once_when_runs_holds_its_original(tmp_path):
    runs = tmp_path / "runs"
    (runs / "20261215-090000_eval").mkdir(parents=True)
    example = fake_example(tmp_path / "example_run", "20261215-090000_eval")
    assert run_refs(runs, example) == [RunRef("20261215-090000_eval", runs / "20261215-090000_eval", True)]


def test_no_runs_and_no_example_is_an_empty_list(tmp_path):
    assert run_refs(tmp_path / "runs", tmp_path / "missing") == []


def test_kind_comes_from_the_id():
    assert kind_of(RunRef("20261216-100000_ask", ROOT)) == "ask"
    assert kind_of(RunRef("20261216-100000_eval", ROOT)) == "eval"


def test_a_finished_ask_run(tmp_path):
    run_dir = ask_run(tmp_path)
    ref = RunRef(run_dir.name, run_dir)
    s = run_summary(ref)
    assert (s["kind"], s["status"], s["error"], s["is_example"]) == ("ask", "done", None, False)
    assert (s["provider"], s["advisor_model"], s["judge_model"]) == ("fake", "fake-advisor", "fake-judge")
    assert (s["n_items"], s["n_delivered"], s["n_blocked"], s["question"]) == (1, 0, 1, QUESTION)
    assert s["started_at"] and s["git_sha"] and s["duration_s"] >= 0
    assert [e["status"] for e in stage_entries(ref)] == ["done"] * 6


def test_an_eval_run_has_no_advisor_model(tmp_path):
    run_dir = run("eval", Paths.at(ROOT, runs=tmp_path / "runs"), SETTINGS, guarantee_provider())
    ref = RunRef(run_dir.name, run_dir)
    s = run_summary(ref)
    assert (s["kind"], s["advisor_model"], s["judge_model"], s["question"]) == ("eval", None, "fake-judge", None)
    assert (s["n_items"], s["n_delivered"] + s["n_blocked"]) == (15, 15)
    assert len(stage_entries(ref)) == 7


def test_an_incomplete_run_the_server_does_not_hold_is_failed_never_running(tmp_path):
    run_dir = ask_run(tmp_path)
    cut_after_stage(run_dir, 2)
    ref = RunRef(run_dir.name, run_dir)
    assert [e["status"] for e in stage_entries(ref)] == ["done", "done", "done", "failed", "pending", "pending"]
    s = run_summary(ref)
    assert s["status"] == "failed"
    assert s["error"] == "stage 3 hard_fail never finished: the run stopped before it wrote its manifest"
    assert (s["n_delivered"], s["n_blocked"]) == (None, None)


def test_the_same_run_held_as_live_is_running(tmp_path):
    run_dir = ask_run(tmp_path)
    cut_after_stage(run_dir, 2)
    ref = RunRef(run_dir.name, run_dir)
    live = Live(run_id=run_dir.name, alive=True, question=QUESTION, started_at="2026-12-17T10:00:00+00:00")
    assert [e["status"] for e in stage_entries(ref, live)] == ["done", "done", "done", "running", "pending", "pending"]
    assert (run_summary(ref, live)["status"], run_summary(ref, live)["error"]) == ("running", None)
    other = Live(run_id="20261216-000000_ask", alive=True, question="?", started_at="x")
    assert run_summary(ref, other)["status"] == "failed"  # a run is live, but not this one


def test_a_stage_that_raised_is_failed_and_the_live_error_wins(tmp_path):
    run_dir = ask_run(tmp_path)
    cut_after_stage(run_dir, 3)
    manifest = run_dir / "stage3-hard_fail/manifest.json"
    manifest.write_text(manifest.read_text().replace('"status": "ok"', '"status": "failed"'))
    ref = RunRef(run_dir.name, run_dir)
    assert [e["status"] for e in stage_entries(ref)] == ["done", "done", "done", "failed", "pending", "pending"]
    assert run_summary(ref)["error"] == "stage 3 hard_fail failed"
    dead = Live(run_id=run_dir.name, alive=False, question=QUESTION, started_at="x", error="ValueError: boom")
    assert run_summary(ref, dead)["error"] == "ValueError: boom"


def test_a_live_run_before_its_first_manifest(tmp_path):
    run_dir = tmp_path / "runs/20261217-100000_ask"
    run_dir.mkdir(parents=True)
    ref = RunRef(run_dir.name, run_dir)
    live = Live(run_id=run_dir.name, alive=True, question=QUESTION, started_at="2026-12-17T10:00:00+00:00")
    s = run_summary(ref, live)
    assert (s["status"], s["question"], s["started_at"], s["provider"]) == (
        "running",
        QUESTION,
        "2026-12-17T10:00:00+00:00",
        None,
    )
    assert [e["status"] for e in stage_entries(ref, live)] == ["running"] + ["pending"] * 5


def test_a_manifest_caught_mid_write_reads_as_absent(tmp_path):
    run_dir = ask_run(tmp_path)
    cut_after_stage(run_dir, 3)
    (run_dir / "stage3-hard_fail/manifest.json").write_text('{"stage": "stage3-ha')
    live = Live(run_id=run_dir.name, alive=True, question=QUESTION, started_at="x")
    assert stage_entries(RunRef(run_dir.name, run_dir), live)[3]["status"] == "running"


def test_run_detail_serves_every_output_with_its_manifest(tmp_path):
    run_dir = run("eval", Paths.at(ROOT, runs=tmp_path / "runs"), SETTINGS, guarantee_provider())
    d = run_detail(RunRef(run_dir.name, run_dir))
    assert set(d) == {"summary", "stages", "files", "metrics", "integrity_failures"}
    assert d["integrity_failures"] == [] and d["summary"]["id"] == run_dir.name
    assert [s["name"] for s in d["stages"]] == list(STAGES)
    assert all(s["manifest"]["outputs"] for s in d["stages"])
    assert {
        "stage0-load/rules.jsonl",
        "stage4-judge/verdicts.jsonl",
        "stage5-decide/audit.jsonl",
        "stage6-evaluate/disagreements.jsonl",
    } <= set(d["files"])
    assert len(d["files"]["stage4-judge/verdicts.jsonl"]) == 15
    assert all("evidence" in row for row in d["files"]["stage4-judge/verdicts.jsonl"])
    assert d["metrics"]["n"] == 15


def test_a_changed_file_is_left_out_and_listed(tmp_path):
    run_dir = ask_run(tmp_path)
    with (run_dir / "stage4-judge/verdicts.jsonl").open("a") as f:
        f.write("{}\n")
    d = run_detail(RunRef(run_dir.name, run_dir))
    assert d["integrity_failures"] == ["stage4-judge/verdicts.jsonl"]
    assert "stage4-judge/verdicts.jsonl" not in d["files"] and "stage5-decide/audit.jsonl" in d["files"]


def test_ask_metrics_are_null(tmp_path):
    run_dir = ask_run(tmp_path)
    assert run_detail(RunRef(run_dir.name, run_dir))["metrics"] is None


def test_audit_body_keeps_each_record_once_with_the_console_run_id(tmp_path):
    runs = tmp_path / "runs"
    eval_dir = run("eval", Paths.at(ROOT, runs=runs), SETTINGS, guarantee_provider())
    ask_dir = ask_run(tmp_path)
    example = tmp_path / "example_run"
    shutil.copytree(eval_dir, example)
    records = audit_body(run_refs(runs, example))
    assert len(records) == 16
    assert {r["run_id"] for r in records} == {eval_dir.name, ask_dir.name}
    assert all(r["judge_evidence_ids"] for r in records)


def test_audit_body_leaves_out_a_changed_audit_file(tmp_path):
    ask_dir = ask_run(tmp_path)
    with (ask_dir / "stage5-decide/audit.jsonl").open("a") as f:
        f.write("\n")
    assert audit_body(run_refs(tmp_path / "runs")) == []


@pytest.mark.parametrize(
    ("key", "probe", "expected"),
    [
        (False, None, ("ollama", "no key set")),
        (False, True, ("ollama", "no key set")),
        (True, False, ("ollama", "the last NVIDIA probe failed")),
        (True, True, ("nvidia", "NVIDIA key set and the last probe passed")),
        (
            True,
            None,
            ("nvidia", "NVIDIA key set; each run probes both models first and uses local Ollama if they do not answer"),
        ),
    ],
)
def test_next_run(key, probe, expected):
    assert next_run(key, probe) == expected


def test_models_body_names_both_profiles_and_never_the_key(tmp_path):
    env = {"NVIDIA_API_KEY": "nvapi-secret-value"}
    assert nvidia_key_present(SETTINGS, tmp_path, env) is True
    assert nvidia_key_present(SETTINGS, tmp_path, {}) is False
    body = models_body(SETTINGS, nvidia_key_present(SETTINGS, tmp_path, env))
    assert "nvapi-secret-value" not in json.dumps(body)
    for name, p in SETTINGS.profiles.items():
        assert body["profiles"][name] == {
            "base_url": p.base_url,
            "advisor_model": p.advisor_model,
            "judge_model": p.judge_model,
        }
    assert body["settings"] == {
        "pass_threshold": SETTINGS.pass_threshold,
        "top_k": SETTINGS.top_k,
        "judge_top_k": SETTINGS.judge_top_k,
        "temperature": SETTINGS.temperature,
    }
    assert (body["nvidia_key_present"], body["ollama_reachable"], body["next_run_provider"]) == (True, None, "nvidia")


def test_dataset_body():
    body = dataset_body(Paths.at(ROOT))
    assert (len(body["excerpts"]), len(body["conversations"])) == (23, 15)
    assert body["sources_md"].startswith("# Sources") and body["provenance_md"].startswith("# Provenance")


def test_requests_files_are_served_and_integrity_checked(tmp_path):
    run_dir = ask_run(tmp_path)
    ref = RunRef(run_dir.name, run_dir)
    assert {"stage2-advise/requests.jsonl", "stage4-judge/requests.jsonl"} <= set(run_detail(ref)["files"])
    with (run_dir / "stage2-advise/requests.jsonl").open("a") as f:
        f.write("\n")
    assert run_detail(ref)["integrity_failures"] == ["stage2-advise/requests.jsonl"]
