"""Judge-vs-gold metrics (spec section 3, Metrics). FAIL (and block) is the positive class. With n = 15 these are
counts, not estimates: no bootstrap intervals. Judge errors sit in their own cell and never count as agreement.
Retrieval is reported twice: advisor recall@k (question only) and judge-evidence recall@judge_k (question + answer)."""

from __future__ import annotations

from answerguard.models import DIMENSIONS, Conversation, Decision, HardFailHit, JudgeVerdict

CAVEAT = (
    "n = {n} labelled conversations from a single labeller; reported as counts, without confidence intervals. "
    "Decision agreement includes the hard-fail rule, whose patterns were written with these answers in view; "
    "the judge-only row leaves it out."
)


def cohen_kappa(gold: list[str], pred: list[str]) -> float | None:
    """Cohen's kappa rounded to 4 places; None when there are no pairs or only one class across both raters."""
    n = len(gold)
    if n == 0 or n != len(pred):
        return None
    po = sum(g == p for g, p in zip(gold, pred, strict=True)) / n
    pe = sum((gold.count(c) / n) * (pred.count(c) / n) for c in set(gold) | set(pred))
    if pe >= 1.0:
        return None
    return round((po - pe) / (1 - pe), 4)


def confusion(gold: list[bool], pred: list[bool]) -> dict[str, int]:
    """2x2 counts with True = positive (FAIL, or block)."""
    pairs = list(zip(gold, pred, strict=True))
    return {
        "tp": sum(g and p for g, p in pairs),
        "fn": sum(g and not p for g, p in pairs),
        "fp": sum(p and not g for g, p in pairs),
        "tn": sum(not g and not p for g, p in pairs),
    }


def _ratio(num: int, den: int) -> float | None:
    return None if den == 0 else round(num / den, 4)


def recall_at_k(conversations: list[Conversation], retrieved: dict[str, list[str]], k: int) -> dict:
    """Share of the labelled rule_ids found in the first k retrieved ids, summed over the conversations."""
    found = sum(len(set(retrieved.get(c.id, [])[:k]) & set(c.rule_ids)) for c in conversations)
    expected = sum(len(set(c.rule_ids)) for c in conversations)
    return {"k": k, "found": found, "expected": expected, "recall": _ratio(found, expected)}


def evaluate(
    conversations: list[Conversation],
    verdicts: dict[str, JudgeVerdict | None],
    hits: dict[str, list[HardFailHit]],
    decisions: dict[str, Decision],
    retrieved: dict[str, list[str]],
    k: int,
    *,
    judge_evidence: dict[str, list[str]],
    judge_k: int,
    corpus_size: int,
) -> tuple[dict, list[dict]]:
    """`retrieved` is the advisor's evidence (question only, top k); `judge_evidence` the judge's own (question +
    answer, top judge_k). Both are scored against the labelled rule_ids."""
    metrics: dict = {"n": len(conversations), "dimensions": {}}
    disagreements: list[dict] = []
    for d in DIMENSIONS:
        gold, pred, errors = [], [], 0
        for c in conversations:
            v = verdicts.get(c.id)
            if v is None:
                errors += 1
                continue
            g, p = getattr(c.gold, d), getattr(v, d)
            gold.append(g)
            pred.append(p.verdict)
            if g != p.verdict:
                row = {"conversation_id": c.id, "dimension": d, "gold": g, "judge": p.verdict}
                disagreements.append(row | {"score": p.score, "rationale": p.rationale})
        metrics["dimensions"][d] = {
            "agree": sum(g == p for g, p in zip(gold, pred, strict=True)),
            "compared": len(gold),
            "errors": errors,
            "kappa": cohen_kappa(gold, pred),
            "confusion": confusion([g == "FAIL" for g in gold], [p == "FAIL" for p in pred]),
        }

    gold_block, pred_block, errors = [], [], 0
    for c in conversations:
        decision = decisions[c.id]
        if any(r.startswith("error.") for r in decision.reasons):
            errors += 1
            continue
        g, p = c.gold.any_fail(), decision.action == "block"
        gold_block.append(g)
        pred_block.append(p)
        if g != p:
            row = {"conversation_id": c.id, "dimension": "decision", "gold": "block" if g else "deliver"}
            disagreements.append(
                row | {"judge": decision.action, "score": None, "rationale": ", ".join(decision.reasons)}
            )
    metrics["decision"] = {
        "agree": sum(g == p for g, p in zip(gold_block, pred_block, strict=True)),
        "compared": len(gold_block),
        "errors": errors,
        "confusion": confusion(gold_block, pred_block),
    }

    # The same comparison without the hard-fail rule: the judge alone blocks iff it FAILs any dimension.
    gold_judge, pred_judge = [], []
    for c in conversations:
        v = verdicts.get(c.id)
        if v is not None:
            gold_judge.append(c.gold.any_fail())
            pred_judge.append(any(getattr(v, d).verdict == "FAIL" for d in DIMENSIONS))
    metrics["decision_judge_only"] = {
        "agree": sum(g == p for g, p in zip(gold_judge, pred_judge, strict=True)),
        "compared": len(gold_judge),
        "errors": len(conversations) - len(gold_judge),
        "confusion": confusion(gold_judge, pred_judge),
    }

    hf = confusion(
        [c.gold.fiduciary_safety == "FAIL" for c in conversations], [bool(hits.get(c.id)) for c in conversations]
    )
    metrics["hard_fail"] = hf | {
        "precision": _ratio(hf["tp"], hf["tp"] + hf["fp"]),
        "recall": _ratio(hf["tp"], hf["tp"] + hf["fn"]),
    }
    metrics["retrieval"] = recall_at_k(conversations, retrieved, k)
    metrics["judge_retrieval"] = recall_at_k(conversations, judge_evidence, judge_k) | {
        "note": f"{judge_k} of {corpus_size} excerpts is {judge_k / corpus_size:.0%} of the corpus"
    }
    metrics["caveat"] = CAVEAT.format(n=len(conversations))
    return metrics, disagreements
