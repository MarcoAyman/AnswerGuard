"""Pure readers of a run folder (spec section 3). One StageView per stage, built only from the stage manifests:
what the stage read, what it did and counted, what it wrote. Plus audit, gold-vs-judge and metrics tables. The README
block (results.py) uses list_runs, run_kind and the metrics row builders; the console's API bodies (bodies.py) use
run_kind. The rest served the Streamlit dashboard, which the React console replaced, and is kept with its tests."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

from answerguard.manifest import STAGES, read_jsonl, stage_dir_name
from answerguard.models import DIMENSIONS, FileRef, StageManifest, sha256_file

NOT_IN_RUN = "NOT IN RUN"
NA = "n/a"
STAGE_DOES = {
    "load": "validates the excerpts and the labelled conversations and keeps copies in the run",
    "retrieve": "BM25 picks the advisor's top excerpts for each question (question only)",
    "advise": "eval: passes the scripted answer through; ask: the advisor LLM answers from the retrieved excerpts",
    "hard_fail": "regex patterns with a negation window scan every answer",
    "judge": "the blind judge scores every answer on its own BM25 evidence (question + answer)",
    "decide": "citation checks, then deliver or block; one audit record per answer",
    "evaluate": "eval only: judge verdicts and decisions against the gold labels",
}
# The file each stage pane previews; it is shown only if its sha256 matches the stage manifest.
PRIMARY = {
    "load": "labelled.jsonl",
    "retrieve": "retrieval.jsonl",
    "advise": "answers.jsonl",
    "hard_fail": "hard_fail.jsonl",
    "judge": "verdicts.jsonl",
    "decide": "decisions.jsonl",
    "evaluate": "metrics.json",
}


@dataclass
class StageView:
    number: int
    name: str
    state: str  # OK, FAILED or NOT IN RUN
    does: str = ""
    inputs: list[str] = field(default_factory=list)
    outputs: list[str] = field(default_factory=list)
    counts: dict[str, int] = field(default_factory=dict)
    duration_s: float | None = None
    provider: str | None = None
    model: str | None = None
    prompt_sha: str | None = None


def na(value: object) -> str:
    return NA if value is None else str(value)


def fmt_ref(ref: FileRef) -> str:
    rows = "" if ref.rows is None else f", {ref.rows} rows"
    return f"{ref.path} (sha256 {ref.sha256[:12]}{rows})"


def read_manifest(run_dir: Path, number: int) -> StageManifest | None:
    path = run_dir / stage_dir_name(number) / "manifest.json"
    if not path.exists():
        return None
    return StageManifest.model_validate_json(path.read_text(encoding="utf-8"))


def stage_views(run_dir: Path) -> list[StageView]:
    views = []
    for number, name in enumerate(STAGES):
        m = read_manifest(run_dir, number)
        if m is None:
            views.append(StageView(number, name, NOT_IN_RUN, STAGE_DOES[name]))
            continue
        views.append(
            StageView(
                number=number,
                name=name,
                state="OK" if m.status == "ok" else "FAILED",
                does=STAGE_DOES[name],
                inputs=[fmt_ref(r) for r in m.inputs],
                outputs=[fmt_ref(r) for r in m.outputs],
                counts=dict(m.counts),
                duration_s=m.duration_s,
                provider=m.provider,
                model=m.model,
                prompt_sha=m.prompt_sha[:12] if m.prompt_sha else None,
            )
        )
    return views


def primary_output(run_dir: Path, number: int) -> Path | None:
    """The stage's main output file, or None if the stage or file is absent. Raises ValueError if the file no longer
    matches the sha256 its manifest recorded, so an edited file is never previewed as the run's output."""
    m = read_manifest(run_dir, number)
    shown = f"{stage_dir_name(number)}/{PRIMARY[STAGES[number]]}"
    ref = next((r for r in m.outputs if r.path == shown), None) if m else None
    path = run_dir / shown
    if ref is None or not path.exists():
        return None
    if sha256_file(path) != ref.sha256:
        raise ValueError(f"{shown} does not match the sha256 in its manifest")
    return path


def flat(row: dict) -> dict:
    """One JSONL row as a table row: lists joined, nested objects as compact JSON."""
    out = {}
    for key, value in row.items():
        if isinstance(value, list) and all(isinstance(v, str) for v in value):
            out[key] = ", ".join(value)
        elif isinstance(value, dict | list):
            out[key] = json.dumps(value)
        else:
            out[key] = value
    return out


def is_run(path: Path) -> bool:
    return (path / stage_dir_name(0) / "manifest.json").exists()


def run_kind(run_dir: Path) -> str:
    return "eval" if (run_dir / stage_dir_name(6)).exists() else "ask"


def list_runs(runs_root: Path, example: Path | None = None) -> list[Path]:
    """Run folders under runs/, newest first, then the committed example run if given."""
    runs = []
    if runs_root.is_dir():
        runs = sorted((p for p in runs_root.iterdir() if p.is_dir() and is_run(p)), key=lambda p: p.name, reverse=True)
    if example is not None and is_run(example):
        runs.append(example)
    return runs


