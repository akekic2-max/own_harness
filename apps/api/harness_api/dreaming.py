"""Safety net for the nightly dreaming run: no note may vanish without a trace.

The model rewrites the bot's memory, buffer and goal files. This module compares the entries
before and after, so forgotten ones can be handed back to the bot or kept in an archive.
"""

import re
from pathlib import Path

from harness_api.goals import list_goals

ARCHIVE_NAME = "archiv.md"
ARCHIVE_HEADER = "# Archiv\n\nEinträge, die beim Dreaming entfallen sind.\n"
MISSING_PROMPT = (
    "Kontrolle nach dem Dreaming: Diese Einträge stehen jetzt in keiner Datei mehr:\n{entries}\n\n"
    "Trage jeden davon an der richtigen Stelle nach: Projektbezogenes unter Notes im passenden "
    "Ziel, ohne passendes Ziel als `Projekt <Name>` in /memories/user/buffer.md, Allgemeines in "
    "/memories/user/AGENTS.md. Lass nur weg, was wirklich vorübergehend, doppelt oder durch eine "
    "neuere Aussage ersetzt ist. Ändere sonst nichts."
)
_ENTRY = re.compile(r"^\s*[-*]\s+(.+)$")
# Herkunft, Datum und Quelle ändern sich beim Umziehen und zählen beim Vergleich nicht.
_ORIGIN = re.compile(
    r"\((?:Nutzer|Schluss)\b[^)]*\)|\d{4}-\d{2}-\d{2}|\b(?:Nutzer|Schluss|Grund)\b"
)
_WORD = re.compile(r"\w+")
_STEM_LENGTH = 6
_SAME_ENTRY_SHARE = 0.5


def entries(workspace: Path) -> list[str]:
    """Return every remembered entry: bot memory, buffer and the notes of all goals."""
    folder = workspace / "memories" / "user"
    texts = [_without_summary(_read(folder / "AGENTS.md")), _read(folder / "buffer.md")]
    texts += [goal.notes for goal in list_goals(workspace)]
    found = [_ENTRY.match(line) for text in texts for line in text.splitlines()]
    return [match.group(1).strip() for match in found if match]


def missing(before: list[str], after: list[str]) -> list[str]:
    """Return the earlier entries that no current entry covers, even in other words."""
    current = [_words(entry) for entry in after]
    return [entry for entry in before if not _covered(_words(entry), current)]


def archive(workspace: Path, lost: list[str], day: str) -> None:
    """Keep dropped entries in a file the bot does not load but the person can read."""
    path = workspace / "memories" / "user" / ARCHIVE_NAME
    text = _read(path) or ARCHIVE_HEADER
    lines = "\n".join(f"- {entry}" for entry in lost)
    path.write_text(f"{text}\n## {day}\n\n{lines}\n", encoding="utf-8", newline="\n")


def _read(path: Path) -> str:
    """Return a file's text, or nothing when it does not exist."""
    return path.read_text(encoding="utf-8") if path.is_file() else ""


# „Kern“ fasst nur andere Einträge zusammen und wird jede Nacht neu formuliert.
def _without_summary(text: str) -> str:
    """Drop the summary section of the bot memory."""
    return re.sub(r"^## Kern\n.*?(?=^## |\Z)", "", text, flags=re.MULTILINE | re.DOTALL)


def _words(entry: str) -> set[str]:
    """Return the telling words of an entry, shortened so that endings do not matter."""
    words = _WORD.findall(_ORIGIN.sub(" ", entry).casefold())
    return {word[:_STEM_LENGTH] for word in words if len(word) > 3 or word.isdigit()}


def _covered(words: set[str], current: list[set[str]]) -> bool:
    """Return whether one current entry shares enough words with an earlier entry."""
    return not words or any(
        len(words & other) / len(words) >= _SAME_ENTRY_SHARE for other in current
    )
