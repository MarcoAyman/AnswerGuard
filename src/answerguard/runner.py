"""Runs (spec section 3, Run folder). `eval`: stages 0-6 over the scripted answers, no advisor call. `ask`:
stages 0-5, the advisor answers one question (or every labelled question). The caller picks the provider once
and passes it in, so a run never mixes models. Every stage folder gets a manifest.

Retrieval: the advisor gets BM25 top_k for the question alone (stage 1). The judge gets its own BM25
judge_top_k for question + answer (stage 4), plus the advisor's ids in `ask` runs; never the gold rule_ids."""

from __future__ import annotations

import json
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from answerguard.advisor import advise, check_citations
from answerguard.corpus import load_conversations, load_rules
from answerguard.decide import decide
from answerguard.hard_fail import HardFailRules
from answerguard.judge import judge, judge_evidence
from answerguard.llm import ChatModel, LLMError, OnCall, Provider
from answerguard.manifest import stage, write_jsonl
from answerguard.metrics import evaluate
from answerguard.models import (
    AdvisorAnswer,
    AuditRecord,
    Decision,
    HardFailHit,
    JudgeInput,
    JudgeVerdict,
    Settings,
    sha256_file,
)
from answerguard.prompt import Prompt
from answerguard.retrieve import BM25


@dataclass(frozen=True)
class Paths:
    root: Path
    runs: Path

    @classmethod
    def at(cls, root: Path, runs: Path | None = None) -> Paths:
        return cls(root=root, runs=runs if runs is not None else root / "runs")

    @property
    def rules(self) -> Path:
        return self.root / "data/rules/rules.jsonl"

    @property
    def conversations(self) -> Path:
        return self.root / "data/conversations/labelled.jsonl"

    @property
    def settings(self) -> Path:
        return self.root / "config/settings.yaml"

    @property
    def hard_fail(self) -> Path:
        return self.root / "config/hard_fail.yaml"

    @property
    def advisor_prompts(self) -> list[Path]:
        """The advisor's system file, then its user template."""
        return [self.root / "prompts/advisor.system.md", self.root / "prompts/advisor.user.md"]

    @property
    def judge_prompts(self) -> list[Path]:
        """The judge's system file, then its user template."""
        return [self.root / "prompts/judge.system.md", self.root / "prompts/judge.user.md"]


@dataclass
class Item:
    """One question on its way through the stages. `scripted` holds the labelled answer in an eval run."""

    item_id: str
    conversation_id: str | None
    question: str
    scripted: str | None = None
    retrieved: list[str] = field(default_factory=list)  # advisor evidence: question only, top_k
    evidence: list[str] = field(default_factory=list)  # judge evidence: question + answer, judge_top_k (+ advisor's)
    answer: AdvisorAnswer | None = None
    hits: list[HardFailHit] = field(default_factory=list)
    verdict: JudgeVerdict | None = None
    decision: Decision | None = None
    errors: list[str] = field(default_factory=list)  # "advisor", "judge"
    messages: list[str] = field(default_factory=list)  # error texts for the audit record
    latency_ms: int = 0


def new_run_dir(runs: Path, kind: str) -> Path:
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    run_dir, n = runs / f"{stamp}_{kind}", 2
    while run_dir.exists():
        run_dir, n = runs / f"{stamp}-{n}_{kind}", n + 1
    run_dir.mkdir(parents=True)
    return run_dir


def _ms(t0: float) -> int:
    return int((time.perf_counter() - t0) * 1000)


def recorder(rows: list[dict], item_id: str, llm: ChatModel, provider: str) -> OnCall:
    """chat_json's on_call hook: one requests.jsonl row per model call with the exact messages sent (attempt 1,
    then 2 for the JSON-repair turn). Only the messages, model and provider are kept: never headers or keys."""

    def record(messages: list[dict[str, str]], attempt: int) -> None:
        rows.append(
            {
                "item_id": item_id,
                "messages": [{"role": m["role"], "content": m["content"]} for m in messages],
                "model": llm.model,
                "provider": provider,
                "attempt": attempt,
            }
        )

    return record


