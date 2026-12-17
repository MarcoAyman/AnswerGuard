import json
import shutil

from answerguard.bodies import Live, RunRef, kind_of, run_refs, run_summary, stage_entries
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
