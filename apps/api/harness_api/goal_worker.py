"""Bots continue with their goals by themselves when the time they set has come."""

import logging
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Literal

from harness_api.berlin_time import to_berlin
from harness_api.goal_book import GoalBook
from harness_api.goal_runs import GoalRuns
from harness_api.store import Store

logger = logging.getLogger(__name__)


# Wann ein Bot weitermacht, entscheidet er selbst (`ziel_update`) oder der koordinierende Bot
# (`ziel_auftrag`). Hier steht nur, wann er das darf. Die Grenze pro Tag schützt vor Kosten: Zwei
# Bots könnten sich sonst gegenseitig endlos wecken.
class GoalWorker:
    """Start the runs that are due, within the daily limit."""

    def __init__(
        self,
        store: Store,
        goals: GoalBook,
        runs: GoalRuns,
        runs_per_day: int,
        is_resting: Callable[[str], bool],
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        """Start through `runs`; bots that are `is_resting` stay quiet."""
        self.store = store
        self.goals = goals
        self.runs = runs
        self.runs_per_day = runs_per_day
        self.is_resting = is_resting
        self.now = now

    async def tick(self) -> None:
        """Start every run that is due and allowed; the others keep their time."""
        now = self.now()
        for slug, agent_id in self.goals.schedule.due(now):
            try:
                self._start(slug, agent_id, now)
            except Exception:  # noqa: BLE001 - one goal must not stop the others
                logger.warning("Could not start goal %s", slug, exc_info=True)

    def _start(self, slug: str, agent_id: str, now: datetime) -> None:
        goal = next((g for g in self.goals.open_for_work(agent_id) if g.slug == slug), None)
        # Pausiert, fertig oder mit offener Frage: Dann ist der Termin überholt. Weiter geht es,
        # wenn die Person antwortet, oder mit dem täglichen Lauf.
        if goal is None or self._asks(agent_id, slug):
            self.goals.schedule.plan(slug, agent_id, None)
            return
        if self.runs.awaits_approval(agent_id) or self.blocked(slug, agent_id):
            return
        if self.runs.start(agent_id, goal):
            self.goals.schedule.count_run(slug, agent_id, to_berlin(now).date())

    # Die Zielseite zeigt das auch an. Sonst stünde dort „Fängt gleich an“, und nichts passiert.
    def blocked(self, slug: str, agent_id: str) -> Literal["off", "limit"] | None:
        """Return why the bot does not continue by itself, although it is planned."""
        if self.is_resting(agent_id) or not self.runs.works_daily(agent_id):
            return "off"
        today = to_berlin(self.now()).date()
        used = self.goals.schedule.runs_on(slug, agent_id, today)
        return "limit" if used >= self.runs_per_day else None

    def _asks(self, agent_id: str, slug: str) -> bool:
        """Return whether the bot still waits for an answer to its last question."""
        last = self.store.latest_goal_updates().get((agent_id, slug))
        return last is not None and bool(last.open_question)
