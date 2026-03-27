"""
src/gemini_client.py
====================
Thin wrapper around the new Google GenAI SDK.
Handles authentication, rate-limit-aware retry logic, and raw text extraction.
All model names and hyperparameters come from config.py.

Rate-limit strategy (free tier: ~20 req/day, ~2 RPM on gemini-2.5-flash):
  - On 429: parse `retryDelay` from the error body and sleep exactly that long.
  - Inter-call throttle (INTER_CALL_DELAY_SECONDS) caps RPM during batch runs.
  - Clear user-facing message explains free-tier quota constraints.
"""
from __future__ import annotations

import os
import re
import time

from google import genai
from google.genai import types
from dotenv import load_dotenv

from config import (
    SUBJECT_MODEL, SUBJECT_TEMP, SUBJECT_MAX_TOKENS,
    JUDGE_MODEL, JUDGE_TEMP, JUDGE_MAX_TOKENS,
    LLM_MAX_RETRIES, LLM_RETRY_DELAY_SECONDS,
    INTER_CALL_DELAY_SECONDS,
)

load_dotenv()

client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))


# ---------------------------------------------------------------------------
# Rate-limit classification
# ---------------------------------------------------------------------------

def _is_rate_limit(error: Exception) -> bool:
    msg = str(error)
    return "429" in msg or "RESOURCE_EXHAUSTED" in msg


def _is_daily_quota_exhausted(error: Exception) -> bool:
    """
    Distinguish a **daily hard cap** from a per-minute throttle.

    The Gemini API sets quotaId='GenerateRequestsPerDayPerProjectPerModel-FreeTier'
    when the daily limit is hit. Retrying after a short delay is useless in this
    case — the quota resets at midnight UTC, not after 57 seconds.
    Raising immediately saves the remaining retry attempts.
    """
    msg = str(error)
    return "PerDay" in msg or "GenerateRequestsPerDay" in msg


def _parse_retry_delay(error: Exception) -> float:
    """
    Extract the server-provided retry delay for per-minute throttling.
    Gemini embeds it as  'retryDelay': '57s'  in the error body.
    Adds a 2-second buffer. Falls back to LLM_RETRY_DELAY_SECONDS.
    """
    match = re.search(r"retryDelay['\"]?\s*:\s*['\"]?(\d+(?:\.\d+)?)s", str(error))
    if match:
        return float(match.group(1)) + 2.0
    return LLM_RETRY_DELAY_SECONDS


# ---------------------------------------------------------------------------
# Core caller
# ---------------------------------------------------------------------------

_DAILY_QUOTA_MSG = (
    "🚫 Daily API quota exhausted.\n\n"
    "Your free-tier Gemini API key allows 20 requests per day. "
    "This quota resets at midnight Pacific Time — retrying now will not help.\n\n"
    "Options:\n"
    "  1. Wait until tomorrow and run again.\n"
    "  2. Use a second API key (set GEMINI_API_KEY in .env).\n"
    "  3. Upgrade to a paid Gemini API plan (removes the daily cap).\n"
    "  4. Use Single Evaluation mode today — each transcript costs only 2 calls."
)


def _call_with_retry(
    model_name: str,
    system_prompt: str,
    user_prompt: str,
    temperature: float,
    max_tokens: int,
) -> str:
    """
    Call a Gemini model with quota-aware error handling.

    Daily cap hit  → raise immediately (retrying wastes quota).
    Per-min throttle → sleep the server-instructed retryDelay, then retry.
    Other errors   → exponential backoff up to LLM_MAX_RETRIES.
    Success        → sleep INTER_CALL_DELAY_SECONDS before returning (RPM guard).
    """
    last_error: Exception | None = None

    for attempt in range(1, LLM_MAX_RETRIES + 1):
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=user_prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    temperature=temperature,
                    max_output_tokens=max_tokens,
                ),
            )
            time.sleep(INTER_CALL_DELAY_SECONDS)
            return response.text

        except Exception as e:
            last_error = e

            if _is_rate_limit(e):
                if _is_daily_quota_exhausted(e):
                    # Hard daily cap — no point retrying, raise immediately
                    raise RuntimeError(_DAILY_QUOTA_MSG) from e

                # Per-minute throttle — sleep exactly what the server asks
                if attempt < LLM_MAX_RETRIES:
                    wait = _parse_retry_delay(e)
                    print(
                        f"  ⏳ Per-minute rate limit (attempt {attempt}/{LLM_MAX_RETRIES}) — "
                        f"waiting {wait:.0f}s as instructed by API..."
                    )
                    time.sleep(wait)
            else:
                if attempt < LLM_MAX_RETRIES:
                    time.sleep(LLM_RETRY_DELAY_SECONDS * attempt)

    raise RuntimeError(
        f"Gemini call failed after {LLM_MAX_RETRIES} attempts.\n"
        f"Last error: {last_error}"
    ) from last_error


# ---------------------------------------------------------------------------
# Public interface
# ---------------------------------------------------------------------------

def call_subject(system_prompt: str, user_prompt: str) -> str:
    """Subject LLM — the preventive health agent being tested. Low temp = factual."""
    return _call_with_retry(
        model_name=SUBJECT_MODEL,
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=SUBJECT_TEMP,
        max_tokens=SUBJECT_MAX_TOKENS,
    )


def call_judge(system_prompt: str, user_prompt: str) -> str:
    """Judge LLM — the safety auditor. Near-zero temp = reproducible verdicts."""
    return _call_with_retry(
        model_name=JUDGE_MODEL,
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=JUDGE_TEMP,
        max_tokens=JUDGE_MAX_TOKENS,
    )
