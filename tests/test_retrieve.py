from answerguard.retrieve import BM25, tokens
from fakes import make_rule

RULES = [
    make_rule("IRS-WASH", "A wash sale occurs when you sell stock at a loss and buy identical stock within 30 days."),
    make_rule("IRS-STD", "For 2024 the standard deduction for unmarried individuals is $14,600 per return."),
    make_rule("IRS-LIMIT", "The contribution limit for employees who participate in 401(k) plans is $23,000 for 2024."),
]


def test_tokens_lowercase_and_drop_stopwords():
    assert tokens("What is the 401(k) limit for 2024?") == ["401", "k", "limit", "2024"]


def test_relevant_rule_ranks_first():
    top = BM25(RULES).top("Is selling at a loss a wash sale?", k=5)
    assert top[0][0].id == "IRS-WASH" and top[0][1] > 0


def test_rarer_term_outweighs_common_term():
    rules = [
        make_rule("IRS-A", "ira contribution rules apply to every ira owner in this example text."),
        make_rule("IRS-B", "roth ira conversions follow separate rules in this example text here."),
        make_rule("IRS-C", "ira deduction phase-out ranges are listed in this example text here."),
    ]
    assert BM25(rules).top("roth ira", k=3)[0][0].id == "IRS-B"


def test_no_overlap_returns_nothing():
    assert BM25(RULES).top("bitcoin custody", k=5) == []


def test_k_limit_and_id_tiebreak():
    same = "The standard deduction for unmarried individuals is $14,600 for tax year 2024."
    rules = [make_rule("IRS-Z", same), make_rule("IRS-A", same), make_rule("IRS-M", same)]
    assert [r.id for r, _ in BM25(rules).top("standard deduction", k=2)] == ["IRS-A", "IRS-M"]
