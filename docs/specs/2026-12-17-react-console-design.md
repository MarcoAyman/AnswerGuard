# AnswerGuard console: design spec (React + Vite, replaces Streamlit)

Date: 2026-12-17. Status (2026-12-18): built as described below. Pipeline logic, metrics and data are out of scope:
this spec changes only how the results are served and presented.

## 1. Goal and success criteria

The console is the project's front door; a reviewer must understand it in about 60 seconds and in plain words:
- the problem;
- how the two agents and the gate work;
- which models run where;
- what data it stands on;
- why a given answer was delivered or blocked.

Done means all five of these hold:
1. `make dashboard` serves the whole console on http://127.0.0.1:8502 with one command.
2. A static snapshot of the same console works with no backend (no GPU, Ollama down, another laptop).
3. Every run shows the provider and models that actually produced it, read from its manifests.
4. Every number is shown with its n.
5. Pass and block are never signalled by colour alone: there is always an icon and a word.

## 2. Decisions

| # | Topic | Decision | Reason |
|---|---|---|---|
| 1 | Architecture | FastAPI serves `/api` plus the built SPA on 127.0.0.1:8502. A static JSON export lets the same SPA run with no backend. | One command, one data path, and a backend-free fallback. |
| 2 | Progress | The UI polls `GET /api/runs/{id}` every 1 s and stops on done or failed. | Stages take tens of seconds, so SSE would only add failure modes. |
| 3 | Streamlit | Deleted: `dashboard/`, the dependency and `tests/test_dashboard.py`. | One console only: the old dashboard is not kept beside the new one. |
| 4 | Static mode | Included now. | The console still opens with no backend or model, and the build can later be hosted as a static page. |
| 5 | Provider choice | A "Run on" control with Auto / NVIDIA cloud / Local Ollama. With no key, NVIDIA is disabled with the line: "No NVIDIA key on this machine. Every run so far used local Ollama." | Showing both providers is honest, and the choice is a strong demo. |
| 6 | 3D | One React Three Fiber scene, lazy-loaded, with an SVG fallback for reduced motion or no WebGL. It replays any stored run, not only live ones. | Replay is the default demo: a live local question takes about 1–2 min. |
| 7 | Views | Overview (opens first) · Live run · Evidence · Judge scorecard · Audit log. Models is a header strip on every view plus a panel on Overview, not a tab. | This order tells the story. |
| 8 | Tests | CI runs pytest, tsc, vitest and the vite build. A Playwright smoke + screenshot script runs locally (`make web-check`) against static mode. One honesty test: a run whose manifest says ollama never renders an NVIDIA badge. | Coverage that fits the risk. |

## 3. Communication (top requirement)

### First screen, top to bottom

1. **Hero:** "AI can write financial advice. AnswerGuard decides whether a client ever sees it." Two buttons:
   **Replay a blocked answer** (primary) and **Ask your own**.
2. **The path:** the 3D scene with labelled stations, one sentence each (see the stage sentences below).
3. **Models:** "Built for two models hosted on NVIDIA's API": advisor `meta/llama-3.3-70b-instruct`, judge
   `openai/gpt-oss-120b`. Beside it, a live status: "Running now: local Ollama" or "Running now: NVIDIA cloud",
   with the reason (for example "no key set").
4. **Evidence:** "23 verbatim SEC, FINRA and IRS excerpts. 15 labelled conversations." This links to the Evidence view.
5. **Proof:** the latest eval figures, each with its n and caveat. Example: "14 of 15 decisions match the labels.
   One labeller, 15 conversations." The figures are read from the latest eval run and never hard-coded.

### Tone

- Plain, short and declarative, verbs first.
- No acronym without a gloss: BM25 becomes "keyword search", and Cohen's kappa gets a one-line tooltip.
- Raw codes (ids, rule codes, hashes) appear in mono beside the plain sentence, never instead of it.

### Stage sentences

These sentences are shown on the station and in the run timeline.

| Stage | Sentence |
|---|---|
| Retrieve | "Finds the 5 official excerpts that best match the question." |
| Advisor | "Writes the answer from those excerpts only, and must quote them." |
| Hard-fail rule | "A fixed list of banned phrases, no AI involved. One hit blocks the answer." |
| Judge | "A second model scores groundedness, client focus and fiduciary safety from 1 to 5." |
| Gate | "Delivers the answer only if nothing was flagged and all three scores are 4 or higher." |
| Audit | "Every decision is written down with its reasons." |

