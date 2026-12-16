import pytest

from answerguard.corpus import (
    PART_JOIN,
    cut_excerpt,
    cut_parts,
    html_to_text,
    load_rules,
    looks_like_bot_check,
    normalize,
    on_page,
)
from fakes import ROOT, make_rule


def test_html_to_text_drops_scripts_and_collapses_whitespace():
    html = (
        "<html><head><style>p {color: red}</style><script>var x = 1;</script></head>"
        "<body><p>Rule&nbsp;2111</p>\n\n<p>A &amp; B</p></body></html>"
    )
    assert html_to_text(html) == "Rule 2111 A & B"


def test_cut_excerpt_found_and_missing():
    page = "Intro. The limit is $7,000, up from $6,500. Footer."
    assert cut_excerpt(page, "The limit is", "up from $6,500.") == "The limit is $7,000, up from $6,500."
    assert cut_excerpt(page, "Not on page", "Footer.") is None
    assert cut_excerpt(page, "The limit is", "Not on page") is None


def test_cut_parts_joins_verbatim_pieces_and_each_piece_is_checked_on_the_page():
    page = "Rates vary, some gain is taxed at 0% . In 2025 the 0% band ends at $48,350. However, 20% applies above it."
    excerpt = cut_parts(page, [("Rates vary", "taxed at 0% ."), ("However, 20%", "above it.")])
    assert excerpt == "Rates vary, some gain is taxed at 0% ." + PART_JOIN + "However, 20% applies above it."
    assert on_page(excerpt, page) and not on_page(excerpt.replace("20%", "25%"), page)
    assert cut_parts(page, [("Rates vary", "taxed at 0% ."), ("Not on page", "above it.")]) is None


def test_normalize_quotes_hyphens_and_spacing():
    assert normalize("You’ll  see the catch‑up rule (§1(h)) .") == "you'll see the catch-up rule (§1(h))."


def test_bot_check_pages_are_recognised():
    assert looks_like_bot_check("Request Access. Due to aggressive automated scraping of FederalRegister.gov ...")
    assert not looks_like_bot_check("The contribution limit for employees who participate in 401(k) plans is $23,000.")


def test_load_rules_rejects_duplicate_ids(tmp_path):
    line = make_rule().model_dump_json()
    path = tmp_path / "rules.jsonl"
    path.write_text(line + "\n" + line + "\n", encoding="utf-8")
    with pytest.raises(ValueError, match="duplicate"):
        load_rules(path)


def test_committed_corpus_shape():
    rules = load_rules(ROOT / "data/rules/rules.jsonl")
    assert 18 <= len(rules) <= 24
    assert {r.source_body for r in rules} == {"SEC", "FINRA", "IRS"}
    sources_md = (ROOT / "data/rules/SOURCES.md").read_text(encoding="utf-8")
    assert all(f"| {r.id} |" in sources_md for r in rules)


def test_topic_409_rates_holds_only_the_rate_sentences():
    # Corpus correction 2026-12-16 (PROVENANCE.md): the living Topic 409 page carries current-year dollar
    # thresholds; the 2024 thresholds come only from IRS-RP-2023-34-CAPGAINS.
    rule = {r.id: r for r in load_rules(ROOT / "data/rules/rules.jsonl")}["IRS-TOPIC-409-RATES"]
    assert all(rate in rule.text for rate in ("0%", "15%", "20%"))
    assert "$" not in rule.text and "2025" not in rule.text