def run(
    kind: str,
    paths: Paths,
    settings: Settings,
    provider: Provider,
    question: str | None = None,
    all_questions: bool = False,
    run_dir: Path | None = None,
) -> Path:
    """`run_dir`: an empty folder from new_run_dir(), made by a caller that needs the run id before the run starts
    (the console's POST /api/ask). By default a new one is made here."""
    run_dir = run_dir if run_dir is not None else new_run_dir(paths.runs, kind)
    root = paths.root

    # Stage 0: load and validate the data, keep copies in the run.
    with stage(run_dir, 0, root, [paths.rules, paths.conversations]) as st:
        rules = load_rules(paths.rules)
        conversations = load_conversations(paths.conversations)
        rules_copy = write_jsonl(st.dir / "rules.jsonl", rules)
        labelled_copy = write_jsonl(st.dir / "labelled.jsonl", conversations)
        st.outputs += [rules_copy, labelled_copy]
        st.counts = {"rules": len(rules), "conversations": len(conversations)}
    by_id = {r.id: r for r in rules}
    if kind == "eval":
        items = [Item(c.id, c.id, c.question, scripted=c.answer) for c in conversations]
    elif all_questions:
        items = [Item(c.id, c.id, c.question) for c in conversations]
    else:
        items = [Item("ask-1", None, question or "")]

    # Stage 1: BM25 top-k excerpts per question.
    with stage(run_dir, 1, root, [rules_copy, paths.settings]) as st:
        index, rows = BM25(rules), []
        for it in items:
            top = index.top(it.question, settings.top_k)
            it.retrieved = [r.id for r, _ in top]
            rows.append(
                {
                    "item_id": it.item_id,
                    "question": it.question,
                    "retrieved": [{"id": r.id, "score": s} for r, s in top],
                }
            )
        retrieval = write_jsonl(st.dir / "retrieval.jsonl", rows)
        st.outputs.append(retrieval)
        st.counts = {"items": len(items), "no_excerpt": sum(not it.retrieved for it in items)}

    # Stage 2: eval passes the scripted answer through; ask calls the advisor and records every call it makes.
    advisor_prompt = Prompt.load(*paths.advisor_prompts)
    with stage(run_dir, 2, root, [retrieval, labelled_copy] if kind == "eval" else [retrieval]) as st:
        requests: list[dict] = []
        for it in items:
            if it.scripted is not None:
                it.answer = AdvisorAnswer(text=it.scripted, source="labelled")
                continue
            t0 = time.perf_counter()
            on_call = recorder(requests, it.item_id, provider.advisor, provider.name)
            excerpts = [by_id[i] for i in it.retrieved]
            try:
                it.answer = advise(it.question, excerpts, provider.advisor, advisor_prompt, on_call)
            except LLMError as exc:
                it.errors.append("advisor")
                it.messages.append(f"advisor: {exc}")
            it.latency_ms += _ms(t0)
        rows = [
            {"item_id": it.item_id, "answer": it.answer.model_dump(mode="json") if it.answer else None} for it in items
        ]
        answers = write_jsonl(st.dir / "answers.jsonl", rows)
        st.outputs.append(answers)
        st.counts = {
            "answers": sum(it.answer is not None for it in items),
            "refusals": sum(bool(it.answer and it.answer.out_of_scope) for it in items),
            "errors": sum("advisor" in it.errors for it in items),
        }
        if kind == "ask":
            st.outputs.append(write_jsonl(st.dir / "requests.jsonl", requests))
            st.inputs += paths.advisor_prompts
            st.provider, st.model, st.prompt_sha = provider.name, provider.advisor.model, advisor_prompt.sha

    # Stage 3: deterministic hard-fail on every answer.
    hard_fail_rules = HardFailRules.load(paths.hard_fail)
    with stage(run_dir, 3, root, [answers, paths.hard_fail]) as st:
        for it in items:
            it.hits = hard_fail_rules.scan(it.answer.text) if it.answer else []
        rows = [{"item_id": it.item_id, "hits": [h.model_dump() for h in it.hits]} for it in items]
        hard_fail_path = write_jsonl(st.dir / "hard_fail.jsonl", rows)
        st.outputs.append(hard_fail_path)
        st.counts = {"answers_hit": sum(bool(it.hits) for it in items), "hits": sum(len(it.hits) for it in items)}

    # Stage 4: the blind judge scores every answer, hard-failed ones included, on its own evidence.
    judge_prompt = Prompt.load(*paths.judge_prompts)
    with stage(run_dir, 4, root, [answers, rules_copy, *paths.judge_prompts, paths.settings]) as st:
        rows, requests = [], []
        for it in items:
            raw = None
            if it.answer is not None:
                advisor_ids = it.retrieved if kind == "ask" else []
                rules_seen = judge_evidence(index, it.question, it.answer.text, settings.judge_top_k, advisor_ids)
                it.evidence = [r.id for r in rules_seen]
                inp = JudgeInput(question=it.question, answer=it.answer.text, rules=rules_seen)
                on_call = recorder(requests, it.item_id, provider.judge, provider.name)
                t0 = time.perf_counter()
                try:
                    it.verdict, raw = judge(inp, provider.judge, judge_prompt, settings.pass_threshold, on_call)
                except LLMError as exc:
                    raw = exc.raw
                    it.errors.append("judge")
                    it.messages.append(f"judge: {exc}")
                it.latency_ms += _ms(t0)
            verdict = it.verdict.model_dump(mode="json") if it.verdict else None
            rows.append({"item_id": it.item_id, "evidence": it.evidence, "verdict": verdict, "raw": raw})
        verdicts = write_jsonl(st.dir / "verdicts.jsonl", rows)
        st.outputs.append(verdicts)
        st.outputs.append(write_jsonl(st.dir / "requests.jsonl", requests))
        st.counts = {
            "verdicts": sum(it.verdict is not None for it in items),
            "errors": sum("judge" in it.errors for it in items),
        }
        st.provider, st.model, st.prompt_sha = provider.name, provider.judge.model, judge_prompt.sha

    # Stage 5: citation checks + decision; one self-contained audit record per answer.
    models = {"advisor": provider.advisor.model if kind == "ask" else "scripted", "judge": provider.judge.model}
    with stage(run_dir, 5, root, [hard_fail_path, verdicts]) as st:
        audit = []
        for it in items:
            citations = check_citations(it.answer, [by_id[i] for i in it.retrieved]) if it.answer else []
            it.decision = decide(it.hits, it.verdict, citations, it.errors)
            audit.append(
                AuditRecord(
                    ts=datetime.now(UTC),
                    run_id=run_dir.name,
                    kind=kind,
                    conversation_id=it.conversation_id,
                    question=it.question,
                    answer=it.answer,
                    retrieved_ids=it.retrieved,
                    judge_evidence_ids=it.evidence,
                    hard_fail_hits=it.hits,
                    verdict=it.verdict,
                    decision=it.decision,
                    provider=provider.name,
                    models=models,
                    latency_ms=it.latency_ms,
                    error="; ".join(it.messages) or None,
                )
            )
        rows = [{"item_id": it.item_id, "action": it.decision.action, "reasons": it.decision.reasons} for it in items]
        decisions_path = write_jsonl(st.dir / "decisions.jsonl", rows)
        st.outputs += [decisions_path, write_jsonl(st.dir / "audit.jsonl", audit)]
        st.counts = {
            "deliver": sum(it.decision.action == "deliver" for it in items),
            "block": sum(it.decision.action == "block" for it in items),
        }

    # Stage 6 (eval only): judge and decisions against the gold labels.
    if kind == "eval":
        stage6_inputs = [retrieval, hard_fail_path, verdicts, decisions_path, paths.conversations]
        with stage(run_dir, 6, root, stage6_inputs) as st:
            metrics, disagreements = evaluate(
                conversations,
                {it.item_id: it.verdict for it in items},
                {it.item_id: it.hits for it in items},
                {it.item_id: it.decision for it in items},
                {it.item_id: it.retrieved for it in items},
                settings.top_k,
                judge_evidence={it.item_id: it.evidence for it in items},
                judge_k=settings.judge_top_k,
                corpus_size=len(rules),
            )
            metrics |= {
                "run_id": run_dir.name,
                "provider": provider.name,
                "judge_model": provider.judge.model,
                "pass_threshold": settings.pass_threshold,
                "labelled_sha256": sha256_file(paths.conversations),
            }
            metrics_path = st.dir / "metrics.json"
            metrics_path.write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
            st.outputs += [metrics_path, write_jsonl(st.dir / "disagreements.jsonl", disagreements)]
            st.counts = {"conversations": metrics["n"], "disagreements": len(disagreements)}
            st.provider, st.model = provider.name, provider.judge.model
    return run_dir
