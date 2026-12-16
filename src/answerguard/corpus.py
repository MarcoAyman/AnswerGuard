"""Corpus helpers (spec section 3, Corpus): page HTML to text, cutting a verbatim excerpt between two markers,
loading rules.jsonl, and the normalisation used for substring checks (quotes, figures)."""

from __future__ import annotations

import re
import unicodedata
from html.parser import HTMLParser
from pathlib import Path

from answerguard.models import Rule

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
