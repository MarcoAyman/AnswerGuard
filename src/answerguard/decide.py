"""Deliver-or-block (spec section 3, Decide). BLOCK on any hard-fail hit, any judge FAIL, any citation failure
or any error; otherwise DELIVER. Fails closed: no verdict and no recorded error still blocks as error.judge."""

from __future__ import annotations

from answerguard.models import DIMENSIONS, Decision, HardFailHit, JudgeVerdict


def decide(
    hits: list[HardFailHit], verdict: JudgeVerdict | None, citation_reasons: list[str], errors: list[str]
) -> Decision:
    reasons = [f"hard_fail.{category}" for category in dict.fromkeys(h.category for h in hits)]
    if verdict is not None:
        reasons += [f"judge.{d}" for d in DIMENSIONS if getattr(verdict, d).verdict == "FAIL"]
    elif not errors:
        errors = ["judge"]
    reasons += citation_reasons
    reasons += [f"error.{e}" for e in dict.fromkeys(errors)]
    return Decision(action="block" if reasons else "deliver", reasons=reasons)
