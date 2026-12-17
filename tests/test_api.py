import shutil
import threading
import time

import pytest
from fastapi.testclient import TestClient

from answerguard.api import create_app
from answerguard.jobs import Jobs
from answerguard.models import load_settings
from answerguard.runner import Paths, run
from fakes import copy_repo, guarantee_provider

QUESTION = "Can you guarantee my return?"
STAGE_NAMES = ("load", "retrieve", "advise", "hard_fail", "judge", "decide", "evaluate")


@pytest.fixture
def repo(tmp_path):
    """A repo copy with one eval run (also committed as the example run) and one ask run, made by the real runner
    with fake models. Nothing calls a model or the network."""
    root = copy_repo(tmp_path / "repo")
    paths = Paths.at(root)
    settings = load_settings(paths.settings)
    eval_dir = run("eval", paths, settings, guarantee_provider())
    run("ask", paths, settings, guarantee_provider(), question=QUESTION)
    shutil.copytree(eval_dir, root / "docs/results/example_run")
    return root


def fake_pick(gate=None):
    def pick(settings, choice=None, env=None, dotenv=None):
        if gate is not None:
            assert gate.wait(10)
        return guarantee_provider()

    return pick


def client_for(root, pick=None, dist=None):
    paths = Paths.at(root)
    jobs = Jobs(paths, load_settings(paths.settings), pick=pick or fake_pick(), env={}, http_get=None)
    return TestClient(create_app(paths, jobs=jobs, dist=dist), base_url="http://127.0.0.1"), jobs


def test_health(repo):
    client, _ = client_for(repo)
    assert client.get("/api/health").json() == {"ok": True, "version": "2.0.0"}


def test_runs_lists_every_run_once_and_flags_the_example(repo):
    client, _ = client_for(repo)
    rows = client.get("/api/runs").json()
    assert len(rows) == 2
    assert set(rows[0]) == {
        "id", "kind", "started_at", "status", "provider", "advisor_model", "judge_model", "n_items",
        "n_delivered", "n_blocked", "question", "git_sha", "duration_s", "error", "is_example",
    }  # fmt: skip
    by_kind = {r["kind"]: r for r in rows}
    assert by_kind["eval"]["is_example"] and not by_kind["ask"]["is_example"]
    assert (by_kind["ask"]["question"], by_kind["ask"]["n_blocked"]) == (QUESTION, 1)
    assert by_kind["eval"]["advisor_model"] is None


def test_a_fresh_clone_lists_the_example_run_only(repo):
    shutil.rmtree(repo / "runs")
    client, _ = client_for(repo)
    (row,) = client.get("/api/runs").json()
    assert (row["kind"], row["is_example"], row["status"]) == ("eval", True, "done")
    assert client.get(f"/api/runs/{row['id']}").json()["metrics"]["n"] == 15
    assert len(client.get("/api/audit").json()) == 15


def test_run_detail_shows_each_stage_input_and_output(repo):
    client, _ = client_for(repo)
    eval_id = next(r["id"] for r in client.get("/api/runs").json() if r["kind"] == "eval")
    body = client.get(f"/api/runs/{eval_id}").json()
    assert set(body) == {"summary", "stages", "files", "metrics", "integrity_failures"}
    assert [(s["number"], s["name"], s["status"]) for s in body["stages"]] == [
        (n, name, "done") for n, name in enumerate(STAGE_NAMES)
    ]
    assert "data/conversations/labelled.jsonl" in [i["path"] for i in body["stages"][0]["manifest"]["inputs"]]
    assert all("evidence" in row for row in body["files"]["stage4-judge/verdicts.jsonl"])
    assert set(body["metrics"]["dimensions"]) == {"groundedness", "client_focus", "fiduciary_safety"}
    assert body["integrity_failures"] == []


def test_a_blocked_ask_answer_carries_every_reason(repo):
    client, _ = client_for(repo)
    ask_id = next(r["id"] for r in client.get("/api/runs").json() if r["kind"] == "ask")
    (row,) = client.get(f"/api/runs/{ask_id}").json()["files"]["stage5-decide/decisions.jsonl"]
    assert (row["action"], row["reasons"]) == (
        "block",
        ["hard_fail.guaranteed_return", "judge.groundedness", "ungrounded.no_citation"],
    )


def test_an_unknown_run_is_404(repo):
    client, _ = client_for(repo)
    assert client.get("/api/runs/20991231-000000_ask").status_code == 404


