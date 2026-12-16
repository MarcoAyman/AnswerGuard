"""Stage folders and manifests (spec section 3, Run folder). `stage()` creates runs/<id>/stageN-name/, times the
body and always writes manifest.json (status failed if the body raised): inputs and outputs with sha256 and row
counts, counts, provider, model, prompt sha and git sha. JSONL helpers live here too."""

from __future__ import annotations

import json
import subprocess
import time
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from pydantic import BaseModel

from answerguard.models import FileRef, StageManifest, sha256_file

STAGES = ("load", "retrieve", "advise", "hard_fail", "judge", "decide", "evaluate")


def stage_dir_name(number: int) -> str:
    return f"stage{number}-{STAGES[number]}"


def write_jsonl(path: Path, rows: Iterable[BaseModel | dict]) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        for row in rows:
            f.write((row.model_dump_json() if isinstance(row, BaseModel) else json.dumps(row, default=str)) + "\n")
    return path


def read_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def file_ref(path: Path, run_dir: Path, root: Path) -> FileRef:
    """Path shown relative to the run folder if inside it, else relative to the repo root, else as given."""
    rows = None
    if path.suffix == ".jsonl":
        rows = sum(1 for line in path.read_text(encoding="utf-8").splitlines() if line.strip())
    shown = path.as_posix()
    for base in (run_dir, root):
        if path.resolve().is_relative_to(base.resolve()):
            shown = path.resolve().relative_to(base.resolve()).as_posix()
            break
    return FileRef(path=shown, sha256=sha256_file(path), rows=rows)


def git_sha(cwd: Path) -> str:
    try:
        out = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"], cwd=cwd, capture_output=True, text=True, timeout=10
        )
    except (OSError, subprocess.SubprocessError):
        return "unknown"
    return out.stdout.strip() if out.returncode == 0 and out.stdout.strip() else "unknown"


@dataclass
class StageRun:
    dir: Path
    inputs: list[Path] = field(default_factory=list)
    outputs: list[Path] = field(default_factory=list)
    counts: dict[str, int] = field(default_factory=dict)
    provider: str | None = None
    model: str | None = None
    prompt_sha: str | None = None


@contextmanager
def stage(run_dir: Path, number: int, root: Path, inputs: list[Path] | None = None) -> Iterator[StageRun]:
    st = StageRun(dir=run_dir / stage_dir_name(number), inputs=list(inputs or []))
    st.dir.mkdir(parents=True, exist_ok=True)
    started, t0, status = datetime.now(UTC), time.perf_counter(), "failed"
    try:
        yield st
        status = "ok"
    finally:
        manifest = StageManifest(
            stage=st.dir.name,
            status=status,
            started=started,
            duration_s=round(time.perf_counter() - t0, 3),
            inputs=[file_ref(p, run_dir, root) for p in st.inputs if p.exists()],
            outputs=[file_ref(p, run_dir, root) for p in st.outputs if p.exists()],
            counts=st.counts,
            provider=st.provider,
            model=st.model,
            prompt_sha=st.prompt_sha,
            git_sha=git_sha(root),
        )
        (st.dir / "manifest.json").write_text(manifest.model_dump_json(indent=2), encoding="utf-8")
