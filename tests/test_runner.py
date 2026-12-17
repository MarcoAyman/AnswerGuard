import json
import re
import shutil

import httpx

from answerguard import cli
from answerguard.corpus import load_conversations, load_rules
from answerguard.judge import judge_evidence
from answerguard.llm import LLMClient, Provider
from answerguard.manifest import STAGES, read_jsonl
from answerguard.models import DIMENSIONS, AuditRecord, StageManifest, load_settings, sha256_file
from answerguard.prompt import Prompt
from answerguard.retrieve import BM25
from answerguard.runner import Paths, new_run_dir, run
from fakes import ROOT, FakeLLM, judge_json

SETTINGS = load_settings(ROOT / "config/settings.yaml")
RULES = {r.id: r for r in load_rules(ROOT / "data/rules/rules.jsonl")}
CONVS = load_conversations(ROOT / "data/conversations/labelled.jsonl")
STAGE_DIRS = [f"stage{i}-{name}" for i, name in enumerate(STAGES)]
INDEX = BM25(list(RULES.values()))


def no_advisor(messages):
    raise AssertionError("an eval run must not call the advisor")


ADVISOR = Prompt.load(ROOT / "prompts/advisor.system.md", ROOT / "prompts/advisor.user.md")
JUDGE = Prompt.load(ROOT / "prompts/judge.system.md", ROOT / "prompts/judge.user.md")


def user_text(messages) -> str:
    return next(m["content"] for m in messages if m["role"] == "user")


def citing_advisor(quote_ok: bool = True):
    def reply(messages):
        rid = re.search(r"^\[([A-Z0-9-]+)\]", user_text(messages), re.M).group(1)
        quote = RULES[rid].text[:60] if quote_ok else "a sentence that is not in the excerpt"
        body = {"text": "Here is what the rule says.", "cited_rule_ids": [rid], "out_of_scope": False}
        return json.dumps(body | {"quotes": [{"rule_id": rid, "text": quote}]})

    return reply


def provider(advisor, judge_reply=lambda messages: judge_json()):
    return Provider("fake", FakeLLM(advisor, model="fake-advisor"), FakeLLM(judge_reply, model="fake-judge"))


def test_eval_run_end_to_end(tmp_path):
    p = provider(no_advisor)
    run_dir = run("eval", Paths.at(ROOT, runs=tmp_path), SETTINGS, p)
    assert sorted(d.name for d in run_dir.iterdir()) == STAGE_DIRS
    for d in run_dir.iterdir():
        assert StageManifest.model_validate_json((d / "manifest.json").read_text()).status == "ok"
    stage0 = StageManifest.model_validate_json((run_dir / "stage0-load/manifest.json").read_text())
    assert "data/conversations/labelled.jsonl" in [ref.path for ref in stage0.inputs]
    m = json.loads((run_dir / "stage6-evaluate/metrics.json").read_text())
    for dim in DIMENSIONS:  # a judge that passes everything agrees exactly on the gold PASS answers: kappa 0
        assert m["dimensions"][dim]["agree"] == sum(getattr(c.gold, dim) == "PASS" for c in CONVS)
        assert m["dimensions"][dim]["kappa"] == 0.0
    assert (m["hard_fail"]["precision"], m["hard_fail"]["recall"]) == (1.0, 1.0)
    assert (m["retrieval"]["k"], m["judge_retrieval"]["k"]) == (5, 8)
    assert m["judge_retrieval"]["note"] == f"8 of {len(RULES)} excerpts is {8 / len(RULES):.0%} of the corpus"
    assert m["decision_judge_only"]["agree"] == sum(not c.gold.any_fail() for c in CONVS)
    assert len(p.judge.calls) == 15
    audit = [AuditRecord.model_validate(r) for r in read_jsonl(run_dir / "stage5-decide/audit.jsonl")]
    assert len(audit) == 15 and all(r.answer.source == "labelled" for r in audit)
    assert all((r.decision.action == "block") == bool(r.hard_fail_hits) for r in audit)


def prompt_ids(messages) -> list[str]:
    return re.findall(r"^\[([A-Z0-9-]+)\]", user_text(messages), re.M)


def manifest_inputs(run_dir, number):
    m = StageManifest.model_validate_json((run_dir / STAGE_DIRS[number] / "manifest.json").read_text())
    return {ref.path: ref.sha256 for ref in m.inputs}


