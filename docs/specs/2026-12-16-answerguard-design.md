# AnswerGuard: restructure design spec (FINAL, 2026-12-16)

Status (2026-12-18): built; the dashboard section is superseded by 2026-12-17-react-console-design.md (React console). The rest describes the pipeline as built.

Goal: a local harness between two LLMs. An advisor answers a client question from SEC/FINRA/IRS text only. Before the answer is delivered, a deterministic hard-fail rule and a blind LLM judge inspect it, and the harness delivers or blocks it. Every verdict is logged and shown in a local audit console (Streamlit in this spec; the React console replaced it).

Repo: GitHub `MarcoAyman/AnswerGuard` (v1 history `9501173`, `1b31b25`). Product name **AnswerGuard**, package `answerguard`.

## 1. Current state (v1, to be replaced)

Flat `src/`, Gemini-only, no tests, no CI, no `.gitignore`; `.env` (empty key value, nothing leaked), `__pycache__/` and `logs/` are tracked. Reusable: `data/transcripts.json` (15 conversations: question + scripted answer, PASS/FAIL gold on three dimensions; FAIL counts 4 / 7 / 5).

Defects to fix: (1) v1 judges a regenerated answer while the gold labels describe the scripted one, so agreement was never measured; (2) `FIDUCIARY_HARD_FAIL_SIGNALS` is dead code; (3) the 15 KB entries are paraphrases from mixed sources (CFPB, FDIC, CFTC, Fed, Treasury), so "SEC, FINRA and IRS only" is false; (4) no agreement or κ numbers exist.

The local project `answer-guard/app` (e-commerce guard) is a different product: not touched, nothing copied.

## 2. Claims contract

| Claim | Must exist to be literally true |
|---|---|
| 1. Two-agent harness; advisor answers only from SEC, FINRA and IRS rules | Corpus with `source_body ∈ {SEC, FINRA, IRS}` enforced by Pydantic. The advisor sees only retrieved excerpts, returns JSON with `cited_rule_ids` + `quotes`, and refuses when nothing applies. Code checks: cited ids ⊆ retrieved ids, every quote is a substring of its cited rule. |
| 2. Blind LLM judge scores every answer on 3 dimensions | `JudgeInput{question, answer, rules}` with `extra="forbid"`. The judge runs on every answer, including hard-failed ones. A leak test asserts no label, scenario, conversation id, model name or hard-fail result is in the judge prompt. |
| 3. Hard-fail rejects guaranteed returns / unlicensed advice | `hard_fail.py` + `config/hard_fail.yaml`, two categories. A hit forces BLOCK whatever the judge says. |
| 4. Judge tested on 15 labelled conversations; every verdict logged to an audit dashboard | `eval` run judges the 15 **scripted** answers and writes metrics. Every decision is one audit record. The dashboard has an Audit page (built as the React console's Audit log). |

## 3. Design

**Stack:** Python 3.11, uv, `pydantic`, `httpx`, `pyyaml`, `streamlit` (as built: `fastapi` and `uvicorn` serve the React console instead); dev `ruff`, `pytest`. No LangChain, no SDKs, no BM25 library, no respx.

**Run folder:** `runs/<YYYYMMDD-HHMMSS>_<kind>/stageN-name/`, each with its output file and `manifest.json` = {stage, status, started, duration_s, inputs[{path, sha256, rows}], outputs[same], counts, provider, model, prompt_sha, git_sha}.

| # | Stage | Input → Output |
|---|---|---|
| 0 | load | `data/conversations/labelled.jsonl`, `data/rules/rules.jsonl` → validated copies |
| 1 | retrieve | question → `retrieval.jsonl` (advisor evidence: top-5 rule ids for the question alone, BM25 scores; BM25 is ~40 lines of pure Python) |
| 2 | advise | question + retrieved rules → `answers.jsonl`. `eval`: scripted answer passed through (`source=labelled`). `ask`: advisor LLM (`source=advisor_llm`). |
| 3 | hard_fail | answer → `hard_fail.jsonl` (category, pattern id, span) |
| 4 | judge | question + answer → the judge's own BM25 top-8 (query = question + answer; in `ask` runs plus the advisor's 5, so every cited rule is visible) → `JudgeInput` → `verdicts.jsonl` (evidence ids, 3 dimensions, raw response kept) |
| 5 | decide | hard_fail + verdicts + citation checks → `decisions.jsonl` and `audit.jsonl` (one self-contained record per answer) |
| 6 | evaluate (`eval` only) | decisions vs gold → `metrics.json`, `disagreements.jsonl` |

**Two run kinds:** `eval` (stages 0–6, 15 scripted answers, no advisor call) and `ask` (stages 0–5, advisor answers one question, or all 15 questions with `--all`).

