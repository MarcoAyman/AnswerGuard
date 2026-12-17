"""The console's one live run (spec docs/specs/2026-12-17-react-console-design.md, section 5, Job state).
start() makes the run folder at once and returns its name. The pipeline then runs in a background thread through
runner.run(), the same path as the CLI. The provider is resolved inside the thread, because resolving NVIDIA probes
the network and POST /api/ask must answer within a second. GET endpoints read only the cached results here."""

from __future__ import annotations

import threading
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import httpx

from answerguard.bodies import Live, nvidia_key_present
from answerguard.llm import LLMError, Provider, pick_provider
from answerguard.models import Settings
from answerguard.runner import Paths, new_run_dir, run


class Busy(Exception):
    """A run is already live; the console runs one at a time."""

    def __init__(self, run_id: str) -> None:
        super().__init__(f"run {run_id} is still running")
        self.run_id = run_id


@dataclass
class Job:
    run_dir: Path
    question: str
    choice: str
    started_at: str
    thread: threading.Thread | None = None
    provider: Provider | None = None
    error: str | None = None


class Jobs:
    def __init__(
        self,
        paths: Paths,
        settings: Settings,
        pick: Callable[..., Provider] = pick_provider,
        env: Mapping[str, str] | None = None,
        http_get: Callable[..., httpx.Response] | None = httpx.get,
    ) -> None:
        self.paths, self.settings, self.pick, self.env, self.http_get = paths, settings, pick, env, http_get
        self.job: Job | None = None
        self.last_probe: bool | None = None  # NVIDIA probe result of the last run that probed; None: none yet
        self.ollama_reachable: bool | None = None  # last check_ollama() result; None: not checked yet
        self._lock = threading.Lock()

    def key_present(self) -> bool:
        return nvidia_key_present(self.settings, self.paths.root, self.env)

    def live(self) -> Live | None:
        job = self.job
        if job is None:
            return None
        p = job.provider
        return Live(
            run_id=job.run_dir.name,
            alive=job.thread is not None and job.thread.is_alive(),
            question=job.question,
            started_at=job.started_at,
            provider=p.name if p else None,
            advisor_model=p.advisor.model if p else None,
            judge_model=p.judge.model if p else None,
            error=job.error,
        )

    def start(self, question: str, choice: str) -> str:
        """Make the run folder, start the thread, return the run id. Raises Busy while another run is live."""
        with self._lock:
            if self.job is not None and self.job.thread is not None and self.job.thread.is_alive():
                raise Busy(self.job.run_dir.name)
            started = datetime.now(UTC).isoformat(timespec="seconds")
            job = Job(new_run_dir(self.paths.runs, "ask"), question, choice, started)
            job.thread = threading.Thread(target=self._work, args=(job,), name=f"ask-{job.run_dir.name}", daemon=True)
            try:
                job.thread.start()  # first: a thread that cannot start must not become the live job
            except RuntimeError:
                job.run_dir.rmdir()  # still empty: nothing ran, so no failed run is left to list
                raise
            self.job = job
            return job.run_dir.name

    def _work(self, job: Job) -> None:
        try:
            try:
                job.provider = self.pick(
                    self.settings, choice=job.choice, env=self.env, dotenv=self.paths.root / ".env"
                )
            except LLMError:
                if job.choice == "nvidia":
                    self.last_probe = False
                raise
            if job.choice != "ollama" and self.key_present():
                self.last_probe = job.provider.name == "nvidia"
            run("ask", self.paths, self.settings, job.provider, question=job.question, run_dir=job.run_dir)
        except Exception as exc:  # shown on the run as its error text, never swallowed
            job.error = f"{type(exc).__name__}: {exc}"[:500]
        finally:  # in its own thread, so the 2-second check never keeps this run "running"
            threading.Thread(target=self.check_ollama, name="ollama-check", daemon=True).start()

    def check_ollama(self) -> None:
        """Does local Ollama answer? One 2-second GET of its model list. GET /api/models reads only this cache."""
        if self.http_get is None:
            return
        url = self.settings.profiles["ollama"].base_url.rstrip("/") + "/models"
        try:
            self.ollama_reachable = self.http_get(url, timeout=2.0).status_code == 200
        except httpx.HTTPError:
            self.ollama_reachable = False