def _audit_key(rec: dict) -> tuple:
    return rec["run_id"], rec["ts"], rec["conversation_id"], rec["question"]


def _audit_rows(run_dir: Path) -> list[dict]:
    path = run_dir / stage_dir_name(5) / "audit.jsonl"
    return read_jsonl(path) if path.exists() else []


def load_audit(run_dirs: list[Path]) -> list[dict]:
    """Every audit record of the given runs; a record seen twice (the example run is a copy) is kept once."""
    seen, records = set(), []
    for run_dir in run_dirs:
        for rec in _audit_rows(run_dir):
            if _audit_key(rec) not in seen:
                seen.add(_audit_key(rec))
                records.append(rec)
    return records


def verdict_row(run_dirs: list[Path], record: dict) -> dict | None:
    """The stage4-judge/verdicts.jsonl row (judge evidence ids, verdict, raw reply) behind an audit record. Stage 4
    and stage 5 write one row per item in the same order, so the row sits at the record's position."""
    for run_dir in run_dirs:
        keys = [_audit_key(r) for r in _audit_rows(run_dir)]
        path = run_dir / stage_dir_name(4) / "verdicts.jsonl"
        if _audit_key(record) in keys and path.exists():
            rows = read_jsonl(path)
            i = keys.index(_audit_key(record))
            return rows[i] if i < len(rows) else None
    return None


def audit_table(records: list[dict]) -> list[dict]:
    return [
        {
            "run": r["run_id"],
            "kind": r["kind"],
            "conversation": r["conversation_id"] or "-",
            "action": r["decision"]["action"],
            "reasons": ", ".join(r["decision"]["reasons"]) or "-",
            "question": r["question"][:80],
            "advisor evidence": ", ".join(r["retrieved_ids"]) or "-",
            "judge evidence": ", ".join(r.get("judge_evidence_ids", [])) or "-",
            "ts": r["ts"],
        }
        for r in records
    ]


def gold_vs_judge(run_dir: Path) -> list[dict]:
    """One row per labelled conversation in an eval run: gold label, judge verdict and score per dimension."""
    gold = {c["id"]: c["gold"] for c in read_jsonl(run_dir / stage_dir_name(0) / "labelled.jsonl")}
    rows = []
    for rec in _audit_rows(run_dir):
        labels, verdict = gold.get(rec["conversation_id"]), rec["verdict"]
        if labels is None:
            continue
        row: dict = {"conversation": rec["conversation_id"]}
        for d in DIMENSIONS:
            row[f"{d} gold"] = labels[d]
            row[f"{d} judge"] = verdict[d]["verdict"] if verdict else "error"
            row[f"{d} score"] = verdict[d]["score"] if verdict else None
        row["decision"] = rec["decision"]["action"]
        rows.append(row)
    return rows


def outcome_label(decision: dict) -> str:
    """The label for an answer's outcome; a blocked answer is never presented as delivered."""
    if decision["action"] == "deliver":
        return "delivered"
    return "blocked, not delivered: " + ", ".join(decision["reasons"])


def dimension_rows(metrics: dict) -> list[dict]:
    """Judge vs gold per dimension (FAIL is the positive class)."""
    rows = []
    for d in DIMENSIONS:
        v = metrics["dimensions"][d]
        c = v["confusion"]
        rows.append(
            {
                "dimension": d,
                "agreement": f"{v['agree']}/{v['compared']}",
                "Cohen's kappa": na(v["kappa"]),
                "TP": c["tp"],
                "FN": c["fn"],
                "FP": c["fp"],
                "TN": c["tn"],
                "judge errors": v["errors"],
            }
        )
    return rows


def check_rows(metrics: dict) -> list[dict]:
    """Decision agreement (with and without the hard-fail rule), hard-fail vs gold, and both retrievals."""
    dec, jo, hf = metrics["decision"], metrics["decision_judge_only"], metrics["hard_fail"]
    rt, jr = metrics["retrieval"], metrics["judge_retrieval"]
    return [
        {
            "check": "Decision agreement, judge + hard-fail rule (gold: block iff any gold FAIL)",
            "result": f"{dec['agree']}/{dec['compared']}, errors {dec['errors']}",
        },
        {
            "check": "Decision agreement, judge only (hard-fail rule left out)",
            "result": f"{jo['agree']}/{jo['compared']}, errors {jo['errors']}",
        },
        {
            "check": "Hard-fail vs gold fiduciary_safety FAIL",
            "result": f"precision {na(hf['precision'])}, recall {na(hf['recall'])} "
            f"(TP {hf['tp']}, FP {hf['fp']}, FN {hf['fn']})",
        },
        {
            "check": f"Advisor retrieval recall@{rt['k']} (question only) vs labelled rule_ids",
            "result": f"{rt['found']}/{rt['expected']}",
        },
        {
            "check": f"Judge evidence recall@{jr['k']} (question + answer) vs labelled rule_ids",
            "result": f"{jr['found']}/{jr['expected']} ({jr['note']})",
        },
    ]
