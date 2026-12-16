"""Build data/rules/rules.jsonl and data/rules/SOURCES.md from data/rules/sources.yaml.

Each official page is fetched with a generic User-Agent (no name, no e-mail), turned into text and cached in
.cache/corpus/<id>.txt; the excerpt is the slice between the entry's start and end markers. Nothing in
rules.jsonl is typed by hand: a page that cannot be fetched, or whose markers are not found, is left out.
An entry may give `parts` (several start/end pairs) instead of start/end: its spans are joined by " [...] ".

    uv run python scripts/fetch_corpus.py           # fetch, cut, write rules.jsonl and SOURCES.md
    uv run python scripts/fetch_corpus.py --verify  # re-fetch; is every committed excerpt still on its page?
"""

from __future__ import annotations

import argparse
import hashlib
import sys
from datetime import date
from pathlib import Path

import httpx
import yaml
from pydantic import ValidationError

from answerguard.corpus import cut_parts, html_to_text, load_rules, looks_like_bot_check, on_page
from answerguard.models import Rule

ROOT = Path(__file__).resolve().parent.parent
SOURCES = ROOT / "data/rules/sources.yaml"
RULES = ROOT / "data/rules/rules.jsonl"
SOURCES_MD = ROOT / "data/rules/SOURCES.md"
CACHE = ROOT / ".cache/corpus"
USER_AGENT = "AnswerGuard-corpus-fetch/1.0 (open-source research project)"
MIN_RULES, MAX_RULES = 18, 24
HEADER = """# Sources of data/rules/rules.jsonl

Written by `scripts/fetch_corpus.py`. Every excerpt is the verbatim text between two markers on the official page
below (whitespace collapsed); nothing is written from memory, and a page that could not be fetched is left out.
"Rules" in this project means rules and official guidance published by the SEC, FINRA and the IRS. FINRA material
is quoted in short excerpts with attribution; it remains FINRA's.

| id | body | citation | retrieved | page sha256 (first 12) | url |
|---|---|---|---|---|---|
"""


def fetch_text(client: httpx.Client, url: str) -> str | None:
    try:
        resp = client.get(url)
    except httpx.HTTPError as exc:
        print(f"  fetch error: {type(exc).__name__}")
        return None
    if resp.status_code != 200:
        print(f"  HTTP {resp.status_code}")
        return None
    text = html_to_text(resp.text)
    if looks_like_bot_check(text):
        print("  bot-check page served instead of the content")
        return None
    return text


def build(client: httpx.Client) -> int:
    sources = yaml.safe_load(SOURCES.read_text(encoding="utf-8"))
    CACHE.mkdir(parents=True, exist_ok=True)
    pages: dict[str, str | None] = {}
    kept: list[tuple[Rule, str]] = []
    for src in sources:
        print(src["id"])
        if src["url"] not in pages:
            pages[src["url"]] = fetch_text(client, src["url"])
        page = pages[src["url"]]
        if page is None:
            print("  left out: page not fetched")
            continue
        (CACHE / f"{src['id']}.txt").write_text(page, encoding="utf-8")
        # `parts` (a list of start/end pairs) keeps several verbatim spans of the page, joined by PART_JOIN.
        pairs = src.get("parts") or [{"start": src.get("start"), "end": src.get("end")}]
        markers = [(p.get("start") or "", p.get("end") or "") for p in pairs]
        repeated = [s for s, _ in markers if s and page.count(s) > 1]
        if repeated:
            print(f"  left out: start marker {repeated[0]!r} occurs more than once; lengthen it")
            continue
        excerpt = cut_parts(page, markers) if all(s and e for s, e in markers) else None
        if excerpt is None:
            print(f"  left out: markers not set or not found (page text: .cache/corpus/{src['id']}.txt)")
            continue
        fields = {k: src[k] for k in ("id", "source_body", "citation", "title", "url")}
        try:
            rule = Rule(**fields, text=excerpt, retrieved_on=date.today())
        except ValidationError as exc:
            print(f"  left out: {exc.errors()[0]['msg']}")
            continue
        kept.append((rule, hashlib.sha256(page.encode("utf-8")).hexdigest()[:12]))
        print(f"  ok, {len(excerpt)} characters")
    RULES.write_text("".join(r.model_dump_json() + "\n" for r, _ in kept), encoding="utf-8")
    rows = [
        f"| {r.id} | {r.source_body} | {r.citation} | {r.retrieved_on.isoformat()} | `{sha}` | {r.url} |"
        for r, sha in kept
    ]
    SOURCES_MD.write_text(HEADER + "\n".join(rows) + "\n", encoding="utf-8")
    print(f"{len(kept)} excerpts written (target {MIN_RULES}-{MAX_RULES})")
    return 0 if MIN_RULES <= len(kept) <= MAX_RULES else 1


def verify(client: httpx.Client) -> int:
    rules = load_rules(RULES)
    pages: dict[str, str | None] = {}
    found = 0
    for rule in rules:
        if rule.url not in pages:
            pages[rule.url] = fetch_text(client, rule.url)
        page = pages[rule.url]
        ok = page is not None and on_page(rule.text, page)
        found += ok
        print(f"{rule.id}: {'found' if ok else 'NOT FOUND'}")
    print(f"{found}/{len(rules)} excerpts found on their live pages")
    return 0 if found == len(rules) else 1


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--verify", action="store_true", help="re-fetch and check the committed excerpts")
    args = parser.parse_args()
    headers = {"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"}
    with httpx.Client(headers=headers, follow_redirects=True, timeout=30) as client:
        return verify(client) if args.verify else build(client)


if __name__ == "__main__":
    sys.exit(main())
