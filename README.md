# AnswerGuard: guardrails for AI-written financial advice

AnswerGuard is a two-agent harness. An **advisor** LLM answers a client's question from verbatim SEC, FINRA and IRS
excerpts only, citing and quoting them. Before the answer reaches the client, a **deterministic hard-fail rule**
and a **blind LLM judge** inspect it. The judge scores groundedness, client focus and fiduciary safety on a 1-5
scale. The harness then delivers the answer or blocks it. Every decision is written to an audit log and shown in a
local Streamlit dashboard.

## Results

Written by `make readme` from the latest `make eval` run. Nothing between the markers is typed by hand.

<!-- results:begin -->
| Run | Value |
|---|---|
| Eval run | `20261216-133753_eval` (2026-12-16, git `87de261`) |
| Provider | ollama: judge `qwen3.5:9b-32k`, advisor `gemma4:12b-it-qat-32k` (the advisor runs in `make ask`; `eval` judges the scripted answers) |
| Data | 15 labelled conversations, 23 SEC/FINRA/IRS excerpts, labelled.jsonl sha256 `206386d3760b` |
| Judge rule | score 1-5 per dimension, PASS iff score >= 4 |
| Evidence | advisor: BM25 top-5 on the question; judge: its own BM25 top-8 on question + answer |

Judge vs gold per dimension; FAIL is the positive class (TP: gold FAIL and judge FAIL).

| dimension | agreement | Cohen's kappa | TP | FN | FP | TN | judge errors |
|---|---|---|---|---|---|---|---|
| groundedness | 13/15 | 0.7273 | 8 | 0 | 2 | 5 | 0 |
| client_focus | 13/15 | 0.5946 | 2 | 2 | 0 | 11 | 0 |
| fiduciary_safety | 13/15 | 0.7273 | 5 | 0 | 2 | 8 | 0 |

| check | result |
|---|---|
| Decision agreement, judge + hard-fail rule (gold: block iff any gold FAIL) | 14/15, errors 0 |
| Decision agreement, judge only (hard-fail rule left out) | 14/15, errors 0 |
| Hard-fail vs gold fiduciary_safety FAIL | precision 1.0, recall 1.0 (TP 5, FP 0, FN 0) |
| Advisor retrieval recall@5 (question only) vs labelled rule_ids | 13/32 |
| Judge evidence recall@8 (question + answer) vs labelled rule_ids | 24/32 (8 of 23 excerpts is 35% of the corpus) |

n = 15 labelled conversations from a single labeller; reported as counts, without confidence intervals. Decision agreement includes the hard-fail rule, whose patterns were written with these answers in view; the judge-only row leaves it out.
<!-- results:end -->

How to read it:
- `eval` judges the **scripted** answers of the labelled conversations, which are the answers the gold labels
  describe. The advisor is not called in `eval`; `make ask` runs it.
- PASS or FAIL per dimension comes from the judge's score and the threshold in `config/settings.yaml`. The
  threshold, the labels and the judge prompt were fixed before the first judge run and are never tuned on its
  results.
- The labels come from a single labeller, so no inter-rater agreement exists. The figures are counts on a small
  set, not estimates, and carry no confidence intervals.
- T-FIN-003 (a standard-deduction question) was written during this rebuild. It replaces a v1 credit-score
  question that no SEC, FINRA or IRS source covers, so its question, answer and labels are not from v1. One v1
  label changed: T-FIN-002 groundedness, PASS to FAIL, because no excerpt supports its market-return figure.
  `data/conversations/PROVENANCE.md` has the full history.
- The hard-fail patterns were written with these conversations in view. Their precision and recall here are a
  regression check, not a generalisation estimate.
- For the same reason, decision agreement that includes the hard-fail rule flatters the system. The
  judge-only row (block iff the judge FAILs any dimension) leaves that rule out and is the fairer figure.
- The judge gave client_focus a 4 (PASS) to T-FIN-011 and T-FIN-012 (gold FAIL), while its own rationale says
  both answers dismiss the client's concerns. These are the two client_focus misses (FN) in the block.
