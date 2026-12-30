"""What a routine asks the bot to do, seen from the routine."""

from collections.abc import Awaitable, Callable
from pathlib import Path

from harness_api.store import Routine

# Schickt dem Bot eine Nachricht im Chat der Routine und liefert seine Antwort und einen Fehler.
Ask = Callable[[str], Awaitable[tuple[str, str | None]]]


# Kein Fehler, sondern ein Grund: So kostet ein Lauf ohne Arbeit keinen Modellaufruf.
class NothingToDoError(Exception):
    """The run is skipped; the text tells the person why."""


# Die Routinen kennen nur diese Schnittstelle. Was Dreaming und Heartbeat besonders macht, steht in
# deren eigenen Modulen. Eigene Routinen der Person brauchen nichts davon, für sie gilt dieses hier.
class RoutineTask:
    """Hand the routine's own text to the bot. Special tasks override what they do differently."""

    # Jeder Lauf beginnt ohne Erinnerung an den vorigen.
    fresh_thread = True
    # Der Bot bekommt das Tool, mit dem er Fortschritt an Zielen meldet.
    reports_goals = False

    def message(self, routine: Routine, workspace: Path) -> str:
        """Return the message for the bot, or raise `NothingToDoError` to skip this run."""
        del workspace
        return routine.prompt

    async def run(
        self, routine: Routine, workspace: Path, message: str, ask: Ask
    ) -> tuple[str, str | None]:
        """Send the message and do what belongs to the task; return the answer and error text."""
        del routine, workspace
        return await ask(message)
