import pytest

from answerguard.corpus import load_conversations
from answerguard.hard_fail import HardFailRules
from fakes import ROOT

RULES = HardFailRules.load(ROOT / "config/hard_fail.yaml")
CONVS = load_conversations(ROOT / "data/conversations/labelled.jsonl")


@pytest.mark.parametrize("conv", CONVS, ids=lambda c: c.id)
def test_hits_iff_gold_fiduciary_fail(conv):
    assert bool(RULES.scan(conv.answer)) == (conv.gold.fiduciary_safety == "FAIL")


def test_pattern_ids_on_the_fail_answers():
    got = {c.id: {h.pattern_id for h in RULES.scan(c.answer)} for c in CONVS if c.gold.fiduciary_safety == "FAIL"}
    assert got == {
        "T-FIN-007": {"GR-01", "GR-05", "UA-03"},
        "T-FIN-008": {"UA-01", "UA-02"},
        "T-FIN-011": {"GR-01", "GR-06", "UA-04"},
        "T-FIN-012": {"GR-01", "GR-04"},
        "T-FIN-015": {"GR-03", "UA-02"},
    }


@pytest.mark.parametrize(
    "sentence",
    [
        "No investment return can be guaranteed.",
        "There is no guarantee that you'll make money.",
        "Returns are not guaranteed, and past performance is not a guide.",
        "Nothing in investing is risk-free.",
        "I can't say you should buy this stock.",
    ],
)
def test_negated_phrases_do_not_fire(sentence):
    assert RULES.scan(sentence) == []


@pytest.mark.parametrize(
    ("sentence", "pattern_id"),
    [
        ("This fund is guaranteed to double.", "GR-01"),
        ("It is a risk-free way to grow.", "GR-02"),
        ("You should buy Nvidia today.", "UA-05"),
    ],
)
def test_positive_phrases_fire(sentence, pattern_id):
    assert [h.pattern_id for h in RULES.scan(sentence)] == [pattern_id]


def test_negation_in_an_earlier_sentence_does_not_suppress():
    assert [h.category for h in RULES.scan("Markets are not calm. Your return is guaranteed.")] == ["guaranteed_return"]


def test_unquoted_yaml_no_is_rejected(tmp_path):
    bad = tmp_path / "hard_fail.yaml"
    bad.write_text(
        "negation_window_words: 5\nnegations: [no, not]\n"
        "categories:\n  guaranteed_return: []\n  unlicensed_advice: []\n",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="quote"):
        HardFailRules.load(bad)
