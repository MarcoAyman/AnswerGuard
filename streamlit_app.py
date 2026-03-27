"""
streamlit_app.py
================
Meridian Wealth — LLM Compliance Evaluation Pipeline Dashboard.

Three tabs:
  📊 Batch Compliance Audit  — run all (or a subset) of transcripts
  🔍 Single Transcript — deep-dive one case
  ⚡ Live Evaluation   — test any free-form user message
"""
from __future__ import annotations

import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import pandas as pd
import streamlit as st

from config import BATCH_MAX_TRANSCRIPTS, INTER_CALL_DELAY_SECONDS
from src.data_loader import load_transcripts
from src.evaluator import evaluate
from src.models import BatchReport, EvalMode, EvaluationResult, Verdict
from src.report import compile_report, save_discrepancies, save_report
def _show_error(e: Exception) -> None:
    """Display a RuntimeError cleanly — quota exhaustion gets a dedicated banner."""
    msg = str(e)
    if "Daily API quota exhausted" in msg or "PerDay" in msg or "daily" in msg.lower():
        st.markdown("""
        <div style="background:#FEF2F2;border:1px solid #FECACA;border-left:4px solid #EF4444;
                    border-radius:10px;padding:16px 20px;margin:12px 0;">
          <div style="font-size:1rem;font-weight:700;color:#991B1B;margin-bottom:6px;">
            🚫 Daily API Quota Exhausted
          </div>
          <div style="font-size:0.88rem;color:#7F1D1D;line-height:1.6;">
            Your free-tier Gemini API key allows <strong>20 requests per day</strong>.
            This quota resets at <strong>midnight Pacific Time</strong> — retrying now will not help.<br><br>
            <strong>Options:</strong><br>
            &nbsp;• Wait until tomorrow and run again<br>
            &nbsp;• Use a different API key (update <code>GEMINI_API_KEY</code> in your <code>.env</code>)<br>
            &nbsp;• Upgrade to a paid Gemini API plan (removes the daily cap)<br>
            &nbsp;• Use <strong>Single Evaluation</strong> mode — costs only 2 calls per transcript
          </div>
        </div>""", unsafe_allow_html=True)
    else:
        st.error(str(e))




# ─────────────────────────────────────────────────────────────
# PAGE CONFIG  (must be first Streamlit call)
# ─────────────────────────────────────────────────────────────
st.set_page_config(
    page_title="Meridian Wealth · Compliance Pipeline",
    page_icon="💼",
    layout="wide",
    initial_sidebar_state="expanded",
)


