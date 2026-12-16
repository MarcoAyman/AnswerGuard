"""Run page: the Ask box, then one pane per stage of the chosen run (what it read, what it did, what it wrote,
and a preview of its main output), then every answer with its outcome. A blocked answer is never shown as
delivered: its text sits in a 'withheld' expander."""

import json
from pathlib import Path

import streamlit as st
from dash_common import all_runs, badge, ids, paths, plain, verdict_line

from answerguard.llm import LLMError, pick_provider
from answerguard.manifest import read_jsonl, stage_dir_name
from answerguard.models import load_settings
from answerguard.runner import run
from answerguard.stage_view import NOT_IN_RUN, flat, outcome_label, primary_output, run_kind, stage_views

PREVIEW_ROWS = 5

st.title("Run")
with st.form("ask"):
    question = st.text_input("Ask the advisor a client question")
    if st.form_submit_button("Ask") and question.strip():
        with st.spinner("advisor, hard-fail, judge, decide ..."):
            p = paths()
            settings = load_settings(p.settings)
            try:
                provider = pick_provider(settings, dotenv=p.root / ".env")
                st.session_state["run"] = str(run("ask", p, settings, provider, question=question.strip()))
            except LLMError as exc:
                st.error(f"ask run not started: {exc}")

runs = all_runs()
if not runs:
    st.info("No runs yet: run `make eval`, or ask a question above.")
    st.stop()
names = [str(r) for r in runs]
if st.session_state.get("run") not in names:
    st.session_state.pop("run", None)
chosen = Path(st.selectbox("Run", names, key="run", format_func=lambda s: f"{Path(s).name} ({run_kind(Path(s))})"))


def preview(run_dir: Path, number: int) -> None:
    try:
        path = primary_output(run_dir, number)
    except ValueError as exc:
        st.error(f"{exc}; not shown")
        return
    if path is None:
        return
    with st.expander(f"output preview: {path.parent.name}/{path.name}"):
        if path.suffix == ".json":
            st.json(json.loads(path.read_text(encoding="utf-8")), expanded=False)
            return
        rows = read_jsonl(path)
        st.dataframe([flat(r) for r in rows[:PREVIEW_ROWS]], hide_index=True)
        if len(rows) > PREVIEW_ROWS:
            st.caption(f"first {PREVIEW_ROWS} of {len(rows)} rows")


st.subheader("Stages")
for view in stage_views(chosen):
    with st.container(border=True):
        took = "" if view.duration_s is None else f" · {view.duration_s:.2f} s"
        st.markdown(f"**stage{view.number} {view.name}** {badge(view.state)}{took}")
        st.caption(view.does)
        if view.state == NOT_IN_RUN:
            continue
        left, middle, right = st.columns(3)
        left.markdown("**INPUT**")
        left.code("\n".join(view.inputs) or "none recorded", language=None, wrap_lines=True)
        middle.markdown("**WHAT IT DID**")
        did = [f"{k}: {v}" for k, v in view.counts.items()]
        if view.model:
            did.append(f"{view.provider} · {view.model} · prompt sha {view.prompt_sha or 'n/a'}")
        middle.code("\n".join(did) or "no counts", language=None, wrap_lines=True)
        right.markdown("**OUTPUT**")
        right.code("\n".join(view.outputs) or "none recorded", language=None, wrap_lines=True)
        preview(chosen, view.number)

audit_path = chosen / stage_dir_name(5) / "audit.jsonl"
if audit_path.exists():
    st.subheader("Answers")
    for rec in read_jsonl(audit_path):
        text = rec["answer"]["text"] if rec["answer"] else "(no answer: the advisor call failed)"
        with st.container(border=True):
            st.markdown(f"**{rec['conversation_id'] or 'ask'}** · {plain(rec['question'])}")
            if rec["decision"]["action"] == "deliver":
                st.success(outcome_label(rec["decision"]))
                st.markdown(plain(text))
            else:
                st.error(outcome_label(rec["decision"]))
                with st.expander("Withheld answer (blocked, not delivered to the client)"):
                    st.markdown(plain(text))
            hits = ids([f"{h['category']} ({h['pattern_id']})" for h in rec["hard_fail_hits"]])
            st.caption(
                f"advisor evidence: {ids(rec['retrieved_ids'])} · judge evidence: {ids(rec['judge_evidence_ids'])}"
                f" · hard-fail: {hits} · judge: {verdict_line(rec['verdict'])}"
            )
