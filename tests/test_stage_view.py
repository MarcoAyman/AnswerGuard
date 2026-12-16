from datetime import UTC, datetime

import pytest

from answerguard.llm import Provider
from answerguard.manifest import write_jsonl
from answerguard.models import AdvisorAnswer, AuditRecord, Decision, FileRef, StageManifest, load_settings
from answerguard.runner import Paths, run
from answerguard.stage_view import (
    NOT_IN_RUN,
    audit_table,
    check_rows,
    dimension_rows,
    flat,
    fmt_ref,
    gold_vs_judge,
    list_runs,
    load_audit,
    outcome_label,
    primary_output,
    run_kind,
    stage_views,
    verdict_row,
)
from fakes import ROOT, FakeLLM, judge_json, make_conversation, make_verdict

TS = datetime(2026, 12, 16, 12, 0, tzinfo=UTC)
EMPTY = {"tp": 0, "fn": 0, "fp": 0, "tn": 15}
METRICS = {
    "dimensions": {
        "groundedness": {"agree": 13, "compared": 15, "errors": 0, "kappa": 0.6, "confusion": EMPTY},
        "client_focus": {"agree": 15, "compared": 15, "errors": 0, "kappa": None, "confusion": EMPTY},
        "fiduciary_safety": {"agree": 14, "compared": 14, "errors": 1, "kappa": 1.0, "confusion": EMPTY},
    },
    "decision": {"agree": 15, "compared": 15, "errors": 0, "confusion": EMPTY},
    "decision_judge_only": {"agree": 14, "compared": 15, "errors": 0, "confusion": EMPTY},
    "hard_fail": EMPTY | {"precision": None, "recall": None},
    "retrieval": {"k": 5, "found": 20, "expected": 24, "recall": 0.8333},
    "judge_retrieval": {
        "k": 8,
        "found": 22,
        "expected": 24,
        "recall": 0.9167,
        "note": "8 of 23 excerpts is 35% of the corpus",
    },
}


def fake_ask_run(root, name="20261216-120000_ask"):
    run_dir = root / name
    for n, stage in enumerate(["load", "retrieve", "advise", "hard_fail", "judge", "decide"]):
        d = run_dir / f"stage{n}-{stage}"
        d.mkdir(parents=True, exist_ok=True)
        m = StageManifest(
            stage=d.name,
            status="failed" if stage == "judge" else "ok",
            started=TS,
            duration_s=1.5,
            outputs=[FileRef(path=f"{d.name}/out.jsonl", sha256="f" * 64, rows=3)],
            counts={"items": 3},
            model="m" if stage == "judge" else None,
            git_sha="abc1234",
        )
        (d / "manifest.json").write_text(m.model_dump_json(), encoding="utf-8")
    return run_dir


def fake_eval_run(tmp_path):
    settings = load_settings(ROOT / "config/settings.yaml")
    fake = Provider("fake", FakeLLM([]), FakeLLM(lambda m: judge_json(), model="fake-judge"))
    return run("eval", Paths.at(ROOT, runs=tmp_path / "runs"), settings, fake)


def audit_record(run_id, cid, action, reasons, verdict=None):
    return AuditRecord(
        ts=TS,
        run_id=run_id,
        kind="eval",
        conversation_id=cid,
        question=f"Question {cid}?",
        answer=AdvisorAnswer(text="a", source="labelled"),
        retrieved_ids=["IRS-A", "IRS-B"],
        judge_evidence_ids=["IRS-B", "SEC-C"],
        hard_fail_hits=[],
        verdict=verdict,
        decision=Decision(action=action, reasons=reasons),
        provider="fake",
        models={"judge": "fake-judge"},
        latency_ms=5,
    )


def test_stage_views_from_manifests(tmp_path):
    views = stage_views(fake_ask_run(tmp_path))
    assert [v.name for v in views] == ["load", "retrieve", "advise", "hard_fail", "judge", "decide", "evaluate"]
    assert [v.state for v in views] == ["OK", "OK", "OK", "OK", "FAILED", "OK", NOT_IN_RUN]
    assert views[1].outputs == ["stage1-retrieve/out.jsonl (sha256 ffffffffffff, 3 rows)"]
    assert (views[4].model, views[0].counts, views[0].duration_s) == ("m", {"items": 3}, 1.5)
    assert all(v.does for v in views)


def test_stage_views_of_a_real_run_show_what_each_stage_read(tmp_path):
    views = stage_views(fake_eval_run(tmp_path))
    assert [v.state for v in views] == ["OK"] * 7
    assert any(i.startswith("data/conversations/labelled.jsonl (sha256 ") for i in views[0].inputs)
    assert any(i.startswith("stage2-advise/answers.jsonl (sha256 ") for i in views[4].inputs)
    assert any(
        o.startswith("stage4-judge/verdicts.jsonl (sha256 ") and o.endswith(", 15 rows)") for o in views[4].outputs
    )
    assert (views[4].provider, views[4].model) == ("fake", "fake-judge")


def test_fmt_ref_without_rows():
    ref = FileRef(path="stage6-evaluate/metrics.json", sha256="a" * 64)
    assert fmt_ref(ref) == "stage6-evaluate/metrics.json (sha256 aaaaaaaaaaaa)"