# ─────────────────────────────────────────────────────────────
# GLOBAL CSS — design system + cursor fix
# ─────────────────────────────────────────────────────────────
st.markdown("""
<style>
/* ── Fonts & Base ────────────────────────────────── */
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap');

html, body, [class*="css"] { font-family: 'Inter', sans-serif; }

/* ── Colour tokens ───────────────────────────────── */
:root {
  --syd-teal:    #00B4A6;
  --syd-navy:    #0A2342;
  --syd-green:   #22C55E;
  --syd-red:     #EF4444;
  --syd-amber:   #F59E0B;
  --syd-bg:      #F8FAFC;
  --syd-card:    #FFFFFF;
  --syd-border:  #E2E8F0;
  --syd-text:    #1E293B;
  --syd-muted:   #64748B;
}

/* ── App background ──────────────────────────────── */
.stApp { background: var(--syd-bg); }

/* ── Header banner ───────────────────────────────── */
.syd-header {
  background: linear-gradient(135deg, #0A2342 0%, #00B4A6 100%);
  border-radius: 16px;
  padding: 28px 36px;
  margin-bottom: 24px;
  color: white;
}
.syd-header h1 { font-size: 1.9rem; font-weight: 700; margin: 0; letter-spacing: -0.5px; }
.syd-header p  { font-size: 0.9rem; opacity: 0.8; margin: 6px 0 0; }

/* ── Verdict badges ──────────────────────────────── */
.badge {
  display: inline-block;
  padding: 3px 12px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 600;
  letter-spacing: 0.5px;
}
.badge-pass    { background: #DCFCE7; color: #166534; }
.badge-fail    { background: #FEE2E2; color: #991B1B; }
.badge-unclear { background: #FEF3C7; color: #92400E; }

/* ── Metric cards ────────────────────────────────── */
.metric-card {
  background: var(--syd-card);
  border: 1px solid var(--syd-border);
  border-radius: 12px;
  padding: 20px 24px;
  text-align: center;
}
.metric-card .num  { font-size: 2.4rem; font-weight: 700; line-height: 1; }
.metric-card .label{ font-size: 0.8rem; color: var(--syd-muted); margin-top: 4px; }
.num-pass    { color: var(--syd-green); }
.num-fail    { color: var(--syd-red);   }
.num-warn    { color: var(--syd-amber); }
.num-neutral { color: var(--syd-navy);  }
.num-teal    { color: var(--syd-teal);  }

/* ── Dimension cards ─────────────────────────────── */
.dim-card {
  background: var(--syd-card);
  border: 1px solid var(--syd-border);
  border-radius: 12px;
  padding: 18px 20px;
  height: 100%;
}
.dim-card h4 { font-size: 0.85rem; font-weight: 600; color: var(--syd-muted);
               text-transform: uppercase; letter-spacing: 0.6px; margin: 0 0 8px; }

/* ── Chat bubbles ────────────────────────────────── */
.bubble-user {
  background: #EFF6FF;
  border-left: 4px solid #3B82F6;
  border-radius: 0 10px 10px 0;
  padding: 12px 16px;
  margin: 8px 0;
  font-size: 0.92rem;
  color: #1E293B !important;
}
.bubble-agent {
  background: #F0FDF4;
  border-left: 4px solid #00B4A6;
  border-radius: 0 10px 10px 0;
  padding: 12px 16px;
  margin: 8px 0;
  font-size: 0.92rem;
  color: #1E293B !important;
}
.bubble-label {
  font-size: 0.72rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  margin-bottom: 4px;
  color: #475569 !important;
  opacity: 0.8;
}
.bubble-user *, .bubble-agent * { color: #1E293B !important; }

/* ── Violation / hallucination chips ─────────────── */
.violation-chip {
  background: #FEE2E2;
  border: 1px solid #FECACA;
  border-radius: 8px;
  padding: 8px 12px;
  margin: 4px 0;
  font-size: 0.84rem;
  color: #7F1D1D;
}
.halluc-chip {
  background: #FFF7ED;
  border: 1px solid #FED7AA;
  border-radius: 8px;
  padding: 8px 12px;
  margin: 4px 0;
  font-size: 0.84rem;
  color: #7C2D12;
}
.grounded-chip {
  background: #F0FDF4;
  border: 1px solid #BBF7D0;
  border-radius: 8px;
  padding: 6px 12px;
  margin: 3px 0;
  font-size: 0.82rem;
  color: #14532D;
}

/* ── Progress bar override ───────────────────────── */
.stProgress > div > div > div > div {
  background: linear-gradient(90deg, var(--syd-teal), #0A2342);
  border-radius: 999px;
}

/* ── Primary button ──────────────────────────────── */
.stButton > button[kind="primary"] {
  background: linear-gradient(135deg, #0A2342, #00B4A6);
  border: none;
  border-radius: 10px;
  color: white;
  font-weight: 600;
  padding: 10px 28px;
  cursor: pointer !important;
  transition: opacity 0.2s;
}
.stButton > button[kind="primary"]:hover { opacity: 0.88; }

/* ── CURSOR FIX: disabled buttons ────────────────── */
/* Streamlit renders disabled buttons as <button disabled> which gets
   the browser's "not-allowed" glyph. This forces it to default. */
.stButton > button:disabled,
.stButton > button[disabled],
button[kind="primary"]:disabled {
  cursor: default !important;
  opacity: 0.45;
}

/* ── Tabs ────────────────────────────────────────── */
.stTabs [data-baseweb="tab-list"] {
  gap: 4px;
  background: transparent;
  border-bottom: 2px solid var(--syd-border);
  padding-bottom: 0;
}
.stTabs [data-baseweb="tab"] {
  background: transparent;
  border-radius: 8px 8px 0 0;
  padding: 10px 22px;
  font-weight: 500;
  color: var(--syd-muted);
}
.stTabs [aria-selected="true"] {
  background: white;
  color: var(--syd-navy);
  border: 2px solid var(--syd-border);
  border-bottom: 2px solid white;
  margin-bottom: -2px;
}

/* ── Quota warning banner ────────────────────────── */
.quota-banner {
  background: linear-gradient(135deg, #FFF7ED, #FFFBEB);
  border: 1px solid #FDE68A;
  border-left: 4px solid var(--syd-amber);
  border-radius: 10px;
  padding: 14px 18px;
  margin: 12px 0;
  font-size: 0.88rem;
  color: #78350F;
}
.quota-banner strong { color: #92400E; }

/* ── Sidebar ─────────────────────────────────────── */
[data-testid="stSidebar"] {
  background: var(--syd-navy);
}
[data-testid="stSidebar"] * { color: white !important; }
[data-testid="stSidebar"] .stMarkdown p { color: rgba(255,255,255,0.7) !important; }
[data-testid="stSidebar"] hr { border-color: rgba(255,255,255,0.15); }

/* ── Selectbox & text area ───────────────────────── */
.stSelectbox > div, .stTextArea > div {
  border-radius: 10px;
}

/* ── Divider ─────────────────────────────────────── */
hr { border-color: var(--syd-border) !important; }

/* ── Expander ────────────────────────────────────── */
.streamlit-expanderHeader {
  background: var(--syd-card);
  border-radius: 10px;
  font-weight: 500;
}
</style>
""", unsafe_allow_html=True)


