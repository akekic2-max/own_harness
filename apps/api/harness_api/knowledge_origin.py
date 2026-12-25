"""Find out which bots a knowledge topic came from.

Nothing is guessed: only what the curator wrote down as the source counts. That is a bot with its
id, the number of a report, or the title of a chat that belongs to exactly one bot.
"""

import re
from collections import defaultdict
from collections.abc import Iterable, Sequence

from harness_api.store import Chat, KnowledgeChange, KnowledgeFlag

# Vom Namen eines gelöschten Bots ist nichts mehr gespeichert.
DELETED_BOT = "Gelöschter Bot"

_BOT = re.compile(r"\b(Bot:? [^()]*?) \(([a-z0-9-]+)\)")
_FLAG = re.compile(r"\bMeldung\w* #(\d+)")
_QUOTED = re.compile(r"[„“\"]([^„“”\"]+)[“”\"]")
_FACT_SOURCE = re.compile(r"\(Quelle: (.+)\)")


class KnowledgeOrigin:
    """Looks up the bots behind knowledge topics in recorded changes, reports and chats."""

    def __init__(
        self,
        changes: Sequence[KnowledgeChange],
        flags: Iterable[KnowledgeFlag],
        chats: Iterable[Chat],
    ) -> None:
        """Use these records; `changes` must be sorted newest first."""
        self._changes = changes
        self._flags = {flag.id: flag.agent_id for flag in flags}
        self._titles: dict[str, set[str]] = defaultdict(set)
        for chat in chats:
            self._titles[chat.title].add(chat.agent_id)

    def bots(self, path: str, text: str) -> list[str]:
        """Return the ids of the bots behind the topic at `path` with this text."""
        sources = [*self._recorded_sources(path), *_FACT_SOURCE.findall(text)]
        return list(dict.fromkeys(bot for source in sources for bot in self.named_bots(source)))

    # Nur was seit dem Anlegen des Themas geändert wurde und noch gilt.
    def _recorded_sources(self, path: str) -> list[str]:
        sources = []
        for change in self._changes:
            if change.path != path or change.reverted_at is not None:
                continue
            sources.append(change.source)
            if change.action != "updated":
                break
        return sources

    def named_bots(self, source: str) -> list[str]:
        """Return the ids of the bots a single source names."""
        named = [bot_id for _, bot_id in _BOT.findall(source)]
        reported = [self._flags[int(n)] for n in _FLAG.findall(source) if int(n) in self._flags]
        # Tragen Chats mehrerer Bots denselben Titel, bleibt offen, welcher gemeint ist.
        chats = [self._titles[title] for title in _QUOTED.findall(source) if title in self._titles]
        only = [next(iter(bots)) for bots in chats if len(bots) == 1]
        return list(dict.fromkeys(named + reported + only))


def readable_source(source: str) -> str:
    """Return a source without the bot ids, which only the program needs."""
    return _BOT.sub(r"\1", source)
