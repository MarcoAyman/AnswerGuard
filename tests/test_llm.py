import json

import httpx
import pytest
from pydantic import BaseModel

from answerguard.llm import LLMClient, LLMError, chat_json, extract_json, pick_provider, read_key
from answerguard.models import load_settings
from fakes import ROOT, FakeLLM

OK = {
    "choices": [{"message": {"role": "assistant", "content": "hello"}, "finish_reason": "stop"}],
    "usage": {"prompt_tokens": 5},
}
SETTINGS = load_settings(ROOT / "config/settings.yaml")
HI = [{"role": "user", "content": "hi"}]


def make_client(handler, sleeps=None, **kw):
    calls = []

    def wrapped(request):
        calls.append(request)
        return handler(request, len(calls))

    sleep = sleeps.append if sleeps is not None else (lambda s: None)
    client = LLMClient(
        base_url="https://llm.test/v1", model="m", transport=httpx.MockTransport(wrapped), sleep=sleep, **kw
    )
    return client, calls


def test_chat_returns_content_and_sends_model_and_key():
    client, calls = make_client(lambda req, n: httpx.Response(200, json=OK), api_key="sk-test")
    assert client.chat(HI) == "hello"
    assert calls[0].url.path == "/v1/chat/completions"
    assert calls[0].headers["Authorization"] == "Bearer sk-test"
    assert json.loads(calls[0].content)["model"] == "m"


def test_reasoning_effort_is_sent_only_when_set():
    client, calls = make_client(lambda r, n: httpx.Response(200, json=OK), reasoning_effort="none")
    client.chat(HI)
    plain, plain_calls = make_client(lambda r, n: httpx.Response(200, json=OK))
    plain.chat(HI)
    assert json.loads(calls[0].content)["reasoning_effort"] == "none"
    assert "reasoning_effort" not in json.loads(plain_calls[0].content)


def test_local_advisor_thinks_off_and_the_judge_is_untouched(tmp_path):
    # gemma4 at temperature 0 looped in its reasoning until any output budget ran out; the judge keeps thinking
    p = pick_provider(SETTINGS, choice="ollama", env={}, dotenv=tmp_path / ".env")
    assert (p.advisor.reasoning_effort, p.judge.reasoning_effort) == ("none", None)


def test_429_is_retried_honouring_retry_after():
    sleeps = []

    def handler(req, n):
        return httpx.Response(429, headers={"Retry-After": "2"}) if n == 1 else httpx.Response(200, json=OK)

    client, calls = make_client(handler, sleeps)
    assert client.chat(HI) == "hello"
    assert len(calls) == 2 and sleeps == [2.0]


@pytest.mark.parametrize("value", ["-5", "nan", "inf", "soon"])
def test_unusable_retry_after_falls_back_to_backoff(value):
    sleeps = []

    def handler(req, n):
        return httpx.Response(429, headers={"Retry-After": value}) if n == 1 else httpx.Response(200, json=OK)

    client, _ = make_client(handler, sleeps)
    assert client.chat(HI) == "hello"
    assert sleeps == [2.0]


def test_5xx_is_retried_then_raises():
    sleeps = []
    client, calls = make_client(lambda req, n: httpx.Response(503), sleeps)
    with pytest.raises(LLMError, match="HTTP 503"):
        client.chat(HI)
    assert len(calls) == 3 and sleeps == [2.0, 4.0]


def test_4xx_is_not_retried():
    client, calls = make_client(lambda req, n: httpx.Response(400))
    with pytest.raises(LLMError):
        client.chat(HI)
    assert len(calls) == 1


def test_key_never_in_repr_or_error():
    client, _ = make_client(lambda req, n: httpx.Response(401), api_key="sk-secret-123")
    with pytest.raises(LLMError) as err:
        client.chat(HI)
    assert "sk-secret-123" not in str(err.value) and "sk-secret-123" not in repr(client)


def test_truncated_output_raises_naming_finish_reason():
    cut = {
        "choices": [{"message": {"content": '{"score": '}, "finish_reason": "length"}],
        "usage": {"prompt_tokens": 5},
    }
    client, _ = make_client(lambda req, n: httpx.Response(200, json=cut))
    with pytest.raises(LLMError, match="finish_reason=length") as err:
        client.chat(HI)
    assert err.value.raw == '{"score": ' and "max_tokens" in str(err.value)