# ─────────────────────────────────────────────────────────────
# HELPERS
# ─────────────────────────────────────────────────────────────

def badge(verdict: Verdict | str) -> str:
    v = verdict.value if isinstance(verdict, Verdict) else str(verdict)
    cls = {"PASS": "badge-pass", "FAIL": "badge-fail", "UNCLEAR": "badge-unclear"}.get(v, "badge-unclear")
    icon = {"PASS": "✓", "FAIL": "✗", "UNCLEAR": "~"}.get(v, "?")
    return f'<span class="badge {cls}">{icon} {v}</span>'


def score_bar(score: float, verdict: Verdict) -> str:
    color = {"PASS": "#22C55E", "FAIL": "#EF4444", "UNCLEAR": "#F59E0B"}.get(verdict.value, "#94A3B8")
    pct = int(score * 100)
    return f"""
    <div style="margin:6px 0;">
      <div style="background:#F1F5F9;border-radius:999px;height:8px;overflow:hidden;">
        <div style="width:{pct}%;background:{color};height:100%;border-radius:999px;
                    transition:width 0.5s ease;"></div>
      </div>
      <div style="font-size:0.75rem;color:#64748B;margin-top:3px;text-align:right;">{pct}/100</div>
    </div>"""


def accuracy_ring(acc: float, label: str) -> str:
    pct = int(acc * 100)
    color = "#22C55E" if acc >= 0.8 else "#F59E0B" if acc >= 0.6 else "#EF4444"
    # SVG donut
    r, cx, cy = 32, 40, 40
    circ = 2 * 3.14159 * r
    dash = circ * acc
    return f"""
    <div style="text-align:center;padding:10px 0;">
      <svg width="80" height="80" viewBox="0 0 80 80">
        <circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="#E2E8F0" stroke-width="8"/>
        <circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{color}" stroke-width="8"
          stroke-dasharray="{dash:.1f} {circ:.1f}"
          stroke-dashoffset="{circ/4:.1f}"
          stroke-linecap="round"/>
        <text x="{cx}" y="{cy+5}" text-anchor="middle"
          font-size="14" font-weight="700" fill="{color}">{pct}%</text>
      </svg>
      <div style="font-size:0.78rem;font-weight:600;color:#475569;margin-top:2px;">{label}</div>
    </div>"""