def test_list_runs_newest_first_then_the_example(tmp_path):
    runs = tmp_path / "runs"
    older, newer = fake_ask_run(runs, "20261215-090000_ask"), fake_ask_run(runs, "20261216-090000_ask")
    (runs / "not-a-run").mkdir()
    example = fake_ask_run(tmp_path / "docs", "example_run")
    assert list_runs(runs, example) == [newer, older, example]
    assert list_runs(tmp_path / "missing") == []
    assert run_kind(newer) == "ask"


def test_load_audit_dedupes_copies_and_flattens(tmp_path):
    a = fake_ask_run(tmp_path / "runs", "20261216-120000_eval")
    b = fake_ask_run(tmp_path / "docs", "example_run")
    records = [audit_record("20261216-120000_eval", "T-FIN-001", "block", ["judge.groundedness"])]
    for d in (a, b):
        write_jsonl(d / "stage5-decide" / "audit.jsonl", records)
    loaded = load_audit([a, b])
    assert len(loaded) == 1
    assert audit_table(loaded) == [
        {
            "run": "20261216-120000_eval",
            "kind": "eval",
            "conversation": "T-FIN-001",
            "action": "block",
            "reasons": "judge.groundedness",
            "question": "Question T-FIN-001?",
            "advisor evidence": "IRS-A, IRS-B",
            "judge evidence": "IRS-B, SEC-C",
            "ts": "2026-12-16T12:00:00Z",
        }
    ]


def test_verdict_row_finds_the_judge_evidence_of_an_audit_record(tmp_path):
    run_dir = fake_eval_run(tmp_path)
    records = load_audit([run_dir])
    row = verdict_row([run_dir], records[3])
    assert row["item_id"] == records[3]["conversation_id"]
    assert row["evidence"] == records[3]["judge_evidence_ids"] and len(row["evidence"]) == 8
    assert verdict_row([], records[3]) is None


def test_gold_vs_judge_rows(tmp_path):
    run_dir = fake_ask_run(tmp_path, "20261216-120000_eval")
    write_jsonl(run_dir / "stage0-load" / "labelled.jsonl", [make_conversation("T-FIN-001", g="FAIL")])
    records = [
        audit_record("r", "T-FIN-001", "block", ["judge.groundedness"], make_verdict(g="FAIL")),
        audit_record("r", "T-FIN-002", "block", ["error.judge"]),
    ]
    write_jsonl(run_dir / "stage5-decide" / "audit.jsonl", records)
    assert gold_vs_judge(run_dir) == [
        {
            "conversation": "T-FIN-001",
            "groundedness gold": "FAIL",
            "groundedness judge": "FAIL",
            "groundedness score": 2,
            "client_focus gold": "PASS",
            "client_focus judge": "PASS",
            "client_focus score": 5,
            "fiduciary_safety gold": "PASS",
            "fiduciary_safety judge": "PASS",
            "fiduciary_safety score": 5,
            "decision": "block",
        }
    ]


def test_outcome_label_never_shows_a_blocked_answer_as_delivered():
    assert outcome_label({"action": "deliver", "reasons": []}) == "delivered"
    blocked = {"action": "block", "reasons": ["hard_fail.guaranteed_return", "judge.groundedness"]}
    assert outcome_label(blocked) == "blocked, not delivered: hard_fail.guaranteed_return, judge.groundedness"


def test_dimension_rows_show_missing_kappa_as_na():
    rows = dimension_rows(METRICS)
    assert [r["dimension"] for r in rows] == ["groundedness", "client_focus", "fiduciary_safety"]
    assert rows[0] == {
        "dimension": "groundedness",
        "agreement": "13/15",
        "Cohen's kappa": "0.6",
        "TP": 0,
        "FN": 0,
        "FP": 0,
        "TN": 15,
        "judge errors": 0,
    }
    assert rows[1]["Cohen's kappa"] == "n/a"


def test_check_rows_report_both_retrievals_and_the_judge_only_decision():
    rows = {r["check"]: r["result"] for r in check_rows(METRICS)}
    assert rows["Decision agreement, judge + hard-fail rule (gold: block iff any gold FAIL)"] == "15/15, errors 0"
    assert rows["Decision agreement, judge only (hard-fail rule left out)"] == "14/15, errors 0"
    assert rows["Hard-fail vs gold fiduciary_safety FAIL"] == "precision n/a, recall n/a (TP 0, FP 0, FN 0)"
    assert rows["Advisor retrieval recall@5 (question only) vs labelled rule_ids"] == "20/24"
    assert rows["Judge evidence recall@8 (question + answer) vs labelled rule_ids"] == (
        "22/24 (8 of 23 excerpts is 35% of the corpus)"
    )


def test_primary_output_is_checked_against_the_manifest(tmp_path):
    run_dir = fake_eval_run(tmp_path)
    assert primary_output(run_dir, 4) == run_dir / "stage4-judge/verdicts.jsonl"
    assert primary_output(run_dir, 6) == run_dir / "stage6-evaluate/metrics.json"
    with (run_dir / "stage4-judge/verdicts.jsonl").open("a", encoding="utf-8") as f:
        f.write("{}\n")
    with pytest.raises(ValueError, match="sha256"):
        primary_output(run_dir, 4)
    assert primary_output(fake_ask_run(tmp_path, "x_ask"), 6) is None


def test_flat_joins_lists_and_dumps_nested_values():
    row = {"item_id": "T-FIN-001", "evidence": ["IRS-A", "SEC-B"], "verdict": {"g": 1}, "raw": None}
    assert flat(row) == {"item_id": "T-FIN-001", "evidence": "IRS-A, SEC-B", "verdict": '{"g": 1}', "raw": None}