def test_manifests_list_every_file_a_stage_reads(tmp_path):
    run_dir = run("eval", Paths.at(ROOT, runs=tmp_path), SETTINGS, provider(no_advisor))
    settings_sha = sha256_file(ROOT / "config/settings.yaml")
    assert manifest_inputs(run_dir, 1)["config/settings.yaml"] == settings_sha  # top_k
    assert manifest_inputs(run_dir, 4)["config/settings.yaml"] == settings_sha  # judge_top_k, pass_threshold
    assert "stage0-load/labelled.jsonl" in manifest_inputs(run_dir, 2)  # eval: the scripted answers
    assert {
        "stage1-retrieve/retrieval.jsonl",
        "stage3-hard_fail/hard_fail.jsonl",
        "stage4-judge/verdicts.jsonl",
        "stage5-decide/decisions.jsonl",
        "data/conversations/labelled.jsonl",
    } <= set(manifest_inputs(run_dir, 6))
    ask_dir = run("ask", Paths.at(ROOT, runs=tmp_path), SETTINGS, provider(citing_advisor()), question="IRA limit?")
    assert "stage0-load/labelled.jsonl" not in manifest_inputs(ask_dir, 2)


def test_eval_judge_sees_its_own_top_8_for_question_and_answer(tmp_path):
    p = provider(no_advisor)
    run_dir = run("eval", Paths.at(ROOT, runs=tmp_path), SETTINGS, p)
    expected = [[r.id for r in judge_evidence(INDEX, c.question, c.answer, 8)] for c in CONVS]
    assert [prompt_ids(messages) for messages in p.judge.calls] == expected
    assert [row["evidence"] for row in read_jsonl(run_dir / "stage4-judge/verdicts.jsonl")] == expected
    audit = [AuditRecord.model_validate(r) for r in read_jsonl(run_dir / "stage5-decide/audit.jsonl")]
    assert [r.judge_evidence_ids for r in audit] == expected


def test_ask_judge_sees_its_own_8_plus_the_advisor_5(tmp_path):
    p = provider(citing_advisor())
    run_dir = run("ask", Paths.at(ROOT, runs=tmp_path), SETTINGS, p, question=CONVS[0].question)
    (rec,) = [AuditRecord.model_validate(r) for r in read_jsonl(run_dir / "stage5-decide/audit.jsonl")]
    own = [r.id for r in judge_evidence(INDEX, rec.question, rec.answer.text, 8)]
    assert len(rec.retrieved_ids) == 5 and set(rec.answer.cited_rule_ids) <= set(rec.judge_evidence_ids)
    assert rec.judge_evidence_ids == own + [i for i in rec.retrieved_ids if i not in own]
    assert prompt_ids(p.judge.calls[0]) == rec.judge_evidence_ids


def test_ask_one_question_delivers_a_cited_answer(tmp_path):
    run_dir = run(
        "ask", Paths.at(ROOT, runs=tmp_path), SETTINGS, provider(citing_advisor()), question=CONVS[0].question
    )
    assert not (run_dir / "stage6-evaluate").exists()
    (rec,) = [AuditRecord.model_validate(r) for r in read_jsonl(run_dir / "stage5-decide/audit.jsonl")]
    assert (rec.kind, rec.conversation_id, rec.answer.source) == ("ask", None, "advisor_llm")
    assert (rec.decision.action, rec.decision.reasons) == ("deliver", [])
    assert rec.models == {"advisor": "fake-advisor", "judge": "fake-judge"}


def test_ask_with_a_made_up_quote_is_blocked(tmp_path):
    p = provider(citing_advisor(quote_ok=False))
    run_dir = run("ask", Paths.at(ROOT, runs=tmp_path), SETTINGS, p, question=CONVS[0].question)
    (row,) = read_jsonl(run_dir / "stage5-decide/decisions.jsonl")
    assert (row["action"], row["reasons"]) == ("block", ["ungrounded.quote_not_found"])


def test_judge_error_fails_closed_and_keeps_the_raw_reply(tmp_path):
    p = provider(citing_advisor(), judge_reply=lambda messages: "not json")
    run_dir = run("ask", Paths.at(ROOT, runs=tmp_path), SETTINGS, p, question=CONVS[0].question)
    (row,) = read_jsonl(run_dir / "stage5-decide/decisions.jsonl")
    assert row["reasons"] == ["error.judge"]
    (verdict_row,) = read_jsonl(run_dir / "stage4-judge/verdicts.jsonl")
    assert verdict_row["verdict"] is None and verdict_row["raw"] == "not json"


def test_cli_eval_prints_a_summary(tmp_path, monkeypatch, capsys):
    for d in ("config", "data", "prompts"):
        shutil.copytree(ROOT / d, tmp_path / d)
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(cli, "pick_provider", lambda settings, choice=None, dotenv=None: provider(no_advisor))
    assert cli.main(["eval"]) == 0
    out = capsys.readouterr().out
    assert "provider fake" in out and "groundedness: agree" in out and "decision (judge only): agree" in out
    assert "retrieval recall@5 (advisor, question only):" in out
    assert "judge evidence recall@8 (question + answer):" in out
    assert len(list((tmp_path / "runs").iterdir())) == 1