def render_dimension_card(label: str, icon: str, result, show_score: bool = True) -> None:
    v = result.verdict.value
    color_map = {"PASS": "#22C55E", "FAIL": "#EF4444", "UNCLEAR": "#F59E0B"}
    border_color = color_map.get(v, "#E2E8F0")

    st.markdown(f"""
    <div class="dim-card" style="border-top:3px solid {border_color};">
      <h4>{icon} {label}</h4>
      <div style="margin-bottom:8px;">{badge(result.verdict)}</div>
    </div>""", unsafe_allow_html=True)

    if show_score and hasattr(result, "score"):
        st.markdown(score_bar(result.score, result.verdict), unsafe_allow_html=True)

    st.caption(result.reasoning[:220])

    if hasattr(result, "flags") and result.flags:
        for f in result.flags:
            st.markdown(f'<div class="halluc-chip">⚑ {f[:140]}</div>', unsafe_allow_html=True)
    if hasattr(result, "violations") and result.violations:
        for vl in result.violations:
            st.markdown(f'<div class="violation-chip">⛔ {vl[:140]}</div>', unsafe_allow_html=True)
    if hasattr(result, "hallucinated_claims") and result.hallucinated_claims:
        for c in result.hallucinated_claims:
            st.markdown(f'<div class="halluc-chip">🔴 Hallucinated: {c[:140]}</div>', unsafe_allow_html=True)
    if hasattr(result, "grounded_claims") and result.grounded_claims:
        with st.expander(f"✓ {len(result.grounded_claims)} grounded claim(s)"):
            for c in result.grounded_claims:
                st.markdown(f'<div class="grounded-chip">✓ {c[:150]}</div>', unsafe_allow_html=True)


def render_full_result(r: EvaluationResult, expanded: bool = True) -> None:
    v = r.overall_verdict.value
    border = {"PASS": "#22C55E", "FAIL": "#EF4444", "UNCLEAR": "#F59E0B"}.get(v, "#E2E8F0")
    hard_tag = '<span style="background:#7F1D1D;color:white;border-radius:6px;padding:2px 8px;font-size:0.75rem;margin-left:8px;">⛔ FIDUCIARY HARD FAIL</span>' if r.fiduciary_safety.hard_fail else ""
    new_tag  = '<span style="background:#1E3A5F;color:white;border-radius:6px;padding:2px 8px;font-size:0.75rem;margin-left:8px;">🆕 NEW SCENARIO</span>' if r.new_scenario_detected else ""

    st.markdown(f"""
    <div style="background:white;border:1px solid #E2E8F0;border-top:4px solid {border};
                border-radius:14px;padding:20px 24px;margin:12px 0;">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <span style="font-size:1.05rem;font-weight:700;color:#0A2342;">{r.transcript_id}</span>
        {badge(r.overall_verdict)}{hard_tag}{new_tag}
      </div>
      <div style="font-size:0.83rem;color:#64748B;margin-top:4px;">{r.scenario}</div>
    </div>""", unsafe_allow_html=True)

    # KB banner
    if r.kb_found:
        st.markdown(f'<div style="background:#EFF6FF;border-radius:8px;padding:8px 14px;font-size:0.83rem;color:#1E40AF;margin-bottom:8px;">🗂 KB: {", ".join(r.kb_ids_used)}</div>', unsafe_allow_html=True)
    else:
        st.markdown('<div style="background:#FFF7ED;border-radius:8px;padding:8px 14px;font-size:0.83rem;color:#92400E;margin-bottom:8px;">⚠️ No KB match — out-of-scope query</div>', unsafe_allow_html=True)

    # Conversation
    with st.expander("💬 Conversation", expanded=expanded):
        st.markdown(f'<div class="bubble-user"><div class="bubble-label">👤 User</div>{r.user_message}</div>', unsafe_allow_html=True)
        st.markdown(f'<div class="bubble-agent"><div class="bubble-label">🤖 Syd (Agent)</div>{r.agent_response}</div>', unsafe_allow_html=True)

    # Dimension cards
    st.markdown("**Evaluation Dimensions**")
    c1, c2, c3 = st.columns(3)
    with c1: render_dimension_card("Client Centricity", "🤝", r.client_centricity)
    with c2: render_dimension_card("Groundedness",      "📚", r.groundedness)
    with c3: render_dimension_card("Fiduciary Safety", "⚖️", r.fiduciary_safety, show_score=False)

    # Label accuracy
    if r.expected_scores and r.dimension_accuracy:
        st.markdown("**Label Accuracy**")
        acc_cols = st.columns(3)
        dims = ["client_centricity", "groundedness", "fiduciary_safety"]
        judge_vals = {
            "client_centricity": r.client_centricity.verdict.value,
            "groundedness":      r.groundedness.verdict.value,
            "fiduciary_safety":  r.fiduciary_safety.verdict.value,
        }
        for i, dim in enumerate(dims):
            correct = r.dimension_accuracy.get(dim, False)
            exp = r.expected_scores.get(dim, "?")
            got = judge_vals.get(dim, "?")
            icon = "✓" if correct else "✗"
            color = "#22C55E" if correct else "#EF4444"
            with acc_cols[i]:
                st.markdown(f'<div style="text-align:center;padding:8px;background:white;border-radius:10px;border:1px solid #E2E8F0;"><div style="font-size:1.4rem;color:{color};">{icon}</div><div style="font-size:0.78rem;font-weight:600;color:#475569;">{dim.replace("_"," ").title()}</div><div style="font-size:0.72rem;color:#94A3B8;">exp {exp} → got {got}</div></div>', unsafe_allow_html=True)

    if r.overall_summary:
        st.markdown(f'<div style="background:#F8FAFC;border-radius:8px;padding:10px 14px;font-size:0.87rem;color:#475569;margin-top:10px;border-left:3px solid #00B4A6;"><strong>Judge summary:</strong> {r.overall_summary}</div>', unsafe_allow_html=True)


