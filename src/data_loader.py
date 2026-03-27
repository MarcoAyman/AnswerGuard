"""
src/data_loader.py
==================
Loads and validates data files from disk.
Returns typed objects only — no raw dicts escape this module.
"""
from __future__ import annotations

import json
from pathlib import Path

from config import KB_PATH, TRANSCRIPTS_PATH
from src.models import KBEntry, Transcript


def load_kb() -> list[KBEntry]:
    raw = json.loads(Path(KB_PATH).read_text(encoding="utf-8"))
    return [KBEntry(**e) for e in raw]


def load_transcripts() -> list[Transcript]:
    raw = json.loads(Path(TRANSCRIPTS_PATH).read_text(encoding="utf-8"))
    return [Transcript(**t) for t in raw]


def load_transcript_by_id(transcript_id: str) -> Transcript:
    transcripts = load_transcripts()
    match = next((t for t in transcripts if t.transcript_id == transcript_id), None)
    if not match:
        available = [t.transcript_id for t in transcripts]
        raise ValueError(
            f"Transcript '{transcript_id}' not found.\nAvailable: {available}"
        )
    return match
