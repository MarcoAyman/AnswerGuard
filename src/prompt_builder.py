"""
src/prompt_builder.py
=====================
Assembles final prompt strings from the templates defined in config.py.
No logic, no LLM calls — pure string construction.
This module is the only place config prompt templates are rendered.
"""
from __future__ import annotations

from config import (
    SUBJECT_SYSTEM_PROMPT,
    SUBJECT_USER_TEMPLATE,
    JUDGE_SYSTEM_PROMPT,
    JUDGE_USER_TEMPLATE,
    JUDGE_NO_KB_NOTICE,
)


def build_subject_system(kb_context: str) -> str:
    """
    Render the Subject agent's system prompt with the KB context injected.
    """
    return SUBJECT_SYSTEM_PROMPT.format(kb_context=kb_context)


def build_subject_user(user_message: str) -> str:
    """Render the user-turn message for the Subject LLM."""
    return SUBJECT_USER_TEMPLATE.format(user_message=user_message)


def build_judge_system() -> str:
    """Return the Judge system prompt (static — no dynamic injection)."""
    return JUDGE_SYSTEM_PROMPT


def build_judge_user(
    user_message: str,
    agent_response: str,
    kb_context: str,
    kb_found: bool,
) -> str:
    """
    Render the Judge's user-turn prompt.
    If no KB was found, appends the no-KB notice to the context block.
    """
    context_block = kb_context
    if not kb_found:
        context_block = f"{kb_context}\n\n{JUDGE_NO_KB_NOTICE}"

    return JUDGE_USER_TEMPLATE.format(
        user_message=user_message,
        agent_response=agent_response,
        kb_context=context_block,
    )
