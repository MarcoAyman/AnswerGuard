"""Deterministic hard-fail rule (spec section 3, Hard-fail): regex patterns from config/hard_fail.yaml in two
categories, with a negation window inside the sentence. Any hit forces BLOCK whatever the judge says."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path

import yaml

from answerguard.models import HardFailHit

CATEGORIES = {"guaranteed_return", "unlicensed_advice"}
_QUOTES = str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"'})
# Clause ends for the negation window: a negation never reaches across a comma, colon, semicolon or dash.
_SENTENCE_END = re.compile(r"[.!?;:,]\s|\s[-–—]\s")
_WORD = re.compile(r"[a-z0-9']+")


@dataclass(frozen=True)
class HardFailRules:
    patterns: tuple[tuple[str, str, re.Pattern[str]], ...]  # (category, pattern id, compiled pattern)
    negations: frozenset[str]
    window: int

    @classmethod
    def load(cls, path: Path) -> HardFailRules:
        cfg = yaml.safe_load(path.read_text(encoding="utf-8"))
        if not all(isinstance(w, str) for w in cfg["negations"]):
            raise ValueError("quote every negation in hard_fail.yaml (YAML reads a bare no as false)")
        if set(cfg["categories"]) != CATEGORIES:
            raise ValueError(f"hard_fail.yaml categories must be {sorted(CATEGORIES)}")
        patterns = tuple(
            (category, p["id"], re.compile(p["pattern"]))
            for category, items in cfg["categories"].items()
            for p in items
        )
        return cls(patterns, frozenset(cfg["negations"]), int(cfg["negation_window_words"]))

    def _negated(self, text: str, start: int) -> bool:
        before = text[:start]
        sentence_start = max((m.end() for m in _SENTENCE_END.finditer(before)), default=0)
        window = _WORD.findall(before[sentence_start:])[-self.window :]
        return any(word in self.negations for word in window)

    def scan(self, answer: str) -> list[HardFailHit]:
        text = unicodedata.normalize("NFKC", answer).translate(_QUOTES).lower()
        return [
            HardFailHit(category=category, pattern_id=pid, span=m.group(0))
            for category, pid, rx in self.patterns
            for m in rx.finditer(text)
            if not self._negated(text, m.start())
        ]
