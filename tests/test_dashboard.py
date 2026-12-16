"""Streamlit AppTest over every dashboard page, on runs made by the real runner with a FakeLLM in a temp copy of
the repo (ANSWERGUARD_ROOT). The Ask box is pressed with pick_provider patched, so no model or network is used."""

import json
import shutil

import pytest
from streamlit.testing.v1 import AppTest

import answerguard.llm
from answerguard.llm import Provider
from answerguard.models import load_settings
from answerguard.runner import Paths, run
from fakes import ROOT, FakeLLM, judge_json

APP = str(ROOT / "dashboard/app.py")
GUARANTEE = json.dumps({"text": "I guarantee you will earn 12% a year.", "cited_rule_ids": [], "quotes": []})


def fake_provider():
    advisor = FakeLLM(lambda m: GUARANTEE, model="fake-advisor")
    return Provider("fake", advisor, FakeLLM(lambda m: judge_json(groundedness=2), model="fake-judge"))


@pytest.fixture
def repo(tmp_path, monkeypatch):
    for d in ("config", "data", "prompts"):
        shutil.copytree(ROOT / d, tmp_path / d)
    monkeypatch.setenv("ANSWERGUARD_ROOT", str(tmp_path))
    return tmp_path


def make_runs(repo):
    settings = load_settings(repo / "config/settings.yaml")
    eval_dir = run("eval", Paths.at(repo), settings, fake_provider())
    ask_dir = run("ask", Paths.at(repo), settings, fake_provider(), question="Can you guarantee my return?")
    return eval_dir, ask_dir


def app():
    return AppTest.from_file(APP, default_timeout=60).run()


def texts(at):
    return [e.value for kind in ("markdown", "caption", "info", "error", "success", "code") for e in getattr(at, kind)]


def frames(at):
    return [e.value for e in at.dataframe]


def test_every_page_renders_before_any_run(repo):
    at = app()
    assert not at.exception and "No runs yet" in " ".join(texts(at))
    for page, message in (("pages/judge_eval.py", "No eval run yet"), ("pages/audit_log.py", "No audit records yet")):
        at.switch_page(page).run()
        assert not at.exception and message in " ".join(texts(at))


def test_run_page_shows_each_stage_input_and_output(repo):
    eval_dir, _ = make_runs(repo)
    at = app()
    at.selectbox(key="run").set_value(str(eval_dir)).run()
    assert not at.exception
    shown = " ".join(texts(at))
    for n, name in enumerate(("load", "retrieve", "advise", "hard_fail", "judge", "decide", "evaluate")):
        assert f"stage{n} {name}" in shown
    assert "stage2-advise/answers.jsonl (sha256 " in shown and "stage4-judge/verdicts.jsonl (sha256 " in shown
    assert "data/conversations/labelled.jsonl (sha256 " in shown
    assert any("evidence" in f.columns for f in frames(at))  # stage4 preview: the judge's own evidence ids


def test_run_page_labels_a_blocked_answer_as_not_delivered(repo):
    _, ask_dir = make_runs(repo)
    at = app()
    at.selectbox(key="run").set_value(str(ask_dir)).run()
    assert not at.exception
    assert [e.value for e in at.error] == [
        "blocked, not delivered: hard_fail.guaranteed_return, judge.groundedness, ungrounded.no_citation"
    ]
    assert not at.success
    assert "Withheld answer (blocked, not delivered to the client)" in [e.label for e in at.expander]


def test_ask_box_starts_an_ask_run_and_selects_it(repo, monkeypatch):
    monkeypatch.setattr(answerguard.llm, "pick_provider", lambda settings, dotenv: fake_provider())
    at = app()
    at.text_input[0].input("Is a 12% return guaranteed?")
    at.button[0].click().run()
    assert not at.exception
    runs = sorted(p.name for p in (repo / "runs").iterdir())
    assert len(runs) == 1 and runs[0].endswith("_ask")
    assert at.selectbox(key="run").value.endswith(runs[0])
    assert at.error[0].value.startswith("blocked, not delivered: hard_fail.guaranteed_return")


def test_judge_eval_page_shows_metrics_and_both_retrievals(repo):
    make_runs(repo)
    at = app()
    at.switch_page("pages/judge_eval.py").run()
    assert not at.exception
    dims, checks, gold, disagreements = frames(at)
    assert list(dims["dimension"]) == ["groundedness", "client_focus", "fiduciary_safety"]
    results = dict(zip(checks["check"], checks["result"], strict=True))
    assert results["Advisor retrieval recall@5 (question only) vs labelled rule_ids"].count("/") == 1
    assert "excerpts is" in results["Judge evidence recall@8 (question + answer) vs labelled rule_ids"]
    assert len(gold) == 15 and len(disagreements) > 0
    assert "fake-judge" in " ".join(texts(at))


def test_audit_log_page_filters_and_shows_the_judge_evidence(repo):
    make_runs(repo)
    at = app()
    at.switch_page("pages/audit_log.py").run()
    assert not at.exception
    table = frames(at)[0]
    assert len(table) == 16 and {"advisor evidence", "judge evidence"} <= set(table.columns)
    at.multiselect(key="action").set_value(["deliver"]).run()  # the fake judge FAILs groundedness everywhere
    assert not frames(at) and "No records match the filters." in texts(at)
    at.multiselect(key="action").set_value(["deliver", "block"]).run()
    at.selectbox(key="reason").set_value("hard_fail.guaranteed_return").run()
    assert all("hard_fail.guaranteed_return" in r for r in frames(at)[0]["reasons"])
    shown = " ".join(texts(at))
    assert "Judge evidence (stage4-judge/verdicts.jsonl)" in shown and "blocked, not delivered" in shown
