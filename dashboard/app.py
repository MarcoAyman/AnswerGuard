"""AnswerGuard dashboard: Run, Judge eval and Audit log pages over runs/ and docs/results/example_run/.
Run with: make dashboard (Streamlit on 127.0.0.1). The Ask box on the Run page starts an `ask` run through the
same runner as `make ask`."""

import streamlit as st

st.set_page_config(page_title="AnswerGuard", layout="wide")
st.navigation(
    [
        st.Page("pages/run.py", title="Run", default=True),
        st.Page("pages/judge_eval.py", title="Judge eval"),
        st.Page("pages/audit_log.py", title="Audit log"),
    ]
).run()