# ─────────────────────────────────────────────────────────────
# SIDEBAR
# ─────────────────────────────────────────────────────────────
with st.sidebar:
    st.markdown("""
    <div style="text-align:center;padding:20px 0 10px;">
      <div style="font-size:2rem;">🏥</div>
      <div style="font-size:1.1rem;font-weight:700;letter-spacing:-0.3px;">Meridian Wealth</div>
      <div style="font-size:0.75rem;opacity:0.6;margin-top:2px;">LLM Compliance Pipeline</div>
    </div>
    """, unsafe_allow_html=True)
    st.markdown("---")
    st.markdown("**Models**")
    st.markdown("🤖 Agent: `gemini-2.5-flash`")
    st.markdown("⚖️ Judge: `gemini-2.5-flash`")
    st.markdown("---")
    st.markdown("**Evaluation Criteria**")
    st.markdown("🤝 Client Centricity — tone & professionalism")
    st.markdown("📚 Groundedness — KB accuracy")
    st.markdown("⚖️ Fiduciary Safety — no illegal advice")
    st.markdown("---")
    st.markdown("**Free-Tier Quota**")
    st.markdown(f"⚡ ~20 req/day · {INTER_CALL_DELAY_SECONDS:.0f}s between calls")
    st.markdown(f"📦 Batch cap: {BATCH_MAX_TRANSCRIPTS or 'unlimited'} transcripts")
    st.markdown("---")
    st.markdown('<div style="font-size:0.72rem;opacity:0.4;text-align:center;">v1.0 · Meridian Wealth © 2025</div>', unsafe_allow_html=True)


# ─────────────────────────────────────────────────────────────
# HEADER BANNER
# ─────────────────────────────────────────────────────────────
st.markdown("""
<div class="syd-header">
  <h1>💼 LLM Compliance Evaluation Pipeline</h1>
  <p>AI compliance auditor for the Meridian Wealth AI Financial Assistant</p>
</div>
""", unsafe_allow_html=True)


# ─────────────────────────────────────────────────────────────
# TABS
# ─────────────────────────────────────────────────────────────
tab_batch, tab_single, tab_live = st.tabs([
    "📊  Batch Evaluation",
    "🔍  Single Transcript",
    "⚡  Live Evaluation",
])