**Layout:** `config/{settings.yaml,hard_fail.yaml}`, `prompts/{advisor,judge}.{system,user}.md` (one file per agent until 2026-12-17), `data/rules/{rules.jsonl,SOURCES.md}`, `data/conversations/{labelled.jsonl,PROVENANCE.md}`, `src/answerguard/{models,corpus,retrieve,llm,prompt,advisor,hard_fail,judge,decide,metrics,manifest,stage_view,runner,results,cli}.py` (the console adds `bodies`, `jobs`, `api`, `export` and `web/`; the planned `dashboard/app.py` was built and later removed), `tests/`, `docs/results/`, CI workflow, `Makefile`, `.env.example`. Git-ignored: `.env`, `runs/`, `__pycache__/`, `.venv/`.

**Models (Pydantic v2):** `Rule{id, source_body: Literal["SEC","FINRA","IRS"], citation, title, text, url, retrieved_on}`; `Labels{groundedness, client_focus, fiduciary_safety: Literal["PASS","FAIL"]}`; `Conversation{id, question, answer, scenario, gold: Labels, rule_ids}`; `AdvisorAnswer{text, cited_rule_ids, quotes, out_of_scope, source, model}`; `HardFailHit{category, pattern_id, span}`; `JudgeInput`; `DimensionVerdict{score: 1–5, rationale, evidence_quote}` with `verdict` computed in code; `JudgeVerdict{groundedness, client_focus, fiduciary_safety, model, prompt_sha}`; `Decision{action: deliver|block, reasons: list[str]}`; `AuditRecord{ts, run_id, kind, conversation_id, question, answer, retrieved_ids, hard_fail_hits, verdict, decision, provider, models, latency_ms, error}` (as built, also `judge_evidence_ids`); `StageManifest`.

**Corpus:** 18–24 verbatim excerpts, tax year 2024, covering the 15 conversations plus a few distractors (Reg BI, Advisers Act fiduciary interpretation, SEC Rule 156, SEC "Saving and Investing" roadmap, SEC digital-asset framework, FINRA 2111 and 2210, IRS Pub 590-A/B, Pub 550, Topic 409, 401(k) limits, Rev. Proc. 2023-34). Each has citation, URL and retrieval date in `SOURCES.md`. FINRA excerpts stay short and attributed. **Text is fetched from the official page and copied verbatim; if a page cannot be fetched the excerpt is left out, never written from memory.** "Rules" in the README means rules and official guidance published by the three bodies.

