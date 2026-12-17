import threading
import time

import httpx
import pytest

from answerguard.bodies import RunRef, run_summary
from answerguard.jobs import Busy, Jobs
from answerguard.llm import LLMError, Provider
from answerguard.models import load_settings
from answerguard.runner import Paths
from fakes import ROOT, copy_repo, guarantee_provider

SETTINGS = load_settings(ROOT / "config/settings.yaml")


def jobs_at(tmp_path, pick, env=None, http_get=None):
    """Jobs over a repo copy, so key_present() never reads this repo's own .env."""
    paths = Paths.at(copy_repo(tmp_path / "repo"))
    return Jobs(paths, SETTINGS, pick=pick, env=env or {}, http_get=http_get)


def held_pick(gate):
    """A pick_provider stand-in that waits for the test to open the gate, so the run stays live."""

    def pick(settings, choice=None, env=None, dotenv=None):
        assert gate.wait(10)
        return guarantee_provider()

    return pick


def named(name):
    def pick(settings, choice=None, env=None, dotenv=None):
        p = guarantee_provider()
        return Provider(name, p.advisor, p.judge)

    return pick


def finish(jobs):
    jobs.job.thread.join(30)
    assert not jobs.job.thread.is_alive()


def test_start_returns_the_run_id_at_once_and_allows_one_run_at_a_time(tmp_path):
    gate = threading.Event()
    jobs = jobs_at(tmp_path, held_pick(gate))
    t0 = time.perf_counter()
    run_id = jobs.start("Can you guarantee my return?", "auto")
    assert time.perf_counter() - t0 < 1.0
    assert (jobs.paths.runs / run_id).is_dir() and run_id.endswith("_ask")
    live = jobs.live()
    assert (live.run_id, live.alive, live.provider) == (run_id, True, None)
    with pytest.raises(Busy) as busy:
        jobs.start("another question", "auto")
    assert busy.value.run_id == run_id
    gate.set()
    finish(jobs)
    live = jobs.live()
    assert (live.alive, live.provider, live.advisor_model, live.judge_model, live.error) == (
        False,
        "fake",
        "fake-advisor",
        "fake-judge",
        None,
    )
    s = run_summary(RunRef(run_id, jobs.paths.runs / run_id), live)
    assert (s["status"], s["n_blocked"]) == ("done", 1)
    assert jobs.start("a second question", "ollama") != run_id  # free again once the run is over
    finish(jobs)


def test_a_provider_error_fails_the_run_with_its_text(tmp_path):
    def pick(settings, choice=None, env=None, dotenv=None):
        raise LLMError("provider nvidia requested, but NVIDIA_API_KEY is missing or the probe failed")

    jobs = jobs_at(tmp_path, pick, env={"NVIDIA_API_KEY": "k"})
    run_id = jobs.start("q", "nvidia")
    finish(jobs)
    s = run_summary(RunRef(run_id, jobs.paths.runs / run_id), jobs.live())
    assert s["status"] == "failed"
    assert s["error"] == "LLMError: provider nvidia requested, but NVIDIA_API_KEY is missing or the probe failed"
    assert jobs.last_probe is False


def test_the_probe_result_is_cached_for_get_models(tmp_path):
    jobs = jobs_at(tmp_path, named("ollama"), env={"NVIDIA_API_KEY": "k"})
    assert jobs.last_probe is None and jobs.key_present()
    jobs.start("q", "auto")
    finish(jobs)
    assert jobs.last_probe is False  # key set, but auto fell back to ollama: the probe failed
    jobs.pick = named("nvidia")
    jobs.start("q", "auto")
    finish(jobs)
    assert jobs.last_probe is True


def test_no_key_leaves_the_probe_result_unknown(tmp_path):
    jobs = jobs_at(tmp_path, named("ollama"))
    jobs.start("q", "auto")
    finish(jobs)
    assert (jobs.key_present(), jobs.last_probe) == (False, None)


def test_check_ollama_caches_whether_it_answers(tmp_path):
    seen = []

    def up(url, timeout):
        seen.append((url, timeout))
        return httpx.Response(200, json={"data": []})

    def down(url, timeout):
        raise httpx.ConnectError("refused")

    jobs = jobs_at(tmp_path, named("ollama"), http_get=up)
    jobs.check_ollama()
    assert jobs.ollama_reachable is True and seen == [("http://localhost:11434/v1/models", 2.0)]
    jobs.http_get = down
    jobs.check_ollama()
    assert jobs.ollama_reachable is False


def test_the_ollama_check_after_a_run_does_not_keep_the_run_live(tmp_path):
    release = threading.Event()

    def slow(url, timeout):
        assert release.wait(10)
        return httpx.Response(200, json={"data": []})

    jobs = jobs_at(tmp_path, named("ollama"), http_get=slow)
    jobs.start("q", "ollama")
    jobs.job.thread.join(5)
    assert not jobs.live().alive and jobs.ollama_reachable is None  # the run is over; the check still waits
    release.set()
    deadline = time.perf_counter() + 5
    while jobs.ollama_reachable is None and time.perf_counter() < deadline:
        time.sleep(0.01)
    assert jobs.ollama_reachable is True


def test_a_thread_that_cannot_start_leaves_no_live_job(tmp_path, monkeypatch):
    jobs = jobs_at(tmp_path, named("ollama"))

    def refuse(self):
        raise RuntimeError("can't start new thread")

    monkeypatch.setattr(threading.Thread, "start", refuse)
    with pytest.raises(RuntimeError):
        jobs.start("q", "ollama")
    assert jobs.job is None and jobs.live() is None
    assert list(jobs.paths.runs.glob("*_ask")) == []  # the empty run folder is removed, not listed as failed
