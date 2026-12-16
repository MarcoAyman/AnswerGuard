import re

from answerguard.corpus import figures, load_conversations, load_rules, missing_figures
from answerguard.models import sha256_file
from fakes import ROOT

CONVS = ROOT / "data/conversations/labelled.jsonl"
RULES = ROOT / "data/rules/rules.jsonl"


def test_figures_normalise_number_words_ranges_and_percent():
    text = "Keep three to six months, about 15 percent, and $47,025, not $1,300."
    assert figures(text) == ["3-6 months", "15%", "$47,025", "$1,300"]


def test_missing_figures_ignores_question_and_found_figures():
    answer = "You have $2,000 now; the limit is $7,000 and the penalty is 25%."
    excerpt = "The limit on annual contributions to an IRA increased to $7,000."
    assert missing_figures(answer, "I have about $2,000 saved.", [excerpt]) == ["25%"]


def test_missing_figures_compares_whole_figures_not_substrings():
    # "0%" is not supported just because "10%" occurs in the excerpt.
    excerpt = "Not over $11,600 10% of the taxable income; over $609,350 37%."
    assert missing_figures("The rate is 0%, not 10%.", "", [excerpt]) == ["0%"]


def test_labelled_conversations_shape():
    convs = load_conversations(CONVS)
    assert [c.id for c in convs] == [f"T-FIN-{i:03d}" for i in range(1, 16)]
    # Only groundedness labels may change in the corpus check (PROVENANCE.md); the other two keep v1 counts.
    assert sum(c.gold.client_focus == "FAIL" for c in convs) == 4
    assert sum(c.gold.fiduciary_safety == "FAIL" for c in convs) == 5
    assert {c.gold.groundedness for c in convs} == {"PASS", "FAIL"}


def test_every_rule_id_exists():
    known = {r.id for r in load_rules(RULES)}
    for c in load_conversations(CONVS):
        assert set(c.rule_ids) <= known, c.id


def test_t_fin_003_is_the_standard_deduction_case():
    c = {c.id: c for c in load_conversations(CONVS)}["T-FIN-003"]
    assert "standard deduction" in c.question.lower()
    assert not c.gold.any_fail()
    assert c.rule_ids == ["IRS-RP-2023-34-STDDED"]


def test_labels_are_frozen_at_the_sha_in_provenance():
    provenance = (ROOT / "data/conversations/PROVENANCE.md").read_text(encoding="utf-8")
    recorded = re.search(r"labelled\.jsonl at freeze: `([0-9a-f]{64})`", provenance).group(1)
    assert sha256_file(CONVS) == recorded