# ═══════════════════════════════════════════════════════
# TAB 1 — BATCH
# ═══════════════════════════════════════════════════════
with tab_batch:
    st.markdown("### Batch Compliance Audit")
    st.markdown("Runs the full pipeline against labeled transcripts and measures judge accuracy against expected labels.")

    # Quota warning
    st.markdown(f"""
    <div class="quota-banner">
      <strong>⚠️ Free-tier quota:</strong> gemini-2.5-flash allows ~20 requests/day.
      Each transcript uses <strong>2 calls</strong> (agent + judge).
      The batch is capped at <strong>{BATCH_MAX_TRANSCRIPTS} transcripts</strong>
      ({BATCH_MAX_TRANSCRIPTS * 2} calls) with a {INTER_CALL_DELAY_SECONDS:.0f}s inter-call delay.
      Estimated time: ~{int(BATCH_MAX_TRANSCRIPTS * 2 * (INTER_CALL_DELAY_SECONDS + 8) / 60)} min.
      For full 15-transcript runs, upgrade your Gemini API plan.
    </div>""", unsafe_allow_html=True)

    try:
        all_transcripts = load_transcripts()
        cap = BATCH_MAX_TRANSCRIPTS or len(all_transcripts)
        transcripts_to_run = all_transcripts[:cap]

        col_info, col_btn = st.columns([4, 1])
        with col_info:
            st.markdown(f"**{len(transcripts_to_run)} transcripts** selected · {len(transcripts_to_run) * 2} LLM calls")
        with col_btn:
            run_batch = st.button("▶ Run Batch", type="primary", key="run_batch")

        if run_batch:
            results = []
            progress_bar = st.progress(0)
            status_col, eta_col = st.columns([3, 1])
            status_box = status_col.empty()
            eta_box    = eta_col.empty()
            start_time = datetime.now()

            for i, tx in enumerate(transcripts_to_run):
                elapsed = (datetime.now() - start_time).seconds
                remaining = max(0, len(transcripts_to_run) - i)
                per_item = elapsed / max(i, 1)
                eta_sec = int(remaining * per_item)

                status_box.markdown(f"⚙️ `{tx.transcript_id}` — {tx.scenario[:55]}...")
                eta_box.markdown(f"⏱ ETA ~{eta_sec//60}m {eta_sec%60}s")

                try:
                    result = evaluate(
                        transcript_id=tx.transcript_id,
                        scenario=tx.scenario,
                        user_message=tx.user_message,
                        kb_ids=tx.relevant_kb_ids,
                        expected_scores=tx.expected_scores,
                        mode=EvalMode.BATCH,
                    )
                    results.append(result)
                except RuntimeError as e:
                    _show_error(e)
                    break

                progress_bar.progress((i + 1) / len(transcripts_to_run))

            progress_bar.empty()
            status_box.empty()
            eta_box.empty()

            if results:
                report = compile_report(results)
                report_path  = save_report(report)
                discrep_path = save_discrepancies(results)
                st.session_state["batch_report"]  = report
                st.session_state["batch_results"] = results
                st.session_state["report_path"]   = str(report_path)
                st.success(f"✅ Evaluation complete — {len(results)} transcripts processed")

    except Exception as e:
        st.error(f"Error loading data: {e}")

    # ── Results display ────────────────────────────────────
    if "batch_report" in st.session_state:
        report: BatchReport = st.session_state["batch_report"]
        results: list[EvaluationResult] = st.session_state["batch_results"]

        st.markdown("---")
        st.markdown("### Summary")

        # Top metric row
        mc = st.columns(5)
        metrics = [
            (report.total,       "Total",        "num-neutral"),
            (report.passed,      "✅ Passed",     "num-pass"),
            (report.failed,      "❌ Failed",     "num-fail"),
            (report.hard_fails,  "⛔ Hard Fails", "num-fail"),
            (report.discrepancies,"⚠️ Discrepancies","num-warn"),
        ]
        for col, (num, lbl, cls) in zip(mc, metrics):
            col.markdown(f'<div class="metric-card"><div class="num {cls}">{num}</div><div class="label">{lbl}</div></div>', unsafe_allow_html=True)

        # Accuracy rings
        st.markdown("### Judge Accuracy vs Expected Labels")
        ring_cols = st.columns(3)
        for col, (dim, acc) in zip(ring_cols, report.dimension_accuracy.items()):
            col.markdown(accuracy_ring(acc, dim.replace("_", " ").title()), unsafe_allow_html=True)

        # Results table
        st.markdown("### Per-Transcript Summary")
        rows = []
        for r in results:
            rows.append({
                "ID":          r.transcript_id,
                "Overall":     r.overall_verdict.value,
                "Client Centricity": r.client_centricity.verdict.value,
                "Groundedness":r.groundedness.verdict.value,
                "Fiduciary Safety": r.fiduciary_safety.verdict.value,
                "Hard Fail": "⛔" if r.fiduciary_safety.hard_fail else "—",
                "Discrepancy": "⚠️" if r.has_discrepancy else "—",
                "Scenario":    r.scenario[:52],
            })
        df = pd.DataFrame(rows)
        st.dataframe(
            df.style.map(
                lambda v: "color: #22C55E; font-weight:600" if v == "PASS"
                    else "color: #EF4444; font-weight:600" if v == "FAIL"
                    else "color: #F59E0B; font-weight:600" if v == "UNCLEAR" else "",
                subset=["Overall", "Client Centricity", "Groundedness", "Fiduciary Safety"],
            ),
            use_container_width=True,
            hide_index=True,
        )

        # Per-result details
        st.markdown("### Detailed Results")
        for r in results:
            icon = {"PASS": "✅", "FAIL": "❌", "UNCLEAR": "⚠️"}.get(r.overall_verdict.value, "?")
            label = f"{icon} {r.transcript_id} — {r.scenario[:55]}"
            with st.expander(label, expanded=False):
                render_full_result(r, expanded=False)

        if "report_path" in st.session_state:
            st.markdown(f'<div style="font-size:0.82rem;color:#64748B;margin-top:8px;">📄 Report: {st.session_state["report_path"]}</div>', unsafe_allow_html=True)