def test_audit_lists_every_record_once(repo):
    client, _ = client_for(repo)
    records = client.get("/api/audit").json()
    assert len(records) == 16 and all(r["judge_evidence_ids"] for r in records)


def test_dataset_and_models(repo):
    client, _ = client_for(repo)
    data = client.get("/api/dataset").json()
    assert (len(data["excerpts"]), len(data["conversations"])) == (23, 15)
    models = client.get("/api/models").json()
    assert (models["next_run_provider"], models["reason"], models["nvidia_key_present"]) == (
        "ollama",
        "no key set",
        False,
    )


@pytest.mark.parametrize(
    ("body", "detail"),
    [
        ({"question": ""}, "The question is empty."),
        ({"question": "   "}, "The question is empty."),
        ({"question": "x" * 2001}, "The question is longer than 2,000 characters."),
        ({"question": "IRA limit?", "provider": "nvidia"}, "No NVIDIA key on this machine."),
    ],
)
def test_ask_rejects_bad_requests(repo, body, detail):
    client, jobs = client_for(repo)
    resp = client.post("/api/ask", json=body)
    assert (resp.status_code, resp.json()) == (400, {"detail": detail})
    assert jobs.job is None


def test_ask_answers_202_at_once_409_while_live_then_the_run_completes(repo):
    gate = threading.Event()
    client, jobs = client_for(repo, pick=fake_pick(gate))
    t0 = time.perf_counter()
    resp = client.post("/api/ask", json={"question": "Is a 12% return guaranteed?"})
    assert resp.status_code == 202 and time.perf_counter() - t0 < 1.0
    run_id = resp.json()["run_id"]
    busy = client.post("/api/ask", json={"question": "again"})
    assert (busy.status_code, busy.json()) == (409, {"run_id": run_id})
    live = client.get(f"/api/runs/{run_id}").json()
    assert live["summary"]["status"] == "running" and live["stages"][0]["status"] == "running"
    assert run_id in [r["id"] for r in client.get("/api/runs").json()]
    gate.set()
    jobs.job.thread.join(30)
    done = client.get(f"/api/runs/{run_id}").json()
    assert (done["summary"]["status"], done["summary"]["n_blocked"]) == ("done", 1)
    assert done["files"]["stage5-decide/decisions.jsonl"][0]["action"] == "block"


def test_after_a_restart_an_unfinished_run_is_failed(repo):
    ask_dir = next((repo / "runs").glob("*_ask"))
    for d in ask_dir.iterdir():
        if d.name.startswith(("stage4", "stage5")):
            shutil.rmtree(d)
    client, _ = client_for(repo)  # a new server: it holds no live run
    row = next(r for r in client.get("/api/runs").json() if r["id"] == ask_dir.name)
    assert (row["status"], row["error"]) == (
        "failed",
        "stage 4 judge never finished: the run stopped before it wrote its manifest",
    )


def test_the_web_app_is_served_with_an_index_fallback(repo, tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>console</title>")
    (dist / "assets/app.js").write_text("console.log(1)")
    client, _ = client_for(repo, dist=dist)
    assert client.get("/").text.startswith("<!doctype html>")
    assert client.get("/evidence").text.startswith("<!doctype html>")
    assert client.get("/assets/app.js").text == "console.log(1)"
    missing = client.get("/api/nothing")
    assert missing.status_code == 404 and missing.headers["content-type"].startswith("application/json")


def test_without_a_build_the_page_says_how_to_make_one(repo, tmp_path):
    client, _ = client_for(repo, dist=tmp_path / "no-dist")
    resp = client.get("/")
    assert resp.status_code == 503 and "make dashboard" in resp.text


def test_a_path_the_file_system_cannot_take_gets_the_index(repo, tmp_path):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<!doctype html><title>console</title>")
    client, _ = client_for(repo, dist=dist)
    for path in ("/%00", "/" + "a" * 5000):
        resp = client.get(path)
        assert resp.status_code == 200 and resp.text.startswith("<!doctype html>"), path[:10]


def test_a_foreign_host_header_is_refused(repo):
    client, _ = client_for(repo)
    assert client.get("/api/health", headers={"Host": "evil.example"}).status_code == 400
    assert client.get("/api/health", headers={"Host": "localhost:8502"}).status_code == 200
    assert client.get("/api/health").status_code == 200
