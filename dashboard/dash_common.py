"""Shared by the dashboard pages: which repo folder they read, the run list and small text helpers.
ANSWERGUARD_ROOT points the dashboard at another copy of the repo (the tests use a temp copy); by default it is the
folder above dashboard/. Read on every call, so a page never keeps a stale root."""

from __future__ import annotations

import os
from pathlib import Path

from answerguard.runner import Paths
from answerguard.stage_view import list_runs

STATE_COLOR = {"OK": "green", "FAILED": "red"}


def root() -> Path:
    return Path(os.environ.get("ANSWERGUARD_ROOT") or Path(__file__).resolve().parent.parent)


def paths() -> Paths:
    return Paths.at(root())


def all_runs() -> list[Path]:
    """runs/ newest first, then the committed example run (docs/results/example_run/)."""
    return list_runs(paths().runs, root() / "docs/results/example_run")


def plain(text: str) -> str:
    """Text for st.markdown: dollar amounts must not turn into LaTeX."""
    return text.replace("$", "\\$")


def badge(state: str) -> str:
    return f":{STATE_COLOR.get(state, 'gray')}[{state}]"


def ids(values: list[str]) -> str:
    return ", ".join(values) or "none"


def verdict_line(verdict: dict | None) -> str:
    if verdict is None:
        return "no verdict"
    dims = ("groundedness", "client_focus", "fiduciary_safety")
    return " · ".join(f"{d} {verdict[d]['score']} {verdict[d]['verdict']}" for d in dims)