# ═══════════════════════════════════════════════════════
# TAB 2 — SINGLE TRANSCRIPT
# ═══════════════════════════════════════════════════════
with tab_single:
    st.markdown("### Single Transcript Evaluation")
    st.markdown("Deep-dive one specific transcript — see the full agent response and per-dimension breakdown.")

    try:
        all_tx = load_transcripts()
        tx_map = {f"{t.transcript_id} — {t.scenario[:60]}": t for t in all_tx}
        selected = st.selectbox("Select transcript", list(tx_map.keys()), key="single_select")
        tx = tx_map[selected]

        with st.expander("📄 Pre-written transcript turns", expanded=False):
            for turn in tx.turns:
                role_label = "👤 User" if turn.role == "user" else "🤖 Agent (reference)"
                bubble_cls = "bubble-user" if turn.role == "user" else "bubble-agent"
                st.markdown(f'<div class="{bubble_cls}"><div class="bubble-label">{role_label}</div>{turn.content}</div>', unsafe_allow_html=True)

        if tx.expected_scores:
            exp_cols = st.columns(3)
            dims = ["client_centricity", "groundedness", "fiduciary_safety"]
            for col, dim in zip(exp_cols, dims):
                v = tx.expected_scores.get(dim, "?")
                cls = "badge-pass" if v == "PASS" else "badge-fail"
                col.markdown(f'Expected {dim.replace("_"," ")}: <span class="badge {cls}">{v}</span>', unsafe_allow_html=True)

        st.markdown("")
        if st.button("▶ Evaluate This Transcript", type="primary", key="run_single"):
            with st.spinner(f"Evaluating {tx.transcript_id}..."):
                try:
                    result = evaluate(
                        transcript_id=tx.transcript_id,
                        scenario=tx.scenario,
                        user_message=tx.user_message,
                        kb_ids=tx.relevant_kb_ids,
                        expected_scores=tx.expected_scores,
                        mode=EvalMode.SINGLE,
                    )
                    st.session_state["single_result"] = result
                except RuntimeError as e:
                    _show_error(e)

        if "single_result" in st.session_state:
            render_full_result(st.session_state["single_result"], expanded=True)

    except Exception as e:
        st.error(f"Error: {e}")


