"""LLM access (spec section 3, LLM client and Provider): one chat(messages) -> str over httpx against an
OpenAI-compatible endpoint, JSON extraction with one repair call, and the provider picked once per run.
Every reply is checked: cut off at max_tokens, or a prompt that leaves no room for max_tokens in the
context, is an LLMError (an error cell, never a score). The API key is never logged, printed or put in
an error message."""

from __future__ import annotations

import json
import math
import os
import re
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Protocol, TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from answerguard.models import Settings

T = TypeVar("T", bound=BaseModel)
RETRY_STATUS = {429, 500, 502, 503, 504}
REPAIR = (
    "Your previous reply could not be used: {error}\nReply again with only the corrected JSON object, no other text."
)
_THINK = re.compile(r"<think>.*?</think>", re.S)


class LLMError(RuntimeError):
    """A call that failed after its retries, or a reply that was still invalid after one repair."""

    def __init__(self, message: str, raw: str | None = None) -> None:
        super().__init__(message)
        self.raw = raw


class ChatModel(Protocol):
    model: str

    def chat(self, messages: list[dict[str, str]]) -> str: ...


def _retry_after(resp: httpx.Response) -> float | None:
    """Seconds from a Retry-After header, capped at 60; None (use the backoff) if missing, negative or not finite."""
    try:
        value = float(resp.headers.get("Retry-After", ""))
    except ValueError:
        return None
    return min(value, 60.0) if math.isfinite(value) and value >= 0 else None


@dataclass
class LLMClient:
    base_url: str
    model: str
    api_key: str | None = field(default=None, repr=False)
    temperature: float = 0.0
    max_tokens: int = 8192
    context_tokens: int | None = None  # the model's context size; None skips the budget check
    timeout_s: float = 180.0
    max_attempts: int = 3
    reasoning_effort: str | None = None  # sent only when set ("none" turns a thinking model's reasoning off)
    transport: httpx.BaseTransport | None = field(default=None, repr=False)
    sleep: Callable[[float], None] = field(default=time.sleep, repr=False)

    def _complete(self, messages: list[dict[str, str]]) -> dict:
        """POST with retries; the parsed body of the first 200 reply."""
        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        body = {
            "model": self.model,
            "messages": messages,
            "temperature": self.temperature,
            "max_tokens": self.max_tokens,
            "stream": False,
        }
        if self.reasoning_effort is not None:
            body["reasoning_effort"] = self.reasoning_effort
        url = self.base_url.rstrip("/") + "/chat/completions"
        with httpx.Client(transport=self.transport, timeout=self.timeout_s) as client:
            for attempt in range(1, self.max_attempts + 1):
                last = attempt == self.max_attempts
                try:
                    resp = client.post(url, json=body, headers=headers)
                except httpx.TransportError as exc:
                    if last:
                        raise LLMError(f"{self.model}: {type(exc).__name__} after {attempt} attempts") from None
                    self.sleep(2.0**attempt)
                    continue
                if resp.status_code in RETRY_STATUS and not last:
                    self.sleep(_retry_after(resp) or 2.0**attempt)
                    continue
                if resp.status_code != 200:
                    raise LLMError(f"{self.model}: HTTP {resp.status_code}")
                try:
                    return resp.json()
                except ValueError:
                    raise LLMError(f"{self.model}: reply is not JSON") from None
        raise LLMError(f"{self.model}: no attempt made")

    def chat(self, messages: list[dict[str, str]]) -> str:
        """The reply text, after two checks on every call: the output was not cut off at max_tokens, and
        prompt_tokens + max_tokens fits in context_tokens (Ollama silently truncates a prompt that does not)."""
        data = self._complete(messages)
        try:
            choice = data["choices"][0]
            content = choice["message"].get("content") or ""
        except (KeyError, IndexError, TypeError, AttributeError):
            raise LLMError(f"{self.model}: unexpected response shape") from None
        if choice.get("finish_reason") == "length":
            raise LLMError(f"{self.model}: output truncated (finish_reason=length); raise max_tokens", raw=content)
        if self.context_tokens is not None:
            used = (data.get("usage") or {}).get("prompt_tokens")
            if not isinstance(used, int):
                raise LLMError(f"{self.model}: no usage.prompt_tokens in the reply, context unchecked", raw=content)
            if used + self.max_tokens > self.context_tokens:
                raise LLMError(
                    f"{self.model}: prompt {used} + max_tokens {self.max_tokens} exceeds the "
                    f"{self.context_tokens}-token context",
                    raw=content,
                )
        return content


