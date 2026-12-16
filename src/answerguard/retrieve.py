"""Okapi BM25 over the excerpts (k1 = 1.5, b = 0.75), pure Python. Ties break on rule id; zero scores are dropped."""

from __future__ import annotations

import math
import re
from collections import Counter

from answerguard.models import Rule

_STOP = frozenset(
    "a an and are as at be by can do does for from has have how i if in is it its my of on or so that the this to "
    "was what when where which who will with you your".split()
)


def tokens(text: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9]+", text.lower()) if t not in _STOP]


class BM25:
    def __init__(self, rules: list[Rule], k1: float = 1.5, b: float = 0.75) -> None:
        self.rules, self.k1, self.b = rules, k1, b
        self.docs = [Counter(tokens(f"{r.title} {r.citation} {r.text}")) for r in rules]
        self.lengths = [sum(d.values()) for d in self.docs]
        self.avgdl = sum(self.lengths) / len(self.lengths) if rules else 0.0
        df = Counter(term for doc in self.docs for term in doc)
        n = len(rules)
        self.idf = {t: math.log(1 + (n - f + 0.5) / (f + 0.5)) for t, f in df.items()}

    def score(self, query: str, i: int) -> float:
        doc, length = self.docs[i], self.lengths[i]
        total = 0.0
        for term in set(tokens(query)):
            tf = doc.get(term, 0)
            if tf:
                norm = self.k1 * (1 - self.b + self.b * length / self.avgdl)
                total += self.idf[term] * tf * (self.k1 + 1) / (tf + norm)
        return total

    def top(self, query: str, k: int) -> list[tuple[Rule, float]]:
        scored = [(rule, round(self.score(query, i), 4)) for i, rule in enumerate(self.rules)]
        hits = sorted((x for x in scored if x[1] > 0), key=lambda x: (-x[1], x[0].id))
        return hits[:k]
