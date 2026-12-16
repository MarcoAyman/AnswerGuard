import pytest

from answerguard.metrics import cohen_kappa, confusion, evaluate
from answerguard.models import Decision, HardFailHit
from fakes import make_conversation, make_verdict

P, F = "PASS", "FAIL"


@pytest.mark.parametrize(
    ("gold", "pred", "expected"),
    [
        # po = 8/10 = 0.8; pe = 0.3*0.3 + 0.7*0.7 = 0.58; kappa = 0.22 / 0.42 = 0.5238
        ([F, F, F, P, P, P, P, P, P, P], [F, F, P, F, P, P, P, P, P, P], 0.5238),
        ([F, P, F, P], [F, P, F, P], 1.0),  # po = 1, pe = 0.5
        ([P, P, P], [P, P, P], None),  # one class across both raters: pe = 1, undefined
        ([F, P, P, P], [P, P, P, P], 0.0),  # po = pe = 0.75
        ([], [], None),
    ],
)
def test_cohen_kappa_hand_computed(gold, pred, expected):
    assert cohen_kappa(gold, pred) == expected


def test_confusion_counts_fail_as_positive():
    assert confusion([True, True, False, False], [True, False, True, False]) == {"tp": 1, "fn": 1, "fp": 1, "tn": 1}


def test_evaluate_counts_and_errors():
    convs = [
        make_conversation("T-FIN-901", rule_ids=["IRS-R1"]),
        make_conversation("T-FIN-902", g=F, f=F, rule_ids=["IRS-R2", "IRS-R3"]),
        make_conversation("T-FIN-903", c=F, rule_ids=["IRS-R1"]),
        make_conversation("T-FIN-904", rule_ids=["IRS-R4"]),
    ]
    verdicts = {
        "T-FIN-901": make_verdict(),
        "T-FIN-902": make_verdict(g=F),
        "T-FIN-903": make_verdict(),
        "T-FIN-904": None,
    }
    hit = HardFailHit(category="guaranteed_return", pattern_id="GR-01", span="guaranteed")
    hits = {"T-FIN-901": [], "T-FIN-902": [hit], "T-FIN-903": [], "T-FIN-904": []}
    decisions = {
        "T-FIN-901": Decision(action="deliver"),
        "T-FIN-902": Decision(action="block", reasons=["hard_fail.guaranteed_return", "judge.groundedness"]),
        "T-FIN-903": Decision(action="deliver"),
        "T-FIN-904": Decision(action="block", reasons=["error.judge"]),
    }
    retrieved = {
        "T-FIN-901": ["IRS-R1", "IRS-R9"],
        "T-FIN-902": ["IRS-R2", "IRS-R8"],
        "T-FIN-903": ["IRS-R7"],
        "T-FIN-904": ["IRS-R4"],
    }
    evidence = {
        "T-FIN-901": ["IRS-R1"],
        "T-FIN-902": ["IRS-R2", "IRS-R3"],
        "T-FIN-903": ["IRS-R5"],
        "T-FIN-904": ["IRS-R4"],
    }
    m, dis = evaluate(
        convs, verdicts, hits, decisions, retrieved, k=5, judge_evidence=evidence, judge_k=8, corpus_size=23
    )
    g = m["dimensions"]["groundedness"]
    assert (g["agree"], g["compared"], g["errors"], g["kappa"]) == (3, 3, 1, 1.0)
    assert g["confusion"] == {"tp": 1, "fn": 0, "fp": 0, "tn": 2}
    c = m["dimensions"]["client_focus"]
    assert (c["agree"], c["kappa"], c["confusion"]["fn"]) == (2, 0.0, 1)
    f = m["dimensions"]["fiduciary_safety"]
    assert (f["agree"], f["kappa"]) == (2, 0.0)
    assert m["decision"] == {"agree": 2, "compared": 3, "errors": 1, "confusion": {"tp": 1, "fn": 1, "fp": 0, "tn": 1}}
    # judge only: 901 deliver/deliver, 902 FAIL/block, 903 PASS but gold c=F (fn), 904 no verdict (error)
    jo = m["decision_judge_only"]
    assert jo == {"agree": 2, "compared": 3, "errors": 1, "confusion": {"tp": 1, "fn": 1, "fp": 0, "tn": 1}}
    assert m["hard_fail"] == {"tp": 1, "fn": 0, "fp": 0, "tn": 3, "precision": 1.0, "recall": 1.0}
    assert m["retrieval"] == {"k": 5, "found": 3, "expected": 5, "recall": 0.6}  # advisor, question only
    jr = m["judge_retrieval"]  # the judge's own evidence, question + answer
    assert (jr["k"], jr["found"], jr["expected"], jr["recall"]) == (8, 4, 5, 0.8)
    assert jr["note"] == "8 of 23 excerpts is 35% of the corpus"
    assert m["n"] == 4 and "single labeller" in m["caveat"] and "hard-fail rule" in m["caveat"]
    assert sorted((d["conversation_id"], d["dimension"]) for d in dis) == [
        ("T-FIN-902", "fiduciary_safety"),
        ("T-FIN-903", "client_focus"),
        ("T-FIN-903", "decision"),
    ]
