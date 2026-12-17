"""API bodies for the console (spec docs/specs/2026-12-17-react-console-design.md, section 6), built only from run
folders, the data files and settings. api.py serves them live and export.py writes them as static files, so a
snapshot holds exactly what the API serves. No FastAPI import here.

Stage status: done = its manifest says ok; failed = its manifest says failed, or it never finished and the server
does not hold the run as live; running = the first stage without a manifest while the run is live; pending = every
later stage. A run is done when every expected stage is done, running while one stage runs, failed otherwise."""

from __future__ import annotations

import json
import os
import re
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from answerguard.llm import read_key
from answerguard.manifest import STAGES, read_jsonl, stage_dir_name
from answerguard.models import Settings, StageManifest, sha256_file
from answerguard.runner import Paths
from answerguard.stage_view import run_kind

RUN_ID = re.compile(r"^\d{8}-\d{6}(?:-\d+)?_(?:eval|ask)$")
STAGE_COUNT = {"eval": len(STAGES), "ask": len(STAGES) - 1}  # ask runs end at stage 5 decide


@dataclass(frozen=True)
class RunRef:
    """A run folder and the id the console shows for it."""

    id: str
    dir: Path
    is_example: bool = False


@dataclass(frozen=True)
class Live:
    """What the server knows about its one live run. alive: the run's thread is still running."""

    run_id: str
    alive: bool
    question: str
    started_at: str
    provider: str | None = None
    advisor_model: str | None = None
    judge_model: str | None = None
    error: str | None = None


def example_id(example: Path) -> str:
    """The id the example run had under runs/ (its metrics.json run_id), so its id and its audit rows agree."""
    metrics = example / stage_dir_name(6) / "metrics.json"
    if metrics.exists():
        return json.loads(metrics.read_text(encoding="utf-8"))["run_id"]
    return example.name


def run_refs(runs_root: Path, example: Path | None = None) -> list[RunRef]:
    """Run folders under runs/ plus the committed example run, newest first by id (a folder counts before its first
    manifest: a live run starts empty). If runs/ already holds the example's original, that folder is marked as the
    example instead of listing the run twice."""
    refs = []
    if runs_root.is_dir():
        names = sorted((p.name for p in runs_root.iterdir() if p.is_dir() and RUN_ID.match(p.name)), reverse=True)
        refs = [RunRef(name, runs_root / name) for name in names]
    if example is not None and (example / stage_dir_name(0) / "manifest.json").exists():
        ex_id = example_id(example)
        if any(r.id == ex_id for r in refs):
            refs = [RunRef(r.id, r.dir, True) if r.id == ex_id else r for r in refs]
        else:
            refs.append(RunRef(ex_id, example, True))
    return sorted(refs, key=_newest_first, reverse=True)


def _newest_first(ref: RunRef) -> tuple[str, int]:
    """Sort key: the id's timestamp, then its same-second number (X_ask is 1, then X-2_ask, X-10_ask), so a plain
    string sort never puts X-10 before X-2."""
    m = re.match(r"\d{8}-\d{6}-(\d+)_", ref.id)
    return ref.id[:15], int(m[1]) if m else 1


def kind_of(ref: RunRef) -> str:
    for kind in ("eval", "ask"):
        if ref.id.endswith(f"_{kind}"):
            return kind
    return run_kind(ref.dir)


def _manifest(run_dir: Path, number: int) -> dict | None:
    """The stage manifest exactly as written, or None if it is absent or not yet complete, valid JSON."""
    path = run_dir / stage_dir_name(number) / "manifest.json"
    if not path.exists():
        return None
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        StageManifest.model_validate(raw)
    except ValueError:  # JSONDecodeError and pydantic's ValidationError are both ValueErrors
        return None
    return raw


def _own(ref: RunRef, live: Live | None) -> Live | None:
    return live if live is not None and live.run_id == ref.id else None


def stage_entries(ref: RunRef, live: Live | None = None) -> list[dict]:
    """One entry per expected stage: number, name, status and the raw manifest (or None)."""
    own = _own(ref, live)
    is_live = own is not None and own.alive
    entries, stopped = [], False
    for number in range(STAGE_COUNT[kind_of(ref)]):
        manifest = _manifest(ref.dir, number)
        if manifest is not None:
            status = "done" if manifest["status"] == "ok" else "failed"
            stopped = stopped or status == "failed"
        elif stopped:
            status = "pending"
        else:
            status = "running" if is_live else "failed"
            stopped = True
        entries.append({"number": number, "name": STAGES[number], "status": status, "manifest": manifest})
    return entries


def run_status(entries: list[dict]) -> str:
    statuses = {e["status"] for e in entries}
    if statuses == {"done"}:
        return "done"
    return "running" if "running" in statuses else "failed"


def _error(entries: list[dict], own: Live | None) -> str | None:
    if own is not None and own.error:
        return own.error
    for e in entries:
        if e["status"] == "failed":
            name = f"stage {e['number']} {e['name']}"
            if e["manifest"] is not None:
                return f"{name} failed"
            return f"{name} never finished: the run stopped before it wrote its manifest"
    return None


def _first(entries: list[dict], key: str, numbers: tuple[int, ...]) -> str | None:
    for n in numbers:
        manifest = entries[n]["manifest"] if n < len(entries) else None
        if manifest and manifest.get(key):
            return manifest[key]
    return None


def _counts(entries: list[dict], number: int) -> dict:
    manifest = entries[number]["manifest"] if number < len(entries) else None
    return (manifest or {}).get("counts", {})