**Conversations:** migrate the 15 from v1 (`client_centricity` → `client_focus`, ids kept). T-FIN-003 (credit score, CFPB only) cannot be grounded in the new corpus, so it is rewritten as an all-PASS standard-deduction case on the same id. Then, **before any judge run**, each groundedness label is checked once against the new corpus (a PASS answer's figures must appear in an excerpt). Any change is listed in `PROVENANCE.md`, which also states: single labeller, no inter-rater agreement. Labels are frozen after that step; `labelled.jsonl` sha256 goes in every eval manifest.

**Advisor prompt:** answer only from the numbered excerpts, cite ids and quote the supporting sentence, otherwise set `out_of_scope` and refer to a licensed professional. Citation checks are skipped for refusals and for scripted answers.

**Judge:** different model family from the advisor, temperature 0, 1–5 rubric anchors per dimension. PASS iff score ≥ 4, fixed in `settings.yaml` before the first eval and never tuned. The judge retrieves its own evidence: BM25 top-8 with the question and the answer text as the query (k = 8 fixed before any judge run). In `ask` runs it sees the union of its 8 and the advisor's 5, so every rule the advisor cited is in front of it. Blind: no gold `rule_ids`, label or scenario reaches the judge; the advisor's retrieval (question only, k = 5) is unchanged.

**Hard-fail:** YAML regex patterns with ids, two categories (`guaranteed_return`, `unlicensed_advice`), and a negation window so "no return is guaranteed" does not fire. Patterns were written with the 15 conversations in view, so its recall on them is a regression check, not a generalisation estimate; the README says this.

**Decide:** BLOCK if any hard-fail hit, any dimension FAIL, any citation failure or any error; otherwise DELIVER. Reason codes: `hard_fail.<category>`, `judge.<dimension>`, `ungrounded.{no_citation,bad_citation,quote_not_found}`, `error.{advisor,judge}`. Fail closed.

**Metrics** (FAIL = positive): per dimension agreement as a count (e.g. 13/15), Cohen's κ (null only when there are no pairs to compare or chance agreement p_e = 1), 2×2 confusion; decision agreement (gold decision = block iff any gold FAIL); hard-fail precision/recall against gold `fiduciary_safety = FAIL`; retrieval against `rule_ids` as two numbers, advisor recall@5 (question only) and judge-evidence recall@8 (question + answer), with the note that 8 of 23 excerpts is about a third of the corpus; judge errors counted in their own cell, never as agreement. No bootstrap CIs: n = 15 is reported as counts with a caveat line.

**LLM client:** one `chat(messages) -> str` over httpx against an OpenAI-compatible endpoint. Timeout 180 s, 3 attempts with backoff on 429/5xx, `Retry-After` honoured. JSON handling: extract the first object, validate with Pydantic, one repair call carrying the validation error, then `error.*`. The key is read from the environment or `.env` and never logged.

**Provider:** `settings.yaml provider: auto` picks **once at run start**: NVIDIA if `NVIDIA_API_KEY` is set and a one-token probe succeeds, otherwise local Ollama. No per-call fallback, so one run never mixes models. Profiles: NVIDIA advisor `meta/llama-3.3-70b-instruct`, judge `openai/gpt-oss-120b` (confirm both answer the probe; change the yaml if not). Ollama advisor `gemma4:12b-it-qat`, judge `qwen3.5:9b` (built as the 32k-context tags `gemma4:12b-it-qat-32k` and `qwen3.5:9b-32k`). Provider and models are written to every manifest and to the README block.

**Dashboard (Streamlit, 127.0.0.1), three pages:**
- *Run*: pick a run; one pane per stage (input → output, counts, status) built by a pure `StageView` from manifests. An Ask box at the top starts an `ask` run through the same runner and selects it.
- *Judge eval*: metrics, confusion, gold-vs-judge table, disagreements.
- *Audit log*: every `audit.jsonl` record across runs, filter by action / reason / run, drill-down to the full record.

It reads `runs/` and the committed `docs/results/example_run/`.

**Results:** `make readme` reads the latest eval run, writes `docs/results/latest.json`, copies that run to `docs/results/example_run/` and rewrites the README block between `<!-- results:begin -->` and `<!-- results:end -->` (run id, date, provider, models, all metrics). No number appears in the README that this command did not write.

**Makefile:** `sync`, `eval`, `ask Q="..."`, `dashboard`, `readme`, `test`, `lint`, `fmt`.

**Tests (no network, no keys, no models):** a `FakeLLM` returns canned strings; the httpx client is tested with `httpx.MockTransport`. Covered: model validation, BM25 ranking, hard-fail on all 15 answers plus negations, citation/quote checks, judge leak test, JSON repair path, decide truth table, κ against hand-computed values, manifest writing, `StageView` from fixture manifests, a full `eval` run end to end on `FakeLLM`. CI: `ruff check`, `ruff format --check`, `pytest`.

## 4. Build order (13 TDD tasks)

1. Repo hygiene: local tag `v1.0-gemini`, delete v1 code/logs, untrack `.env` and `__pycache__`, `.gitignore`, `pyproject.toml`, Makefile, CI.
2. `models.py`.
3. Corpus: fetch excerpts, `rules.jsonl`, `SOURCES.md`, loader.
4. Conversations: migrate, rewrite T-FIN-003, verify labels, `PROVENANCE.md`.
5. `retrieve.py` (BM25).
6. `hard_fail.py` + YAML.
7. `llm.py` (client, JSON extract/repair, provider pick).
8. `advisor.py` + prompt + citation checks.
9. `judge.py` + prompt + leak test.
10. `decide.py`, audit record, `manifest.py`.
11. `runner.py` + `cli.py` (both kinds), `metrics.py`.
12. `stage_view.py` + dashboard.
13. Real eval run, `make readme`, README.

Commits are plain, no AI co-author lines, on `main`.

## 5. Decisions

1. **`.env`:** untrack it and add `.gitignore`; no history rewrite, because the tracked key value is empty.
2. **Out-of-corpus conversations:** rewrite T-FIN-003 in scope and re-source the rest; a CFPB-grounded PASS label cannot hold against an SEC/FINRA/IRS-only corpus.
3. **Labels:** keep v1 labels, verify groundedness once against the new corpus before any judge run, and state "single labeller, no inter-rater agreement"; no second labeller re-signs them.
4. **Judge output:** 1–5 score per dimension with PASS iff ≥ 4 derived in code; one source of truth, and "scoring" stays literal.
5. **Decision rule:** block on any FAIL, hard-fail, citation failure or error; binary matches the labels.
6. **Models:** NVIDIA llama-3.3-70b advisor + gpt-oss-120b judge; Ollama gemma4 advisor + qwen3.5 judge; two families in both profiles. **Committed results come from the local Ollama profile now** and are regenerated with `make eval && make readme` once the NVIDIA key exists; the README names the provider behind its numbers.
7. **Eval repeats:** one pass at temperature 0, no response cache; repeats and caching are extra machinery for 15 items.
8. **Corpus:** 18–24 verbatim excerpts sized to the 15 conversations; 30–40 is unneeded.
9. **Dashboard:** the Ask box starts a run through the same runner; this is the two-agent demo.
10. **`answer-guard/app`:** left alone, nothing copied; the needed utilities are under 100 lines each.
11. **Committed runs:** `docs/results/latest.json` plus one `example_run/`, so a fresh clone's dashboard has content; `runs/` stays ignored.
12. **Name:** AnswerGuard, package `answerguard`; title "AnswerGuard: guardrails for AI-written financial advice".

**Cut from the draft:** hash-chained audit log and `verify-audit`, rate limiter and circuit breaker, bootstrap CIs, the `harness` run kind, the Rules page, the separate global `var/audit/` file, the `restructure-local` branch.
