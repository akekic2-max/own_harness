"""The heartbeat: once a day the bot works on all its active goals."""

from collections.abc import Iterable
from pathlib import Path

from harness_api import goals as goals_module
from harness_api.goals import Goal
from harness_api.routine_task import Ask, NothingToDoError, RoutineTask
from harness_api.store import Routine, Store

HEARTBEAT_NAME = "Heartbeat"
HEARTBEAT_KIND = "heartbeat"
NO_ACTIVE_GOALS_MESSAGE = "Keine aktiven Ziele."
HEARTBEAT_PROMPT_TEMPLATE = (
    "Heartbeat ({heute}): Treibe deine aktiven Ziele voran. Es liest gerade niemand mit; stelle "
    "keine Rückfragen im Chat. Für jedes Ziel mit status active in /memories/user/goals/: "
    "1) Erledige den Next step, wenn du ihn ohne die Person schaffst (interne Arbeit wie "
    "Recherche im Firmenwissen, Entwürfe, Pläne, Auswertungen). Lege Ergebnisse als Datei unter "
    "/entwuerfe/<name>.md ab (nicht unter /memories/), damit sie in deiner Bibliothek erscheinen, "
    "und nenne den Pfad. Versende, veröffentliche, buche oder ändere in dieser Phase nichts in "
    "verbundenen Apps. 2) Brauchst du eine Entscheidung, Freigabe oder "
    "Information der Person, erledige nichts Weiteres an diesem Ziel und setze Next step auf "
    "das, worauf du wartest. 3) Halte Erledigtes und Entscheidungen im Projekt-Buffer "
    "/memories/user/projects/<slug>.md fest. Aktualisiere Current state, Next step und updated "
    "in der Zieldatei; updated enthält nur das Datum ({heute}) ohne weiteren Text, das Format "
    "der Datei bleibt unverändert; status completed nur, wenn die Abschlusskriterien aus Desired "
    "outcome erfüllt sind. 4) Melde für jedes aktive Ziel genau einmal ziel_update mit dem, "
    "was du getan hast, "
    "dem aktuellen Stand und – falls nötig – was du von der Person brauchst. "
    "Schreibe so, dass die Person es auf einen Blick versteht, ohne den Chat zu kennen: "
    "Current state und 'stand' höchstens zwei kurze Sätze (was ist fertig, was fehlt noch), "
    "Next step ein kurzer Satz (wer tut als Nächstes was). 'getan' steht für die Person unter "
    "„Zuletzt erledigt“: höchstens drei einfache Sätze über das Ergebnis samt Dateipfad, nichts "
    "über die Pflege der Zieldatei. Dateipfade gehören nur in 'getan'. "
    "Sind Current state oder Next step in der Zieldatei länger, kürze sie jetzt, "
    "auch wenn sich sonst nichts geändert hat. "
    "'braucht_dich' nennt ausschließlich die offenen Entscheidungen oder Freigaben, "
    "jede in einer eigenen Zeile, die mit '- ' beginnt, ohne Einleitung und ohne Schlusssatz. "
    "5) Erst wenn alle Ziele gemeldet sind: Ist eine fertige Aktion in einer verbundenen App der "
    "nächste sinnvolle Schritt, rufe das Tool mit den endgültigen Angaben auf. Braucht sie eine "
    "Freigabe, wird sie automatisch angehalten, bis die Person entscheidet. "
    "Schließe mit einer kurzen Zusammenfassung für die Person."
)
ANSWER_TEMPLATE = (
    "\n\nDie Person hat deine Frage zum Ziel „{title}“ beantwortet. Arbeite damit weiter und "
    "frage nicht noch einmal danach. Halte die Entscheidung im Projekt-Buffer "
    "/memories/user/projects/{slug}.md fest.\nDeine Frage:\n{question}\nAntwort:\n{answer}"
)


def heartbeat_prompt(day: str | None = None) -> str:
    """Return the fixed German heartbeat task for one day (default: today in Berlin)."""
    return HEARTBEAT_PROMPT_TEMPLATE.format(heute=day or goals_module.today())


# Der tägliche Auftrag an den Zielen. Die Routinen starten ihn nur und kennen den Inhalt nicht.
class Heartbeat(RoutineTask):
    """Work on the active goals and report on each of them."""

    # Der Bot soll wissen, was er gestern an den Zielen getan hat.
    fresh_thread = False
    reports_goals = True

    def __init__(self, store: Store) -> None:
        """Keep the store, which holds the person's answers about goals."""
        self.store = store

    # Der Auftrag enthält das heutige Datum. Er wird gespeichert, damit die App den aktuellen zeigt.
    def message(self, routine: Routine, workspace: Path) -> str:
        """Store and return today's task with new answers; skip without active goals."""
        active = [goal for goal in goals_module.list_goals(workspace) if goal.status == "active"]
        if not active:
            raise NothingToDoError(NO_ACTIVE_GOALS_MESSAGE)
        prompt = heartbeat_prompt()
        if prompt != routine.prompt:
            self.store.update_routine(routine.id, prompt=prompt)
        return prompt + self.answers(routine.agent_id, active)

    async def run(
        self, routine: Routine, workspace: Path, message: str, ask: Ask
    ) -> tuple[str, str | None]:
        """Let the bot work, then keep its goal files in the right format."""
        del routine
        result = await ask(message)
        # Der Bot schreibt manchmal eine Bemerkung hinter ein Datum. Die App könnte es dann nicht
        # lesen.
        goals_module.normalize_goal_files(workspace)
        return result

    # Antworten, zu denen der Bot noch nichts Neues gemeldet hat, stehen im nächsten Auftrag.
    def answers(self, agent_id: str, goals: Iterable[Goal]) -> str:
        """Return the answers the bot has not worked with yet, as prompt text."""
        latest = self.store.latest_goal_updates()
        parts = []
        for goal in goals:
            update = latest.get((agent_id, goal.slug))
            if update is not None and update.answer:
                parts.append(
                    ANSWER_TEMPLATE.format(
                        title=goal.title,
                        slug=goal.slug,
                        question=update.needs_user,
                        answer=update.answer,
                    )
                )
        return "".join(parts)
