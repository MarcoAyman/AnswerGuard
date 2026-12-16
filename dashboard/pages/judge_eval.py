"""Judge eval page: judge vs gold per dimension, decision agreement with and without the hard-fail rule, hard-fail
vs gold, advisor and judge-evidence retrieval, the gold-vs-judge table and the disagreements of one eval run."""

import json
from pathlib import Path

import streamlit as st
from dash_common import all_runs

from answerguard.manifest import read_jsonl, stage_dir_name
from answerguard.stage_view import check_rows, dimension_rows, gold_vs_judge, primary_output, run_kind

st.title("Judge eval")
evals = [p for p in all_runs() if run_kind(p) == "eval"]
if not evals:
    st.info("No eval run yet: run `make eval`.")
    st.stop()
chosen = Path(st.selectbox("Eval run", [str(p) for p in evals], key="eval_run", format_func=lambda s: Path(s).name))
try:
    metrics_path = primary_output(chosen, 6)
except ValueError as exc:
    st.error(f"{exc}; not shown")
    st.stop()
if metrics_path is None:
    st.info("This eval run has no metrics.json (stage 6 did not finish).")
    st.stop()
m = json.loads(metrics_path.read_text(encoding="utf-8"))
st.caption(
    f"provider {m['provider']} · judge {m['judge_model']} · PASS iff score >= {m['pass_threshold']} · "
    "eval judges the scripted labelled answers; the advisor is not called"
)
st.subheader("Judge vs gold per dimension (FAIL = positive)")
st.dataframe(dimension_rows(m), hide_index=True)
st.subheader("Decision, hard-fail and retrieval")
st.dataframe(check_rows(m), hide_index=True)
st.caption(m["caveat"])
st.subheader("Gold vs judge")
st.dataframe(gold_vs_judge(chosen), hide_index=True)
st.subheader("Disagreements")
disagreements = read_jsonl(chosen / stage_dir_name(6) / "disagreements.jsonl")
if disagreements:
    st.dataframe(disagreements, hide_index=True)
else:
    st.caption("none")
