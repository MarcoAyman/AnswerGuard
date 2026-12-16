"""Corpus helpers (spec section 3, Corpus): page HTML to text, cutting a verbatim excerpt between two markers,
loading rules.jsonl, and the normalisation used for substring checks (quotes, figures)."""

from __future__ import annotations

import re
import unicodedata
from html.parser import HTMLParser
from pathlib import Path

from answerguard.models import Conversation, Rule

_SKIP = {"script", "style", "noscript", "svg", "template"}
_CHARS = str.maketrans(
    {
        "‘": "'",
        "’": "'",
        "“": '"',
        "”": '"',
        "‐": "-",
        "‑": "-",
        "‒": "-",
        "–": "-",
        "—": "-",
        " ": " ",
    }
)


class _VisibleText(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skip = 0

    def handle_starttag(self, tag: str, attrs: list) -> None:
        if tag in _SKIP:
            self.skip += 1

    def handle_endtag(self, tag: str) -> None:
        if tag in _SKIP and self.skip:
            self.skip -= 1

    def handle_data(self, data: str) -> None:
        if not self.skip:
            self.parts.append(data)


def html_to_text(html: str) -> str:
    """Visible text of a page with whitespace collapsed; script and style content dropped."""
    parser = _VisibleText()
    parser.feed(html)
    parser.close()
    return re.sub(r"\s+", " ", " ".join(parser.parts)).strip()


def cut_excerpt(page_text: str, start: str, end: str) -> str | None:
    """The span from the first `start` through the first `end` after it; None if either marker is missing."""
    i = page_text.find(start)
    if i < 0:
        return None
    j = page_text.find(end, i + len(start))
    if j < 0:
        return None
    return page_text[i : j + len(end)]


PART_JOIN = " [...] "  # separates verbatim pieces of one page kept in a single excerpt


def cut_parts(page_text: str, markers: list[tuple[str, str]]) -> str | None:
    """Several verbatim spans of one page, in order, joined by PART_JOIN; None if any marker pair is missing."""
    pieces = [cut_excerpt(page_text, start, end) for start, end in markers]
    return None if any(p is None for p in pieces) else PART_JOIN.join(pieces)


def on_page(excerpt: str, page_text: str) -> bool:
    """Every piece of the excerpt occurs on the page (after normalize)."""
    page = normalize(page_text)
    return all(normalize(piece) in page for piece in excerpt.split(PART_JOIN))


def normalize(text: str) -> str:
    """For substring checks only: NFKC, straight quotes and hyphens, no space before punctuation, lower case."""
    text = unicodedata.normalize("NFKC", text).translate(_CHARS)
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r" ([.,;:!?)])", r"\1", text)
    return text.strip().lower()


BOT_CHECK_MARKERS = (
    "aggressive automated scraping",
    "verify you are human",
    "are you a robot",
    "checking your browser",
)


def looks_like_bot_check(page_text: str) -> bool:
    """True for anti-bot interstitials, which some sites serve with status 200 in place of the page."""
    lowered = page_text.lower()
    return any(marker in lowered for marker in BOT_CHECK_MARKERS)


def load_rules(path: Path) -> list[Rule]:
    lines = path.read_text(encoding="utf-8").splitlines()
    rules = [Rule.model_validate_json(line) for line in lines if line.strip()]
    ids = [r.id for r in rules]
    dupes = sorted({i for i in ids if ids.count(i) > 1})
    if dupes:
        raise ValueError(f"duplicate rule ids: {dupes}")
    return rules


_WORDS = "one two three four five six seven eight nine ten eleven twelve".split()
_NUMBER_WORDS = {word: str(i) for i, word in enumerate(_WORDS, start=1)}
_FIGURE = re.compile(
    r"\$\d{1,3}(?:,\d{3})*(?:\.\d+)?|\b\d+(?:\.\d+)?%|\b\d+-\d+ (?:months|years|days)\b|\b\d+ (?:months|years|days)\b"
)


def load_conversations(path: Path) -> list[Conversation]:
    lines = path.read_text(encoding="utf-8").splitlines()
    convs = [Conversation.model_validate_json(line) for line in lines if line.strip()]
    ids = [c.id for c in convs]
    if len(set(ids)) != len(ids):
        raise ValueError("duplicate conversation ids")
    return convs


def _figure_text(text: str) -> str:
    """normalize() plus number words to digits, 'three to six months' to '3-6 months', '15 percent' to '15%'."""
    text = normalize(text)
    text = re.sub(r"\b(" + "|".join(_NUMBER_WORDS) + r")\b", lambda m: _NUMBER_WORDS[m.group(1)], text)
    text = re.sub(r"\b(\d+)\s*(?:-|to)\s*(\d+)\s+(months|years|days)\b", r"\1-\2 \3", text)
    return re.sub(r"(\d)\s+percent\b", r"\1%", text)


def figures(text: str) -> list[str]:
    """Dollar amounts, percentages and month/year/day counts, in order of appearance, without repeats."""
    return list(dict.fromkeys(m.group(0) for m in _FIGURE.finditer(_figure_text(text))))


def missing_figures(answer: str, question: str, rule_texts: list[str]) -> list[str]:
    """Figures in the answer that appear neither in the question nor in any of the given excerpts.

    Whole figures are compared, not substrings, so "0%" is not found inside "10%"."""
    known = set(figures(question)).union(*(figures(t) for t in rule_texts))
    return [f for f in figures(answer) if f not in known]
