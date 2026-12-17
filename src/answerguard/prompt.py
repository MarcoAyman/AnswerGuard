"""Prompt files: one system message and one user template per agent (prompts/<agent>.system.md and .user.md).
The system file holds the fixed text: role, rules or scoring anchors and the JSON reply shape. The user template
holds only the {{slots}} filled per call (excerpts, question and, for the judge, the answer). One sha covers both
files, and it is what the stage manifests record as prompt_sha."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

from answerguard.models import sha256_text


@dataclass(frozen=True)
class Prompt:
    system: str
    user: str

    @classmethod
    def load(cls, system: Path, user: Path) -> Prompt:
        return cls(system.read_text(encoding="utf-8"), user.read_text(encoding="utf-8"))

    @property
    def sha(self) -> str:
        """sha256 of the system text, a NUL byte and the user template: editing either file changes it."""
        return sha256_text(self.system + "\0" + self.user)

    def messages(self, **slots: str) -> list[dict[str, str]]:
        """[system, user], with each {{name}} in the user template replaced by slots[name]. All slots fill in one
        pass, so a value that contains "{{answer}}" (a client question, say) stays literal and is never filled."""
        user = re.sub(r"{{(\w+)}}", lambda m: slots.get(m[1], m[0]), self.user)
        return [{"role": "system", "content": self.system}, {"role": "user", "content": user}]
