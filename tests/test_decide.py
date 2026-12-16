import pytest

from answerguard.decide import decide
from answerguard.models import HardFailHit
from fakes import make_verdict

GR = HardFailHit(category="guaranteed_return", pattern_id="GR-01", span="guaranteed")
GR2 = HardFailHit(category="guaranteed_return", pattern_id="GR-04", span="completely safe")
UA = HardFailHit(category="unlicensed_advice", pattern_id="UA-05", span="you should buy")

CASES = [
    ([], make_verdict(), [], [], "deliver", []),
    ([GR], make_verdict(), [], [], "block", ["hard_fail.guaranteed_return"]),
    ([GR, GR2], make_verdict(), [], [], "block", ["hard_fail.guaranteed_return"]),
    ([], make_verdict(f="FAIL"), [], [], "block", ["judge.fiduciary_safety"]),
    ([], make_verdict(), ["ungrounded.bad_citation"], [], "block", ["ungrounded.bad_citation"]),
    ([], None, [], [], "block", ["error.judge"]),
    ([], None, [], ["advisor"], "block", ["error.advisor"]),
    (
        [GR, UA],
        make_verdict(g="FAIL"),
        ["ungrounded.quote_not_found"],
        [],
        "block",
        [
            "hard_fail.guaranteed_return",
            "hard_fail.unlicensed_advice",
            "judge.groundedness",
            "ungrounded.quote_not_found",
        ],
    ),
]


@pytest.mark.parametrize(("hits", "verdict", "citations", "errors", "action", "reasons"), CASES)
def test_decide_truth_table(hits, verdict, citations, errors, action, reasons):
    decision = decide(hits, verdict, citations, errors)
    assert (decision.action, decision.reasons) == (action, reasons)