The judge's "blind" wording (what the judge never sees) must be checked against
`docs/specs/2026-12-16-answerguard-design.md` and the judge prompt before it is written in the UI.

### Reason codes

Reason codes (for example `hard_fail.unlicensed_advice`, `judge.client_focus`) map to plain sentences in one tested
TypeScript table. An unknown code shows the raw code, never an invented sentence. Example of the target tone:
"Blocked. The answer says 'you should buy'. That is personal investment advice, which only a licensed adviser may
give." Example sentences must be checked against real run data before use.

### Result card order (every item)

1. The verdict stamp: icon + DELIVERED or BLOCKED.
2. The one-sentence reason.
3. The three scores, each with the judge's rationale.
4. The quoted excerpts, with citation and official link.
5. The raw rows, behind a "Show the record" toggle.

A blocked answer's text sits in a clearly withheld section.

## 4. Design concept: "Assay"

**Idea.** An assay office tests metal before stamping a hallmark. Here each answer is a slip that is tested and
then stamped DELIVERED or BLOCKED. The look is warm paper, ink and brass, not a dark neon dashboard.

### Tokens

| Token | Hex |
|---|---|
| bg | `#F3EFE6` |
| surface | `#FBF9F4` |
| text | `#16201C` |
| muted | `#5F665F` |
| pass | `#1F6B4A` |
| block | `#B3261E` |
| accent (brass) | `#8F6418` |
| scene inset | `#0F1613` |

### Providers

- **NVIDIA cloud:** cobalt `#2F4BD8`, a cloud glyph and the words "NVIDIA cloud". No NVIDIA green and no logo.
- **Local Ollama:** slate `#4A5560` with a chip glyph.

### Type

All three are Google Fonts families, self-hosted through Fontsource packages (no request to Google at run time).

| Role | Font |
|---|---|
| Display, verdicts, hero | Newsreader |
| UI and body | Schibsted Grotesk |
| Ids, hashes, model names | IBM Plex Mono |

### 3D scene

- The scene sits in a dark inset window on the paper page.
- A paper slip carrying the real first line of the answer rides a brass rail through four stations:
  1. the advisor press;
  2. the hard-fail comb, where a pin drops red on a hit;
  3. the judge's three dials, which fill to the real scores;
  4. the gate shutter, which opens or drops.
- Materials are matte, with one soft key light and a fixed three-quarter camera. No bloom, no particles.

### Motion

The motion is mechanical and weighted:
- UI transitions take 180–240 ms with ease-out.
- Station handoffs take 500–700 ms with a settle.
- The verdict stamp lands once (scale 1.06 → 1, no bounce).
- Nothing loops while idle.

### Never

- Show an NVIDIA label or colour on a run whose manifest says ollama.
- Use glass, neon, purple gradients, particles or a spinning globe.
- Show a number without its n, or signal pass/block by colour alone.

Accessibility: WCAG AA contrast, visible keyboard focus, no horizontal scroll at 390 px, and
prefers-reduced-motion respected.

## 5. Architecture

### Backend: `src/answerguard/api.py`

- FastAPI, bound to 127.0.0.1 only. Its bodies are built in `bodies.py` from the run folders (reusing `run_kind` from `stage_view.py`).
- **Runner change:** `run()` accepts an explicit run directory, so the run id is known before the run starts.
  POST returns it right away.
- **Job state:**
  - One live run at a time, held in memory: run_id, provider, thread, start time, error.
  - The pipeline runs in a background thread through the same runner as the CLI.
  - Polling serves its stages as their manifests appear.
- **Stage status:**
  - done = its manifest exists;
  - running = the first stage without a manifest while the server holds that run as live;
  - pending = later stages;
  - a run with missing stages that the server does not hold as live is **failed (incomplete)**, never running.
- **Static mount:** `web/dist` is mounted with SPA fallback to `index.html`.

### Export: `make export`

It writes `web/public/data/` (committed) with exactly the API bodies. Files:
- `models.json`
- `dataset.json`
- `runs.json`
- `runs/{id}.json`
- `audit.json`
- `meta.json` = `{exported_at, git_sha}`

The export holds the committed example eval run plus the 3 newest done ask runs in `runs/`. "Replay a blocked
answer" picks a blocked item from the example eval run, so it works even when no ask run exists.

### Frontend: `web/`

Vite + React + TypeScript.

