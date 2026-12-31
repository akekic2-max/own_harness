"""Dreaming: every night the bot sorts its notes into its memory and its goals.

The model rewrites the bot's memory, buffers and goal files. Afterwards the code looks for notes
that vanished and project facts left in the general memory, so the bot can correct both.
"""

import re
from collections.abc import Sequence
from pathlib import Path

from harness_api import goals as goals_module
from harness_api.buffers import has_notes, project_buffers, project_notes, reset_project_buffer
from harness_api.goal_book import GoalBook
from harness_api.goals import Goal
from harness_api.routine_task import Ask, NothingToDoError, RoutineTask
from harness_api.store import Routine, Store

DREAMING_NAME = "Dreaming"
DREAMING_KIND = "dreaming"
EMPTY_BUFFER_MESSAGE = "Keine neuen Notizen – nichts zu verdichten."
DREAMING_PROMPT = (
    "Routine Dreaming: Nutze jetzt den Skill dreaming. Verdichte /memories/user/buffer.md in "
    "/memories/user/AGENTS.md, pflege jeden Projekt-Buffer unter /memories/user/projects/ in das "
    "passende Ziel /ziele/<slug>/ziel.md ein und verschiebe Projektbezogenes aus AGENTS.md "
    "dorthin. Arbeite selbstständig ohne Rückfragen; es liest niemand mit."
)
ARCHIVE_NAME = "archiv.md"
ARCHIVE_HEADER = "# Archiv\n\nEinträge, die beim Dreaming entfallen sind.\n"
MISSING_PROMPT = (
    "\n\nDiese Einträge fehlen noch im Ziel oder in AGENTS.md:\n{entries}\n\n"
    "Die Projekt-Buffer der Ziele zählen nicht, sie werden gleich automatisch geleert. "
    "Trage jeden davon an der richtigen Stelle nach: Projektbezogenes unter Notes im passenden "
    "Ziel, ohne passendes Ziel in /memories/user/projects/<name>.md, Allgemeines in "
    "/memories/user/AGENTS.md. Lass nur weg, was wirklich vorübergehend, doppelt oder durch eine "
    "neuere Aussage ersetzt ist."
)
MISPLACED_PROMPT = (
    "\n\nDiese Zeilen in /memories/user/AGENTS.md nennen ein Projekt:\n{entries}\n\n"
    "Verschiebe jede Aussage über ein Projekt in Notes des passenden Ziels, erst dort eintragen, "
    "dann in AGENTS.md entfernen. Auch dauerhafte Vorgaben für ein Projekt gehören ins Ziel. Der "
    "Kern nennt keine Projekte. Nur was für alle Projekte gilt, bleibt stehen."
)
_ENTRY = re.compile(r"^\s*[-*]\s+(.+)$")
# Herkunft, Datum und Quelle ändern sich beim Umziehen und zählen beim Vergleich nicht.
_ORIGIN = re.compile(
    r"\((?:Nutzer|Schluss)\b[^)]*\)|\d{4}-\d{2}-\d{2}|\b(?:Nutzer|Schluss|Grund)\b"
)
_WORD = re.compile(r"\w+")
_STEM_LENGTH = 6
_NAME_LENGTH = 5
_SAME_ENTRY_SHARE = 0.5


# Das nächtliche Sortieren. Die Routinen starten es nur und kennen die einzelnen Schritte nicht.
class Dreaming(RoutineTask):
    """Sort the notes and make sure that none of them gets lost."""

    def __init__(self, store: Store, goals: GoalBook) -> None:
        """Keep the store, which remembers the last successful run, and the goals to work into."""
        self.store = store
        self.goals = goals

    # Der nächtliche Lauf kostet einen Modellaufruf und startet deshalb nur, wenn es etwas zu tun
    # gibt. Ein geänderter Auftrag gilt auch für das vorhandene Gedächtnis: einmal neu sortieren.
    def message(self, routine: Routine, workspace: Path) -> str:
        """Return the task; skip unless notes are new, the last run failed or the task changed."""
        changed = routine.prompt != DREAMING_PROMPT
        if not (has_notes(workspace) or routine.last_status == "error" or changed):
            raise NothingToDoError(EMPTY_BUFFER_MESSAGE)
        return DREAMING_PROMPT

    # Das Modell übersieht gelegentlich einen Eintrag oder lässt Projektbezogenes in AGENTS.md. Es
    # bekommt beides einmal zurück; was es dann bewusst weglässt, bleibt im Archiv nachlesbar.
    async def run(
        self, routine: Routine, workspace: Path, message: str, ask: Ask
    ) -> tuple[str, str | None]:
        """Let the bot sort and correct once, then archive what is missing and empty the buffers."""

        # Der Bot ändert die Ziele während des Laufs. Deshalb wird jedes Mal neu gelesen. Ziele, die
        # ein anderer Bot schreibt, zählen nicht: Ihr Buffer bleibt sonst leer, obwohl die Notizen
        # nirgends angekommen sind.
        def goals() -> list[Goal]:
            return self.goals.led_by(routine.agent_id)

        before = entries(workspace, goals())
        answer, error = await ask(message)
        lost = missing(before, kept_texts(workspace, goals()))
        correction = follow_up(lost, project_mentions(workspace, goals()))
        remembered = [*before, *entries(workspace, goals())]
        if correction and not error:
            _, error = await ask(correction)
        kept = kept_texts(workspace, goals())
        # Nach einem Fehler bleiben die Buffer stehen und kommen beim nächsten Lauf wieder dran.
        if error:
            kept += entries(workspace, goals())
        dropped = missing(remembered, kept)
        if dropped:
            archive(workspace, list(dict.fromkeys(dropped)), goals_module.today())
        if error:
            return answer, error
        clear_goal_buffers(workspace, goals(), before, goals_module.today())
        # Erst nach einem gelungenen Lauf gilt der neue Auftrag als erledigt.
        if message != routine.prompt:
            self.store.update_routine(routine.id, prompt=message)
        return answer, None