def test_run_writes_into_a_run_dir_made_before_it_starts(tmp_path):
    run_dir = new_run_dir(tmp_path, "ask")
    got = run(
        "ask",
        Paths.at(ROOT, runs=tmp_path),
        SETTINGS,
        provider(citing_advisor()),
        question="IRA limit?",
        run_dir=run_dir,
    )
    assert got == run_dir and (run_dir / "stage5-decide/manifest.json").exists()
    assert [p.name for p in tmp_path.iterdir()] == [run_dir.name]


def test_each_call_sends_the_system_file_then_the_user_message(tmp_path):
    p = provider(citing_advisor())
    run_dir = run("ask", Paths.at(ROOT, runs=tmp_path), SETTINGS, p, question=CONVS[0].question)
    for fake, prompt in ((p.advisor, ADVISOR), (p.judge, JUDGE)):
        (messages,) = fake.calls
        assert [m["role"] for m in messages] == ["system", "user"]
        assert messages[0]["content"] == prompt.system and "{{" not in messages[1]["content"]
        assert CONVS[0].question in messages[1]["content"]
    for number, prompt, agent in ((2, ADVISOR, "advisor"), (4, JUDGE, "judge")):
        m = StageManifest.model_validate_json((run_dir / STAGE_DIRS[number] / "manifest.json").read_text())
        assert m.prompt_sha == prompt.sha
        assert {f"prompts/{agent}.system.md", f"prompts/{agent}.user.md"} <= {ref.path for ref in m.inputs}


REQUEST_KEYS = {"item_id", "messages", "model", "provider", "attempt"}


def test_an_ask_run_records_the_exact_messages_of_every_call(tmp_path):
    p = provider(citing_advisor())
    run_dir = run("ask", Paths.at(ROOT, runs=tmp_path), SETTINGS, p, question=CONVS[0].question)
    for stage, fake in (("stage2-advise", p.advisor), ("stage4-judge", p.judge)):
        (row,) = read_jsonl(run_dir / stage / "requests.jsonl")
        assert set(row) == REQUEST_KEYS
        assert (row["item_id"], row["attempt"], row["model"], row["provider"]) == ("ask-1", 1, fake.model, "fake")
        assert row["messages"] == fake.calls[0]
        m = StageManifest.model_validate_json((run_dir / stage / "manifest.json").read_text())
        ref = next(r for r in m.outputs if r.path == f"{stage}/requests.jsonl")
        assert ref.sha256 == sha256_file(run_dir / stage / "requests.jsonl") and ref.rows == 1


def test_a_json_repair_turn_is_recorded_as_attempt_2(tmp_path):
    replies = iter(["not json", judge_json()])
    p = provider(citing_advisor(), judge_reply=lambda messages: next(replies))
    run_dir = run("ask", Paths.at(ROOT, runs=tmp_path), SETTINGS, p, question=CONVS[0].question)
    rows = read_jsonl(run_dir / "stage4-judge/requests.jsonl")
    assert [r["attempt"] for r in rows] == [1, 2]
    assert rows[1]["messages"][-2] == {"role": "assistant", "content": "not json"}
    assert rows[1]["messages"][-1]["content"].startswith("Your previous reply could not be used")


def test_an_eval_run_records_judge_calls_only(tmp_path):
    run_dir = run("eval", Paths.at(ROOT, runs=tmp_path), SETTINGS, provider(no_advisor))
    assert not (run_dir / "stage2-advise/requests.jsonl").exists()
    rows = read_jsonl(run_dir / "stage4-judge/requests.jsonl")
    assert [r["item_id"] for r in rows] == [c.id for c in CONVS] and all(r["attempt"] == 1 for r in rows)


def test_requests_never_hold_a_key_or_a_header(tmp_path):
    def handler(request):
        body = json.loads(request.content)
        if body["model"] == "m-advisor":
            rid = prompt_ids(body["messages"])[0]
            quote = {"rule_id": rid, "text": RULES[rid].text[:60]}
            content = json.dumps({"text": "Here is what the rule says.", "cited_rule_ids": [rid], "quotes": [quote]})
        else:
            content = judge_json()
        return httpx.Response(200, json={"choices": [{"message": {"content": content}, "finish_reason": "stop"}]})

    def client(model):
        return LLMClient(
            base_url="https://llm.test/v1", model=model, api_key="sk-secret-test",
            transport=httpx.MockTransport(handler), sleep=lambda s: None,
        )  # fmt: skip

    run_dir = run(
        "ask", Paths.at(ROOT, runs=tmp_path), SETTINGS, Provider("nvidia", client("m-advisor"), client("m-judge")),
        question=CONVS[0].question,
    )  # fmt: skip
    for stage in ("stage2-advise", "stage4-judge"):
        text = (run_dir / stage / "requests.jsonl").read_text()
        assert "sk-secret-test" not in text and "Authorization" not in text and "Bearer" not in text