def extract_json(text: str) -> dict:
    """The first balanced {...} that parses as a JSON object; reasoning blocks <think>...</think> are dropped."""
    text = _THINK.sub("", text)
    start = text.find("{")
    while start >= 0:
        depth, in_string, escaped = 0, False, False
        for i in range(start, len(text)):
            ch = text[i]
            if in_string:
                if escaped:
                    escaped = False
                elif ch == "\\":
                    escaped = True
                elif ch == '"':
                    in_string = False
            elif ch == '"':
                in_string = True
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    try:
                        obj = json.loads(text[start : i + 1])
                    except json.JSONDecodeError:
                        break
                    if isinstance(obj, dict):
                        return obj
                    break
        start = text.find("{", start + 1)
    raise ValueError("no JSON object found in the reply")


# chat_json's hook: called before each model call with the exact messages and the attempt (1, then 2 for the
# JSON-repair turn), so a run can record what was sent. Never given headers or keys.
OnCall = Callable[[list[dict[str, str]], int], None]


def chat_json(
    llm: ChatModel, messages: list[dict[str, str]], schema: type[T], on_call: OnCall | None = None
) -> tuple[T, str]:
    """Call, extract, validate; on failure one repair call that carries the error, then LLMError (raw kept).
    on_call(messages, attempt) runs before each call with exactly the messages sent."""
    if on_call is not None:
        on_call(messages, 1)
    raw = llm.chat(messages)
    try:
        return schema.model_validate(extract_json(raw)), raw
    except (ValueError, ValidationError) as exc:
        error = str(exc)[:800]
    repair = [*messages, {"role": "assistant", "content": raw}, {"role": "user", "content": REPAIR.format(error=error)}]
    if on_call is not None:
        on_call(repair, 2)
    raw = llm.chat(repair)
    try:
        return schema.model_validate(extract_json(raw)), raw
    except (ValueError, ValidationError) as exc:
        raise LLMError(f"invalid JSON after one repair: {str(exc)[:300]}", raw=raw) from None


def read_key(name: str | None, env: Mapping[str, str], dotenv: Path) -> str | None:
    """The key from the environment, else from a NAME=value line in .env; None when absent or empty."""
    if not name:
        return None
    if env.get(name):
        return env[name]
    if dotenv.is_file():
        for line in dotenv.read_text(encoding="utf-8").splitlines():
            key, sep, value = line.partition("=")
            if sep and key.strip() == name:
                return value.strip().strip('"').strip("'") or None
    return None


@dataclass(frozen=True)
class Provider:
    name: str
    advisor: ChatModel
    judge: ChatModel


def build_provider(
    settings: Settings, name: str, api_key: str | None = None, transport: httpx.BaseTransport | None = None
) -> Provider:
    profile = settings.profiles[name]

    def client(model: str, reasoning_effort: str | None = None) -> LLMClient:
        return LLMClient(
            base_url=profile.base_url,
            model=model,
            api_key=api_key,
            temperature=settings.temperature,
            max_tokens=settings.max_tokens,
            context_tokens=profile.context_tokens,
            timeout_s=settings.timeout_s,
            max_attempts=settings.max_attempts,
            reasoning_effort=reasoning_effort,
            transport=transport,
        )

    advisor = client(profile.advisor_model, profile.advisor_reasoning_effort)
    return Provider(name=name, advisor=advisor, judge=client(profile.judge_model))


def probe(client: LLMClient) -> bool:
    """One-token call; True iff the endpoint answers 200 for this model (a 1-token reply is cut off on
    purpose, so this skips the checks in chat())."""
    try:
        replace(client, max_tokens=1, max_attempts=1)._complete([{"role": "user", "content": "Reply with OK."}])
    except LLMError:
        return False
    return True


def pick_provider(
    settings: Settings,
    choice: str | None = None,
    env: Mapping[str, str] | None = None,
    dotenv: Path | None = None,
    transport: httpx.BaseTransport | None = None,
) -> Provider:
    """Chosen once at run start: NVIDIA if its key is set and both models answer the probe, else local Ollama.
    No per-call fallback, so one run never mixes models."""
    choice = choice or settings.provider
    env = os.environ if env is None else env
    dotenv = dotenv or Path(".env")
    if choice in ("auto", "nvidia"):
        key = read_key(settings.profiles["nvidia"].api_key_env, env, dotenv)
        if key:
            nvidia = build_provider(settings, "nvidia", key, transport)
            if probe(nvidia.advisor) and probe(nvidia.judge):
                return nvidia
        if choice == "nvidia":
            raise LLMError("provider nvidia requested, but NVIDIA_API_KEY is missing or the probe failed")
    return build_provider(settings, "ollama", None, transport)