| Path | Holds |
|---|---|
| `src/api/` | Client that picks live or static mode from `GET /api/health`; typed bodies |
| `src/model/` | Pure mappers: run summary, stage timeline, result cards, reason-code table, provider badge. Unit-tested. |
| `src/copy/` | All user-facing sentences in one place |
| `src/scene/` | R3F scene (lazy chunk) + SVG fallback |
| `src/views/` | Overview, LiveRun, Evidence, Scorecard, AuditLog |
| `src/components/` | Shared UI |

The model and copy layers hold no React, so they stay testable. Views only compose them.

## 6. API contract

| Live | Static file (`web/public/data/`) | Body |
|---|---|---|
| `GET /api/health` | absent → static mode | `{"ok": true, "version": str}` |
| `GET /api/models` | `models.json` | `{"next_run_provider": "nvidia"\|"ollama", "reason": str, "nvidia_key_present": bool, "ollama_reachable": bool\|null, "profiles": {"nvidia": {"base_url","advisor_model","judge_model"}, "ollama": {...}}, "settings": {"pass_threshold","top_k","judge_top_k","temperature"}}`. Never key material. Never a network probe on GET; the last probe result is cached. |
| `GET /api/dataset` | `dataset.json` | `{"excerpts": [rules.jsonl rows], "conversations": [labelled.jsonl rows], "sources_md": str, "provenance_md": str}` |
| `GET /api/runs` | `runs.json` | Newest first: `{"id","kind":"eval"\|"ask","started_at","status":"running"\|"done"\|"failed","provider","advisor_model": str\|null,"judge_model","n_items","n_delivered","n_blocked","question": str\|null,"git_sha","duration_s","error": str\|null,"is_example": bool}`. `advisor_model` is null for eval runs (the advisor is not called; the UI says "advisor not called in eval"). |
| `GET /api/runs/{id}` | `runs/{id}.json` | `{"summary": <row>, "stages": [{"number","name","status","manifest": <raw>\|null}], "files": {"<stage dir>/<file>.jsonl": [raw rows]}, "metrics": <stage6 metrics>\|null, "integrity_failures": [..]}`. A file whose sha256 no longer matches its manifest is omitted and listed in `integrity_failures`. The list is always present. |
| `GET /api/audit` | `audit.json` | All audit records across runs: raw row + `"run_id"` |
| `POST /api/ask` `{"question": str, "provider": "auto"\|"nvidia"\|"ollama"}` | disabled in static mode | 202 `{"run_id"}` within 1 s. 409 `{"run_id": <running>}` if a run is live. 400 if the question is empty, longer than 2,000 characters, or NVIDIA is requested with no key. |

Runs hold 1 item (new ask runs) or 15 (eval and the older all-question ask runs); the UI handles both.

## 7. Error handling

| Situation | What the console does |
|---|---|
| API unreachable | Static mode: the banner "Snapshot of <date>. Asking runs locally."; Ask is disabled with that reason. |
| Run fails mid-way | Shows the completed stages, the failing stage and the error text, with no fake verdict. |
| Integrity failure | Lists the file as "changed since the run" and hides its preview. |
| Unknown reason code | Shows the raw code. |
| No WebGL or reduced motion | Shows the SVG path with the same stations and states. |
| Provider unavailable | NVIDIA is disabled with the reason; local is disabled when Ollama does not answer. |

## 8. Testing

**Python (pytest, no network)** covers every endpoint against a temporary runs dir:
- integrity omission;
- 400, 409 and 202 paths;
- failed versus running status after a restart;
- export bodies equal the API bodies;
- the ask path through `tests/fakes.py`.

All existing non-Streamlit tests stay green.

**Web (vitest)** covers the mappers and the reason-code table (unknown codes fall through), plus the honesty test:
an ollama manifest never yields an NVIDIA badge.

**CI** adds a job that runs `npm ci`, `tsc --noEmit`, `vitest run` and `vite build`.

**Local `make web-check`** drives static mode with Playwright and:
- screenshots every view at 1440×900 and 390×844;
- fails on console errors or horizontal scroll at 390.

## 9. Out of scope

- Authentication and multiple users.
- Deploying to Vercel now (static mode makes it possible later).
- Changing the pipeline, the prompts, the metrics or the data.
- A second 3D scene.

## 10. Knock-on changes

- README: the dashboard section is rewritten, with no invented numbers.
- An NVIDIA run can be made once `NVIDIA_API_KEY` is set in `.env`. Until then, every run is local Ollama and is
  labelled so.
