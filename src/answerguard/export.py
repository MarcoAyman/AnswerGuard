"""make export (spec docs/specs/2026-12-17-react-console-design.md, section 5, Export): writes web/public/data/
with exactly the API bodies for the committed example eval run plus the N_ASK newest finished ask runs that
recorded their prompts, so the console works with no backend (static mode). Ask runs made before the prompt split
recorded no requests.jsonl and are never exported. The folder is committed and rewritten from scratch on every
export."""

from __future__ import annotations

import json
import shutil
from collections.abc import Mapping
from datetime import UTC, datetime
from pathlib import Path

from answerguard import bodies
from answerguard.manifest import git_sha, stage_dir_name
from answerguard.models import load_settings
from answerguard.runner import Paths

N_ASK = 3


def records_prompts(ref: bodies.RunRef) -> bool:
    """Does the run's stage 2 manifest list requests.jsonl, the exact messages sent to the advisor?"""
    manifest = bodies.stage_entries(ref)[2]["manifest"] or {}
    return f"{stage_dir_name(2)}/requests.jsonl" in {o["path"] for o in manifest.get("outputs", [])}


def snapshot_refs(paths: Paths, example: Path) -> list[bodies.RunRef]:
    """The example eval run plus the N_ASK newest ask runs that finished and recorded their prompts, in the API's
    newest-first order."""
    refs = bodies.run_refs(paths.runs, example)
    asks = [
        r
        for r in refs
        if not r.is_example
        and bodies.kind_of(r) == "ask"
        and bodies.run_summary(r)["status"] == "done"
        and records_prompts(r)
    ]
    keep = {r.id for r in asks[:N_ASK]} | {r.id for r in refs if r.is_example}
    return [r for r in refs if r.id in keep]


def _write(path: Path, body: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(body, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def write_export(
    paths: Paths, out: Path | None = None, example: Path | None = None, env: Mapping[str, str] | None = None
) -> Path:
    out = out if out is not None else paths.root / "web/public/data"
    example = example if example is not None else paths.root / "docs/results/example_run"
    settings = load_settings(paths.settings)
    refs = snapshot_refs(paths, example)
    if out.exists():
        shutil.rmtree(out)
    _write(out / "models.json", bodies.models_body(settings, bodies.nvidia_key_present(settings, paths.root, env)))
    _write(out / "dataset.json", bodies.dataset_body(paths))
    _write(out / "runs.json", [bodies.run_summary(r) for r in refs])
    for r in refs:
        _write(out / "runs" / f"{r.id}.json", bodies.run_detail(r))
    _write(out / "audit.json", bodies.audit_body(refs))
    meta = {"exported_at": datetime.now(UTC).isoformat(timespec="seconds"), "git_sha": git_sha(paths.root)}
    _write(out / "meta.json", meta)
    return out
