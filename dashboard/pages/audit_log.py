"""Audit log page: every audit record across runs (the example run's copy counted once), filtered by action,
reason and run, with a drill-down to one record: outcome, answer, both evidence sets, the judge's verdict and raw
reply from stage4-judge/verdicts.jsonl, and the full record."""

import streamlit as st
from dash_common import all_runs, ids, plain

from answerguard.models import DIMENSIONS
from answerguard.stage_view import audit_table, load_audit, outcome_label, verdict_row

st.title("Audit log")
runs = all_runs()
records = load_audit(runs)
if not records:
    st.info("No audit records yet.")
    st.stop()
rows = audit_table(records)
left, middle, right = st.columns(3)
actions = left.multiselect("Action", ["deliver", "block"], default=["deliver", "block"], key="action")
reasons = sorted({x for r in records for x in r["decision"]["reasons"]})
reason = middle.selectbox("Reason", ["any", *reasons], key="reason")
run_ids = sorted({r["run_id"] for r in records}, reverse=True)
chosen_runs = right.multiselect("Run", run_ids, default=run_ids, key="runs")
keep = [
    i
    for i, r in enumerate(records)
    if r["decision"]["action"] in actions
    and r["run_id"] in chosen_runs
    and (reason == "any" or reason in r["decision"]["reasons"])
]
if not keep:
    st.info("No records match the filters.")
    st.stop()
st.dataframe([rows[i] for i in keep], hide_index=True)

pick = st.selectbox(
    "Record", keep, format_func=lambda i: f"{rows[i]['run']} · {rows[i]['conversation']} · {rows[i]['action']}"
)
rec = records[pick]
if rec["decision"]["action"] == "deliver":
    st.success(outcome_label(rec["decision"]))
else:
    st.error(outcome_label(rec["decision"]))
st.markdown(f"**Question** · {plain(rec['question'])}")
answer = rec["answer"]["text"] if rec["answer"] else "(no answer: the advisor call failed)"
st.markdown(f"**Answer** ({'delivered' if rec['decision']['action'] == 'deliver' else 'withheld'}) · {plain(answer)}")
st.markdown("**Advisor evidence** (stage1-retrieve, BM25 on the question)")
st.code(ids(rec["retrieved_ids"]), language=None, wrap_lines=True)
st.markdown("**Judge evidence (stage4-judge/verdicts.jsonl)** (the judge's own BM25 on question + answer)")
row = verdict_row(runs, rec)
if row is None:
    st.caption("verdicts.jsonl row not found; the audit record lists: " + ids(rec.get("judge_evidence_ids", [])))
else:
    st.code(ids(row["evidence"]), language=None, wrap_lines=True)
    if row["verdict"]:
        st.dataframe(
            [
                {"dimension": d} | {k: row["verdict"][d][k] for k in ("score", "verdict", "rationale")}
                for d in DIMENSIONS
            ],
            hide_index=True,
        )
    with st.expander("Raw judge reply"):
        st.code(row["raw"] or "none", language=None, wrap_lines=True)
if rec.get("error"):
    st.caption(f"error: {rec['error']}")
with st.expander("Full audit record"):
    st.json(rec)
