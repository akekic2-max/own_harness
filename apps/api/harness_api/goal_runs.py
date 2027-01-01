"""Run the bot for one goal, besides the daily heartbeat for all its goals."""

import asyncio
import logging
from pathlib import Path

from harness_api.bots import Bots
from harness_api.config import Settings
from harness_api.dreaming import DREAMING_KIND
from harness_api.goals import Goal, goal_path
from harness_api.heartbeat import HEARTBEAT_KIND, Heartbeat, heartbeat_prompt
from harness_api.routines import MESSAGE_LIMIT, RoutineRunner
from harness_api.standard_routines import ensure_default_routines
from harness_api.store import Routine, Store

logger = logging.getLogger(__name__)

# Zusatz für einen einzelnen Lauf: derselbe Auftrag, aber nur für ein Ziel.
SINGLE_GOAL_TEMPLATE = (
    "\n\nAusnahme für diesen Lauf: Bearbeite und melde nur das Ziel „{title}“ "
    "({path}). Lass alle anderen Ziele unverändert."
)
APPROVAL_FIRST_MESSAGE = (
    "Entscheide zuerst über die offene Freigabe. Danach kann der Bot weiterarbeiten."
)
GOAL_WAIT_SECONDS = 1.0


# Hier starten „Jetzt daran arbeiten“, Antworten der Person und die Läufe, die ein Bot sich selbst
# vornimmt (`goal_worker`). Alle nutzen den Chat des Heartbeats, damit der Bot weiß, was war.
class GoalRuns:
    """Start runs for single goals and remember which are going on or failed."""

    def __init__(
        self,
        store: Store,
        runner: RoutineRunner,
        heartbeat: Heartbeat,
        bots: Bots,
        settings: Settings,
    ) -> None:
        """Connect to the runner, which allows only one run at a time in the heartbeat chat."""
        self.bots = bots
        self.settings = settings
        self.store = store
        self.runner = runner
        self.heartbeat = heartbeat
        self.active: set[tuple[str, str]] = set()
        self.errors: dict[tuple[str, str], str] = {}

    # Ein einzelnes Ziel sofort bearbeiten. Das läuft im selben Chat wie der tägliche Lauf, zählt
    # aber nicht als dieser: Der Lauf um 08:00 findet trotzdem statt.
    def start(self, agent_id: str, goal: Goal) -> bool:
        """Work on one goal in the background; return False when that already happens."""
        key = (agent_id, goal.slug)
        if key in self.active:
            return False
        workspace, routine = self.bots.workspace(agent_id), self._heartbeat_of(agent_id)
        # The answer is read now: a daily run that is still going may report over it.
        message = (
            heartbeat_prompt()
            + SINGLE_GOAL_TEMPLATE.format(title=goal.title, path=goal_path(goal.slug))
            + self.heartbeat.background(agent_id, [goal])
        )
        self.errors.pop(key, None)
        # Dieser Lauf erledigt den Termin. Was ab jetzt dazukommt, gilt für den nächsten. Hält eine
        # offene Freigabe den Lauf auf, bleibt der Termin stehen.
        if not self.awaits_approval(agent_id):
            self.heartbeat.goals.schedule.plan(goal.slug, agent_id, None)
        self.active.add(key)
        self.runner.spawn(self._run(routine, workspace, key, message))
        return True

    # Sonst zeigte ein neues Ziel mit demselben Namen die alten Fehler.
    def forget(self, slug: str) -> None:
        """Drop the failures of a deleted goal."""
        self.errors = {key: text for key, text in self.errors.items() if key[1] != slug}

    # Wer den täglichen Lauf seines Bots ausschaltet, will nicht, dass er von selbst arbeitet.
    def works_daily(self, agent_id: str) -> bool:
        """Return whether the owner lets the bot work on its goals by itself."""
        return self._heartbeat_of(agent_id).enabled

    def awaits_approval(self, agent_id: str) -> bool:
        """Return whether the bot's work on goals waits for the approval of its owner."""
        chat_id = self._heartbeat_of(agent_id).chat_id
        return bool(chat_id) and self.runner.awaits_approval(chat_id)

    def _heartbeat_of(self, agent_id: str) -> Routine:
        """Return the bot's heartbeat routine, creating it when it is missing."""
        settings = self.settings
        ensure_default_routines(
            self.store, agent_id, settings.dreaming_time, settings.heartbeat_time
        )
        routines = self.store.list_routines(agent_id)
        return next(item for item in routines if item.kind == HEARTBEAT_KIND)

    # Der tägliche Lauf und das Dreaming schreiben in alle Ziele des Bots.
    def writes(self, agent_id: str, slug: str) -> bool:
        """Return whether a run that may write this goal is going on or waiting to start."""
        return (agent_id, slug) in self.active or any(
            self.runner.is_running(routine)
            for routine in self.store.list_routines(agent_id)
            if routine.kind in (HEARTBEAT_KIND, DREAMING_KIND)
        )

    async def _run(
        self, routine: Routine, workspace: Path, key: tuple[str, str], message: str
    ) -> None:
        """Wait for the bot's current run, then work on one goal and remember a failure."""
        try:
            while self.runner.is_running(routine) or not self.runner.reserve(routine.id):
                await asyncio.sleep(GOAL_WAIT_SECONDS)
            try:
                error = await self._turn(routine, workspace, key, message)
            finally:
                self.runner.release(routine.id)
        except Exception as failure:  # noqa: BLE001 - shown at the goal instead of raised
            logger.warning("Goal run %s failed", key, exc_info=True)
            error = str(failure).strip() or type(failure).__name__
        finally:
            self.active.discard(key)
        if error:
            self.errors[key] = error[:MESSAGE_LIMIT]

    async def _turn(
        self, routine: Routine, workspace: Path, key: tuple[str, str], message: str
    ) -> str | None:
        """Run one goal turn in the heartbeat chat and return its error, if any."""
        # Während der Lauf gewartet hat, kann die Person ihren Bot herausgenommen oder das Ziel
        # pausiert haben.
        agent_id, slug = key
        if slug not in {goal.slug for goal in self.heartbeat.goals.open_for_work(agent_id)}:
            return None
        current = self.store.get_routine(routine.id) or routine
        # Eine neue Nachricht würde offene Freigabe-Karten verwerfen, deshalb haben sie Vorrang.
        if current.chat_id and self.runner.awaits_approval(current.chat_id):
            return APPROVAL_FIRST_MESSAGE
        ask = self.runner.ask_in(self.runner.routine_chat(current), self.heartbeat)
        _, error = await self.heartbeat.run(current, workspace, message, ask)
        return error