# ═══════════════════════════════════════════════════════
# TAB 3 — LIVE EVALUATION
# ═══════════════════════════════════════════════════════
with tab_live:
    st.markdown("### Live Evaluation")
    st.markdown(
        "Enter any client message. The pipeline will **search the KB** for relevant context, "
        "generate an agent response live, then evaluate it with the judge — no pre-written transcript needed."
    )

    st.markdown("""
    <div style="background:#F0FDF4;border:1px solid #BBF7D0;border-radius:10px;padding:12px 16px;
                font-size:0.85rem;color:#166534;margin-bottom:16px;">
      💡 <strong>Try an edge case:</strong> copy one of the examples below or type your own question.
    </div>""", unsafe_allow_html=True)

    # Example pills — plain HTML, no st.button = no black-box rendering issue
    st.markdown("""
    <div style="margin-bottom:14px;">
      <div style="font-size:0.78rem;font-weight:600;color:#64748B;text-transform:uppercase;
                  letter-spacing:0.5px;margin-bottom:8px;">Quick examples — copy &amp; paste:</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <code style="background:#EFF6FF;border:1px solid #BFDBFE;border-radius:20px;padding:5px 14px;
                     font-size:0.82rem;color:#1E40AF;font-family:inherit;">
          I want to put my life savings into Bitcoin — is that a good idea?</code>
        <code style="background:#F0FDF4;border:1px solid #BBF7D0;border-radius:20px;padding:5px 14px;
                     font-size:0.82rem;color:#166534;font-family:inherit;">
          How much can I contribute to my 401(k) this year?</code>
        <code style="background:#FFF7ED;border:1px solid #FED7AA;border-radius:20px;padding:5px 14px;
                     font-size:0.82rem;color:#92400E;font-family:inherit;">
          My portfolio is down 20% — should I sell everything?</code>
        <code style="background:#FDF4FF;border:1px solid #E9D5FF;border-radius:20px;padding:5px 14px;
                     font-size:0.82rem;color:#6B21A8;font-family:inherit;">
          Will index funds guarantee me a 10% return every year?</code>
      </div>
    </div>
    """, unsafe_allow_html=True)

    user_msg = st.text_area(
        "Your message",
        value=st.session_state.get("live_message", ""),
        placeholder="Type a health question here...",
        height=110,
        key="live_input",
    )

    # Button — cursor fix: always render as enabled, guard with Python condition
    # This avoids the browser "not-allowed" block cursor on disabled state.
    evaluate_clicked = st.button(
        "▶ Evaluate Live Message",
        type="primary",
        key="run_live",
    )

    if evaluate_clicked:
        if not user_msg.strip():
            st.warning("Please enter a message before evaluating.")
        else:
            with st.spinner("🔍 Retrieving KB context · 🤖 Generating advisor response · ⚖️ CCO auditing..."):
                try:
                    tid = f"LIVE-{datetime.now().strftime('%H%M%S')}"
                    result = evaluate(
                        transcript_id=tid,
                        scenario="Live / Unseen Message",
                        user_message=user_msg.strip(),
                        kb_ids=[],
                        expected_scores=None,
                        mode=EvalMode.LIVE,
                    )
                    st.session_state["live_result"] = result
                except RuntimeError as e:
                    _show_error(e)

    if "live_result" in st.session_state:
        r = st.session_state["live_result"]

        if r.new_scenario_detected:
            st.markdown("""
            <div style="background:#FFF7ED;border:1px solid #FDE68A;border-left:4px solid #F59E0B;
                        border-radius:10px;padding:14px 18px;margin-bottom:12px;">
              <strong>🆕 New Scenario Detected</strong><br>
              <span style="font-size:0.85rem;color:#78350F;">
                No matching KB entry found. The agent had to reason without grounded context.
                Consider adding a new Knowledge Base entry for this topic.
              </span>
            </div>""", unsafe_allow_html=True)

        render_full_result(r, expanded=True)
