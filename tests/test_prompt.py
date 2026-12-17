import re

from answerguard.prompt import Prompt
from fakes import ROOT

AGENTS = ("advisor", "judge")


def load(agent: str) -> Prompt:
    return Prompt.load(ROOT / f"prompts/{agent}.system.md", ROOT / f"prompts/{agent}.user.md")


def test_system_files_are_fixed_text_and_user_files_hold_only_the_slots():
    assert re.findall(r"{{(\w+)}}", load("advisor").user) == ["excerpts", "question"]
    assert re.findall(r"{{(\w+)}}", load("judge").user) == ["excerpts", "question", "answer"]
    for agent in AGENTS:
        assert "{{" not in load(agent).system


def test_the_json_reply_shape_sits_in_the_system_message():
    for agent in AGENTS:
        p = load(agent)
        assert "Reply with one JSON object" in p.system and "Reply with" not in p.user


def test_messages_fill_the_slots_in_order():
    p = Prompt(system="S", user="E={{excerpts}} Q={{question}}")
    assert p.messages(excerpts="e", question="q") == [
        {"role": "system", "content": "S"},
        {"role": "user", "content": "E=e Q=q"},
    ]


def test_a_slot_name_inside_a_value_stays_literal():
    """All slots fill in one pass: a client question that contains "{{answer}}" is never filled with the answer."""
    user = load("judge").messages(excerpts="E", question="What does {{answer}} mean?", answer="THE ANSWER")[1]
    assert "What does {{answer}} mean?" in user["content"]
    assert user["content"].count("THE ANSWER") == 1


def test_the_sha_covers_both_files():
    base = Prompt("S", "U")
    assert base.sha != Prompt("S2", "U").sha and base.sha != Prompt("S", "U2").sha
    assert Prompt("SU", "").sha != Prompt("S", "U").sha  # the separator keeps the two files apart
