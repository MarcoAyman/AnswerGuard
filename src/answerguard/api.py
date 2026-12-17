"""Console backend (spec docs/specs/2026-12-17-react-console-design.md, sections 5 and 6): FastAPI on
127.0.0.1:8502. /api serves the bodies built in bodies.py; POST /api/ask hands the run to jobs.Jobs. Every other
path is the built web app from web/dist, with index.html for any path that is not a file. GET never probes the
network: model availability comes from the caches in Jobs."""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from pydantic import BaseModel

from answerguard import __version__, bodies
from answerguard.jobs import Busy, Jobs
from answerguard.models import load_settings
from answerguard.runner import Paths

HOST, PORT = "127.0.0.1", 8502
ALLOWED_HOSTS = ["127.0.0.1", "localhost"]  # any other Host header (DNS rebinding) gets 400
MAX_QUESTION = 2000


class AskBody(BaseModel):
    question: str
    provider: Literal["auto", "nvidia", "ollama"] = "auto"


def create_app(
    paths: Paths, jobs: Jobs | None = None, dist: Path | None = None, example: Path | None = None
) -> FastAPI:
    settings = load_settings(paths.settings)
    jobs = jobs if jobs is not None else Jobs(paths, settings)
    example = example if example is not None else paths.root / "docs/results/example_run"
    dist = dist if dist is not None else paths.root / "web/dist"
    app = FastAPI(title="AnswerGuard console", docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=ALLOWED_HOSTS)

    def find(run_id: str) -> bodies.RunRef:
        ref = next((r for r in bodies.run_refs(paths.runs, example) if r.id == run_id), None)
        if ref is None:
            raise HTTPException(status_code=404, detail=f"no run {run_id}")
        return ref

    @app.get("/api/health")
    def health() -> dict:
        return {"ok": True, "version": __version__}

    @app.get("/api/models")
    def models() -> dict:
        return bodies.models_body(settings, jobs.key_present(), jobs.last_probe, jobs.ollama_reachable)

    @app.get("/api/dataset")
    def dataset() -> dict:
        return bodies.dataset_body(paths)

    @app.get("/api/runs")
    def runs() -> list[dict]:
        live = jobs.live()
        return [bodies.run_summary(ref, live) for ref in bodies.run_refs(paths.runs, example)]

    @app.get("/api/runs/{run_id}")
    def run_detail(run_id: str) -> dict:
        return bodies.run_detail(find(run_id), jobs.live())

    @app.get("/api/audit")
    def audit() -> list[dict]:
        return bodies.audit_body(bodies.run_refs(paths.runs, example))

    @app.post("/api/ask", status_code=202)
    def ask(body: AskBody):
        question = body.question.strip()
        if not question:
            raise HTTPException(status_code=400, detail="The question is empty.")
        if len(body.question) > MAX_QUESTION:
            raise HTTPException(status_code=400, detail=f"The question is longer than {MAX_QUESTION:,} characters.")
        if body.provider == "nvidia" and not jobs.key_present():
            raise HTTPException(status_code=400, detail="No NVIDIA key on this machine.")
        try:
            return {"run_id": jobs.start(question, body.provider)}
        except Busy as busy:
            return JSONResponse(status_code=409, content={"run_id": busy.run_id})

    @app.get("/{path:path}", include_in_schema=False)
    def web(path: str):
        if path == "api" or path.startswith("api/"):
            raise HTTPException(status_code=404, detail="no such endpoint")
        index = dist / "index.html"
        if not index.is_file():
            return PlainTextResponse(
                "web/dist is missing: run `make dashboard`, which builds the web app first.", status_code=503
            )
        try:
            target = (dist / path).resolve()
            if path and target.is_file() and target.is_relative_to(dist.resolve()):
                return FileResponse(target)
        except (OSError, ValueError):  # a NUL byte or a name too long for the file system: not a file of ours
            pass
        return FileResponse(index)

    return app


def serve(root: Path) -> None:
    """make dashboard: the console on http://127.0.0.1:8502, loopback only. Checks once whether Ollama answers."""
    import uvicorn

    paths = Paths.at(root)
    jobs = Jobs(paths, load_settings(paths.settings))
    threading.Thread(target=jobs.check_ollama, name="ollama-check", daemon=True).start()
    print(f"AnswerGuard console on http://{HOST}:{PORT}")
    uvicorn.run(create_app(paths, jobs), host=HOST, port=PORT, log_level="warning")