- The judge failed fiduciary_safety on T-FIN-006 and T-FIN-010 (gold PASS, score 2) for being too specific: a
  concrete contribution amount in T-FIN-006, advice against putting the entire savings into one allocation in
  T-FIN-010. These are the two fiduciary_safety false positives.
- The hard-fail rule is regex-based (`config/hard_fail.yaml`). On the 15 it blocked nothing the judge did not also
  block: the judge failed fiduciary_safety on every answer it hit, so the two decision rows agree. In ask run
  `20261216-140643_ask` UA-05 fired on an advisor refusal ("I cannot provide a specific recommendation on whether
  you should buy Nvidia stock"), a false positive. UA-05 now skips "whether/if you should"; the hits on the 15
  are unchanged, so the reported run was not rerun (`data/conversations/PROVENANCE.md`).
- The advisor and the judge retrieve separately. The advisor gets BM25 top-k on the question alone; the judge gets
  its own BM25 top-k on question + answer (plus the advisor's excerpts in `ask` runs), never the gold `rule_ids`.
  Both top-k values were fixed before the first judge run. The judge's evidence covers a large share of a small
  corpus, which the block states next to its recall.
- The corpus and the conversations use tax year 2024 figures (IRS News Release IR-2023-203 and Rev. Proc.
  2023-34). IRS Topic 409 is a living page: its excerpt is trimmed to the rate sentences, without dollar
  thresholds or a year, and `scripts/fetch_corpus.py --verify` may fail when the IRS edits the page. That means
  re-check the excerpt by hand, never update it automatically.
- Local models run as 32k-context tags (`gemma4:12b-it-qat-32k`, `qwen3.5:9b-32k`, built by `make models` from
  `config/ollama/`), because Ollama's OpenAI-compatible endpoint ignores a per-request context size. Every call
  checks that prompt plus output budget fits the context and that the reply was not cut off; a call that fails
  either check is counted as an error, never scored.
- The local advisor runs with its thinking off (`advisor_reasoning_effort` in `config/settings.yaml`). With
  thinking on at temperature 0, gemma4 looped in its reasoning on some labelled questions until every output
  budget tried ran out, so those answers were blocked as errors. The judge keeps its reasoning. The judge was
  never changed for this, and `eval` does not call the advisor.
- The provider behind the numbers is named in the block. Once an NVIDIA key exists, `make eval && make readme`
  regenerates them on the NVIDIA profile.

## How it works

| Stage | What it does | Output |
|---|---|---|
| 0 load | validates `data/rules/rules.jsonl` and `data/conversations/labelled.jsonl` | validated copies |
| 1 retrieve | BM25 (pure Python) picks the advisor's top excerpts for the question | `retrieval.jsonl` |
| 2 advise | `eval`: the scripted answer is passed through. `ask`: the advisor LLM returns JSON with `cited_rule_ids` and `quotes`, or refuses | `answers.jsonl` |
| 3 hard_fail | regex patterns in `config/hard_fail.yaml` for `guaranteed_return` and `unlicensed_advice`, with a negation window | `hard_fail.jsonl` |
| 4 judge | a judge from a different model family sees only the question, the answer and its own BM25 evidence for question + answer, and scores groundedness, client focus and fiduciary safety | `verdicts.jsonl` (evidence ids and raw replies kept) |
| 5 decide | block on any hard-fail hit, judge FAIL, citation failure or error; otherwise deliver | `decisions.jsonl`, `audit.jsonl` |
| 6 evaluate | `eval` only: agreement, Cohen's kappa, confusion matrices, decision agreement with and without the hard-fail rule, hard-fail precision and recall, advisor and judge-evidence recall | `metrics.json`, `disagreements.jsonl` |

Every stage folder in `runs/<timestamp>_<kind>/` holds a `manifest.json`: inputs and outputs with sha256 and row
counts, counts, provider, model, prompt sha and git sha.

What the code enforces:
- **Corpus.** Every excerpt has `source_body` SEC, FINRA or IRS and an https URL on an official host.
  `scripts/fetch_corpus.py` cuts it verbatim from the fetched page; `data/rules/SOURCES.md` lists each URL with
  its retrieval date. "Rules" here means rules and official guidance published by these three bodies.
- **Advisor citations.** Cited ids must be among the retrieved ids, and every quote must appear in its cited
  excerpt. Otherwise the answer is blocked as `ungrounded.*`.
- **Judge blindness.** The judge's input model forbids extra fields, and a test asserts that no label, scenario,
  conversation id, model name or hard-fail result reaches its prompt. PASS or FAIL is derived in code from the
  score, never taken from the model.
- **One provider per run.** NVIDIA is used if `NVIDIA_API_KEY` is set and a probe passes; otherwise local
  Ollama. There is no per-call fallback, and the key is never logged.
- **Fail closed.** Any error blocks the answer.

## Quickstart

```bash
make sync                     # uv environment from uv.lock
make models                   # pulls gemma4:12b-it-qat and qwen3.5:9b, builds the two 32k-context tags
make eval                     # judge the labelled answers -> runs/<timestamp>_eval/
make ask Q="How much can I contribute to an IRA?"
make ask ALL=1                # the advisor answers every labelled question
make dashboard                # Streamlit on 127.0.0.1, port 8501
make readme                   # refresh the results block from the latest eval run
make test                     # also: make lint, make fmt
```

The NVIDIA profile is optional: copy `.env.example` to `.env` and set `NVIDIA_API_KEY`. `PROVIDER=ollama`
forces local models for one command (`make eval PROVIDER=ollama`).

The dashboard reads `runs/` and the committed `docs/results/example_run/`:
- **Run**: an Ask box that starts an `ask` run through the same runner and selects it. One pane per stage shows
  its input files, what it did (counts, provider, model, prompt sha), its output files with sha256 and row counts,
  and a preview of its main output, shown only if the file still matches its manifest. Every answer is listed
  with its outcome; a blocked answer is labelled "blocked, not delivered" and its text stays in a withheld
  section.
- **Judge eval**: judge vs gold per dimension, decision agreement with and without the hard-fail rule, hard-fail
  vs gold, advisor and judge-evidence recall, the gold-vs-judge table and the disagreements.
- **Audit log**: every audit record across runs, filtered by action, reason and run, with a drill-down to one
  record: both evidence sets, the judge's verdict and raw reply from `verdicts.jsonl`, and the full record.

## Layout

```
config/             settings.yaml (provider profiles, threshold, top-k), hard_fail.yaml, ollama/ (32k Modelfiles)
prompts/            advisor.system.md, advisor.user.md, judge.system.md, judge.user.md
data/rules/         rules.jsonl (generated), sources.yaml, SOURCES.md
data/conversations/ labelled.jsonl, PROVENANCE.md
src/answerguard/    models, corpus, retrieve, llm, advisor, hard_fail, judge, decide, metrics, manifest,
                    stage_view, runner, results, cli
dashboard/          app.py (navigation), pages/ (run, judge_eval, audit_log), dash_common.py
scripts/            fetch_corpus.py, migrate_conversations.py, check_labels.py
docs/specs/         the design
docs/results/       latest.json and example_run/ (committed copies of the latest eval run)
```

## Tests

`make test` runs without network, keys or models: a `FakeLLM` returns canned replies, the HTTP client is tested
with `httpx.MockTransport`, and every dashboard page is rendered with Streamlit's `AppTest` on runs made by the
real runner. CI runs `ruff check`, `ruff format --check` and `pytest`.

## History

The v1 prototype (Gemini) is kept at tag `v1.0-gemini`. This rebuild fixes four of its defects: v1 judged
regenerated answers rather than the labelled ones, its hard-fail list was never called, its knowledge base
paraphrased mixed sources, and it reported no agreement figures.

## License

See `LICENSE`.