def entries(workspace: Path, goals: list[Goal], skip: Sequence[Path] = ()) -> list[str]:
    """Return every remembered entry: bot memory, all buffers and the notes of all goals."""
    folder = workspace / "memories" / "user"
    texts = [_without_summary(_read(folder / "AGENTS.md")), _read(folder / "buffer.md")]
    texts += [_read(path) for path in project_buffers(workspace) if path not in skip]
    texts += [goal.notes for goal in goals]
    found = [_ENTRY.match(line) for text in texts for line in text.splitlines()]
    return [match.group(1).strip() for match in found if match]


# Ein erledigter Schritt aus dem Projekt-Buffer steht danach oft nur noch im Stand des Ziels. Der
# Buffer eines Ziels zählt nicht, weil der Code ihn nach dem Lauf leert.
def kept_texts(workspace: Path, goals: list[Goal]) -> list[str]:
    """Return everything that remains after the run, including the state of the goals."""
    states = [text for goal in goals for text in (goal.current_state, goal.next_step)]
    return [*entries(workspace, goals, skip=goal_buffers(workspace, goals)), *states]


def goal_buffers(workspace: Path, goals: list[Goal]) -> list[Path]:
    """Return the project buffers that belong to an existing goal."""
    slugs = {goal.slug for goal in goals}
    return [path for path in project_buffers(workspace) if path.stem in slugs]


# Kam während des Laufs etwas Neues dazu, bleibt es für morgen stehen. Hat der Bot eine alte Notiz
# nur umgestellt, enthält ein bekannter Text schon alle ihre Wörter; dann kann sie weg.
def clear_goal_buffers(workspace: Path, goals: list[Goal], before: list[str], day: str) -> None:
    """Empty the buffers of all goals after their notes were worked in."""
    known = [*before, *kept_texts(workspace, goals)]
    known_words = [_all_words(text) for text in known]
    for path in goal_buffers(workspace, goals):
        left = [
            note
            for note in project_notes(path)
            if note not in known and not any(_all_words(note) <= words for words in known_words)
        ]
        reset_project_buffer(path, left, day)


def missing(before: list[str], after: list[str]) -> list[str]:
    """Return the earlier entries that no current entry covers, even in other words."""
    current = [_words(entry) for entry in after]
    return [entry for entry in before if not _covered(_words(entry), current)]


# Ob eine Zeile wirklich projektbezogen ist, entscheidet der Bot. Der Code findet nur Kandidaten.
def project_mentions(workspace: Path, goals: list[Goal]) -> list[str]:
    """Return the lines of the bot's general memory that name one of its projects."""
    names = [goal.title for goal in goals]
    names += [path.stem for path in project_buffers(workspace)]
    name_words = _long_words(" ".join(names))
    memory = _read(workspace / "memories" / "user" / "AGENTS.md")
    found = [_ENTRY.match(line) for line in memory.splitlines()]
    return [
        match.group(1).strip()
        for match in found
        if match and _shares_name(_long_words(match.group(1)), name_words)
    ]


def follow_up(lost: list[str], misplaced: list[str]) -> str:
    """Return the task that lets the bot correct its dreaming run, or nothing to correct."""
    parts = [(MISSING_PROMPT, lost), (MISPLACED_PROMPT, misplaced)]
    listed = [
        prompt.format(entries="\n".join(f"- {entry}" for entry in found))
        for prompt, found in parts
        if found
    ]
    return (
        f"Kontrolle nach dem Dreaming:{''.join(listed)}\n\nÄndere sonst nichts." if listed else ""
    )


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


def _long_words(text: str) -> set[str]:
    """Return the words of a text that are long enough to be part of a project name."""
    return {word for word in re.findall(r"[^\W_]+", text.casefold()) if len(word) >= _NAME_LENGTH}


# „Newsletter“ soll auch das Projekt „Monatsnewsletter“ treffen und umgekehrt.
def _shares_name(words: set[str], names: set[str]) -> bool:
    """Return whether a word and a project name contain each other."""
    return any(word in name or name in word for word in words for name in names)


# „immer“ und „nie“ oder „Rot“ und „Blau“ machen den Unterschied: Vor dem Löschen zählt jedes Wort.
def _all_words(entry: str) -> set[str]:
    """Return every word of an entry without its date, source and origin."""
    note = entry.split(" | ", 4)[-1]
    return set(_WORD.findall(_ORIGIN.sub(" ", note).casefold()))


def _words(entry: str) -> set[str]:
    """Return the telling words of an entry, shortened so that endings do not matter."""
    words = _all_words(entry)
    telling = {word[:_STEM_LENGTH] for word in words if len(word) > 3 or word.isdigit()}
    # Hat eine Notiz nur kurze Wörter („CTA: Buy“), zählen diese. Sonst ginge sie still verloren.
    return telling or words


def _covered(words: set[str], current: list[set[str]]) -> bool:
    """Return whether one current entry has more than half of an earlier entry's words."""
    return not words or any(
        sum(_known(word, other) for word in words) / len(words) > _SAME_ENTRY_SHARE
        for other in current
    )


def _known(word: str, others: set[str]) -> bool:
    """Return whether a word appears among others, ignoring endings such as kurz and kurze."""
    if word.isdigit():
        return word in others
    return any(word.startswith(other) or other.startswith(word) for other in others)