def _rows(run_dir: Path, entries: list[dict], rel: str) -> list[dict] | None:
    """The rows of one output file, or None if no manifest lists it or it no longer matches its sha256."""
    for e in entries:
        for out in (e["manifest"] or {}).get("outputs", []):
            if out["path"] == rel:
                path = run_dir / rel
                ok = path.is_file() and sha256_file(path) == out["sha256"]
                return read_jsonl(path) if ok else None
    return None


def run_summary(ref: RunRef, live: Live | None = None, entries: list[dict] | None = None) -> dict:
    """The /api/runs row. Provider and models come from the manifests; for the live run, from its resolved
    provider until a manifest records them. Counts are None until the stage that counts them has finished."""
    entries = entries if entries is not None else stage_entries(ref, live)
    own, kind, status = _own(ref, live), kind_of(ref), run_status(entries)
    load = entries[0]["manifest"]
    question = None
    if kind == "ask":
        rows = _rows(ref.dir, entries, f"{stage_dir_name(1)}/retrieval.jsonl")
        if rows is not None and len(rows) == 1:
            question = rows[0]["question"]
        elif rows is None and own is not None:
            question = own.question
    return {
        "id": ref.id,
        "kind": kind,
        "started_at": load["started"] if load else (own.started_at if own else None),
        "status": status,
        "provider": _first(entries, "provider", (2, 4, 6)) or (own.provider if own else None),
        "advisor_model": None
        if kind == "eval"
        else (_first(entries, "model", (2,)) or (own.advisor_model if own else None)),
        "judge_model": _first(entries, "model", (4, 6)) or (own.judge_model if own else None),
        "n_items": _counts(entries, 1).get("items"),
        "n_delivered": _counts(entries, 5).get("deliver"),
        "n_blocked": _counts(entries, 5).get("block"),
        "question": question,
        "git_sha": load["git_sha"] if load else None,
        "duration_s": round(sum((e["manifest"] or {}).get("duration_s", 0.0) for e in entries), 3),
        "error": None if status != "failed" else _error(entries, own),
        "is_example": ref.is_example,
    }


def run_detail(ref: RunRef, live: Live | None = None) -> dict:
    """The /api/runs/{id} body. Every output file the manifests list is served as rows (jsonl) or as metrics
    (metrics.json), unless its sha256 no longer matches: then it is left out and listed in integrity_failures."""
    entries = stage_entries(ref, live)
    files, failures, metrics = {}, [], None
    for e in entries:
        for out in (e["manifest"] or {}).get("outputs", []):
            rel, path = out["path"], ref.dir / out["path"]
            if not path.is_file() or sha256_file(path) != out["sha256"]:
                failures.append(rel)
            elif path.suffix == ".jsonl":
                files[rel] = read_jsonl(path)
            elif path.name == "metrics.json":
                metrics = json.loads(path.read_text(encoding="utf-8"))
    return {
        "summary": run_summary(ref, live, entries),
        "stages": entries,
        "files": files,
        "metrics": metrics,
        "integrity_failures": failures,
    }


def audit_body(refs: list[RunRef]) -> list[dict]:
    """Every audit record of the given runs in run order, each with the console's run id. A changed audit.jsonl
    is left out; a record seen twice (same run, time, conversation and question) is kept once."""
    seen, records = set(), []
    for ref in refs:
        for rec in _rows(ref.dir, stage_entries(ref), f"{stage_dir_name(5)}/audit.jsonl") or []:
            key = (rec["run_id"], rec["ts"], rec["conversation_id"], rec["question"])
            if key not in seen:
                seen.add(key)
                records.append(rec | {"run_id": ref.id})
    return records


def nvidia_key_present(settings: Settings, root: Path, env: Mapping[str, str] | None = None) -> bool:
    """Is an NVIDIA key set (environment, else .env)? Only this yes/no leaves the function, never the key."""
    env = os.environ if env is None else env
    return read_key(settings.profiles["nvidia"].api_key_env, env, root / ".env") is not None


def next_run(key_present: bool, last_probe: bool | None) -> tuple[str, str]:
    """Where a run with provider auto goes now, and why. Never probes: last_probe is the cached result."""
    if not key_present:
        return "ollama", "no key set"
    if last_probe is False:
        return "ollama", "the last NVIDIA probe failed"
    if last_probe is True:
        return "nvidia", "NVIDIA key set and the last probe passed"
    return "nvidia", "NVIDIA key set; each run probes both models first and uses local Ollama if they do not answer"


def models_body(
    settings: Settings, key_present: bool, last_probe: bool | None = None, ollama_reachable: bool | None = None
) -> dict:
    """The /api/models body: both profiles from settings.yaml and where the next run goes. Never key material."""
    provider, reason = next_run(key_present, last_probe)
    return {
        "next_run_provider": provider,
        "reason": reason,
        "nvidia_key_present": key_present,
        "ollama_reachable": ollama_reachable,
        "profiles": {
            name: {"base_url": p.base_url, "advisor_model": p.advisor_model, "judge_model": p.judge_model}
            for name, p in settings.profiles.items()
        },
        "settings": {
            "pass_threshold": settings.pass_threshold,
            "top_k": settings.top_k,
            "judge_top_k": settings.judge_top_k,
            "temperature": settings.temperature,
        },
    }


def dataset_body(paths: Paths) -> dict:
    """The /api/dataset body: the 23 excerpts and 15 labelled conversations as stored, plus their provenance."""
    return {
        "excerpts": read_jsonl(paths.rules),
        "conversations": read_jsonl(paths.conversations),
        "sources_md": (paths.rules.parent / "SOURCES.md").read_text(encoding="utf-8"),
        "provenance_md": (paths.conversations.parent / "PROVENANCE.md").read_text(encoding="utf-8"),
    }