def test_context_budget_is_checked_on_every_call():
    def replying(usage):
        return lambda req, n: httpx.Response(200, json={"choices": OK["choices"], **usage})

    fits, _ = make_client(replying({"usage": {"prompt_tokens": 1000}}), context_tokens=32768, max_tokens=8192)
    assert fits.chat(HI) == "hello"
    full, _ = make_client(replying({"usage": {"prompt_tokens": 30000}}), context_tokens=32768, max_tokens=8192)
    with pytest.raises(LLMError, match="32768-token context"):
        full.chat(HI)
    blind, _ = make_client(replying({}), context_tokens=32768, max_tokens=8192)
    with pytest.raises(LLMError, match="no usage.prompt_tokens"):
        blind.chat(HI)


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ('{"a": 1}', {"a": 1}),
        ('Sure! Here it is: {"a": {"b": "}"}} Hope that helps.', {"a": {"b": "}"}}),
        ('<think>{"draft": true}</think>{"a": 2}', {"a": 2}),
        ('{not json} then {"a": 3}', {"a": 3}),
    ],
)
def test_extract_json_finds_the_first_object(text, expected):
    assert extract_json(text) == expected


def test_extract_json_without_object_raises():
    with pytest.raises(ValueError):
        extract_json("no json here")


class Small(BaseModel):
    text: str


def test_chat_json_repairs_once():
    fake = FakeLLM(["not json", '{"text": "ok"}'])
    obj, raw = chat_json(fake, [{"role": "user", "content": "q"}], Small)
    assert obj.text == "ok" and raw == '{"text": "ok"}'
    assert fake.calls[1][-1]["content"].startswith("Your previous reply could not be used")


def test_chat_json_gives_up_after_one_repair():
    fake = FakeLLM(["nope", '{"wrong": 1}'])
    with pytest.raises(LLMError) as err:
        chat_json(fake, [{"role": "user", "content": "q"}], Small)
    assert err.value.raw == '{"wrong": 1}' and len(fake.calls) == 2


def test_read_key_from_env_then_dotenv(tmp_path):
    dotenv = tmp_path / ".env"
    dotenv.write_text('OTHER=1\nNVIDIA_API_KEY="nv-from-file"\n', encoding="utf-8")
    assert read_key("NVIDIA_API_KEY", {"NVIDIA_API_KEY": "nv-env"}, dotenv) == "nv-env"
    assert read_key("NVIDIA_API_KEY", {}, dotenv) == "nv-from-file"
    assert read_key("NVIDIA_API_KEY", {}, tmp_path / "missing") is None


def test_pick_provider_without_key_uses_ollama_and_no_network(tmp_path):
    def no_network(request):
        raise AssertionError("no request expected")

    p = pick_provider(SETTINGS, env={}, dotenv=tmp_path / ".env", transport=httpx.MockTransport(no_network))
    assert (p.name, p.advisor.model, p.judge.model) == ("ollama", "gemma4:12b-it-qat-32k", "qwen3.5:9b-32k")
    assert p.advisor.context_tokens == p.judge.context_tokens == 32768


def test_pick_provider_uses_nvidia_when_the_probe_passes(tmp_path):
    ok = httpx.MockTransport(lambda r: httpx.Response(200, json=OK))
    p = pick_provider(SETTINGS, env={"NVIDIA_API_KEY": "nv"}, dotenv=tmp_path / ".env", transport=ok)
    assert p.name == "nvidia" and p.judge.model == "openai/gpt-oss-120b"


def test_pick_provider_falls_back_when_the_probe_fails(tmp_path):
    denied = httpx.MockTransport(lambda r: httpx.Response(401))
    p = pick_provider(SETTINGS, env={"NVIDIA_API_KEY": "nv"}, dotenv=tmp_path / ".env", transport=denied)
    assert p.name == "ollama"


def test_forced_nvidia_without_key_raises(tmp_path):
    with pytest.raises(LLMError):
        pick_provider(SETTINGS, choice="nvidia", env={}, dotenv=tmp_path / ".env")


def test_chat_json_reports_each_call_with_its_exact_messages():
    fake = FakeLLM(["not json", '{"text": "ok"}'])
    seen = []
    messages = [{"role": "system", "content": "s"}, {"role": "user", "content": "q"}]
    chat_json(fake, messages, Small, on_call=lambda m, attempt: seen.append((attempt, m)))
    assert [attempt for attempt, _ in seen] == [1, 2]
    assert seen[0][1] == fake.calls[0] and seen[1][1] == fake.calls[1]
    assert [m["role"] for m in seen[1][1]] == ["system", "user", "assistant", "user"]
