"""What the interface shows about a goal: its state, its bots and what it waits for."""

from collections.abc import Sequence
from typing import NamedTuple

from harness_api.agent_view import AgentView
from harness_api.bots import Bots
from harness_api.buffers import open_project_notes
from harness_api.goal_book import GoalBook
from harness_api.goal_rights import GoalRights
from harness_api.goal_runs import GoalRuns
from harness_api.goal_team import ASKED, NO, YES, GoalBot
from harness_api.goal_worker import GoalWorker
from harness_api.goals import Goal
from harness_api.i18n import Language, tr
from harness_api.library import mentioned_files
from harness_api.people import People, Person
from harness_api.store import GoalUpdateRecord, Store

Latest = dict[tuple[str, str], GoalUpdateRecord]


class Moment(NamedTuple):
    """Which bots work on which goal, and the last report of each, read together."""

    working: frozenset[tuple[str, str]]
    latest: Latest


def goal_dict(goal: Goal, language: Language | str = "de") -> dict[str, str]:
    """Return what stands in the goal file."""
    return {
        "slug": goal.slug,
        "title": goal.title,
        "status": goal.status,
        "created": goal.created,
        "updated": goal.updated,
        "desired_outcome": goal.desired_outcome,
        "current_state": tr(goal.current_state, language),
        "next_step": goal.next_step,
        "notes": goal.notes,
    }


# „Wartet auf dich“ ist kein eigener Status: Das Ziel ist aktiv und der letzte Bericht stellt eine
# Frage, die noch offen ist.
def awaits_answer(goal: Goal, update: GoalUpdateRecord | None) -> bool:
    """Return whether a bot's last report asks something nobody answered yet."""
    return goal.status == "active" and update is not None and bool(update.open_question)


class GoalView:
    """Puts together a goal the way one person sees it."""

    def __init__(
        self,
        store: Store,
        people: People,
        bots: Bots,
        goals: GoalBook,
        rights: GoalRights,
        runs: GoalRuns,
        worker: GoalWorker,
        agents: AgentView,
    ) -> None:
        """Use these sources; `agents` knows how a bot looks."""
        self.store = store
        self.people = people
        self.bots = bots
        self.goals = goals
        self.rights = rights
        self.runs = runs
        self.worker = worker
        self.agents = agents

    # Die Reihenfolge zählt: Wird ein Lauf dazwischen fertig, gilt er noch als laufend, und die
    # Oberfläche fragt gleich noch einmal. Andersherum stünde dort „fertig“ mit dem alten Bericht.
    # Aus demselben Grund erst diesen Moment holen und danach die Ziele lesen.
    def moment(self) -> Moment:
        """Return what is going on now; call it before reading the goals to show."""
        working = frozenset(self.runs.active)
        return Moment(working, self.store.latest_goal_updates())

    # Ein Bericht des Bots zu einem Ziel, wie ihn die Oberfläche braucht.
    def update(self, update: GoalUpdateRecord) -> dict[str, object]:
        """Return one report with the bot that wrote it."""
        return {
            "id": update.id,
            "agent_id": update.agent_id,
            "agent_name": self.bots.name(update.agent_id),
            "created_at": update.created_at,
            "done": update.done,
            "state": update.state,
            "needs_user": update.needs_user,
            "answer": update.answer,
            "source": update.source,
        }

    def show(
        self,
        person: Person,
        goal: Goal,
        moment: Moment,
        language: Language | str = "de",
        agent_id: str | None = None,
    ) -> dict[str, object]:
        """Return the goal; `agent_id` is the bot the person looks at it with."""
        latest = moment.latest
        everyone = self.goals.teams.bots(goal.slug)
        team = [bot for bot in everyone if self._exists(bot)]
        acting = agent_id or self._acting(person, goal, team, latest)
        # Fragen, Notizen und Fehler eines Bots gehen nur seine Person etwas an.
        mine = bool(acting) and self.rights.decides_for(person, acting)
        update = latest.get((acting, goal.slug))
        waiting = mine and awaits_answer(goal, update)
        # Ohne eigene Frage zählt das Neueste vom ganzen Ziel, egal welcher Bot es gemeldet hat.
        if not waiting and agent_id is None:
            update = self._newest([bot.agent_id for bot in team], goal.slug, latest)
        started = self.goals.teams.is_started(goal.slug)
        error = self.runs.errors.get((acting, goal.slug))
        agreed = any(bot.agent_id == acting and bot.consent == YES for bot in team)
        measure = self.goals.measures.get(goal.slug)
        return {
            **goal_dict(goal, language),
            "agent_id": acting,
            "agent_name": self.bots.name(acting) if acting else "",
            "open_notes": (
                open_project_notes(self.bots.workspace(acting), goal.slug) if mine else ""
            ),
            "waiting": waiting,
            "last_update": self.update(update) if update is not None else None,
            "result_files": self._own_files(person, update),
            "results": self.goals.results(goal.slug),
            "working": any((bot.agent_id, goal.slug) in moment.working for bot in team),
            "run_error": tr(error, language) if error and mine else None,
            "started": started,
            "proposed_by": self._proposer(goal.slug),
            "may_start": self.rights.may_start(person),
            "may_edit": self.rights.may_edit(person, everyone),
            "may_run": mine and agreed and started,
            "measure": measure.model_dump() if measure else None,
            "team": [self._member(person, goal, bot, moment, language) for bot in team],
        }

    # --- Bausteine ---

    def _exists(self, bot: GoalBot) -> bool:
        return bot.agent_id in self.bots.profiles

    # Über welchen Bot die Person mit dem Ziel zu tun hat: zuerst der, der sie etwas fragt, dann
    # ihr koordinierender, dann irgendein eigener. Ist keiner ihrer Bots dabei, steht der
    # koordinierende für das Ziel, sie kann dann aber nur lesen.
    def _acting(self, person: Person, goal: Goal, team: list[GoalBot], latest: Latest) -> str:
        """Return the id of the bot this person sees first."""
        own = [
            bot.agent_id
            for bot in team
            if bot.consent == YES and self.rights.decides_for(person, bot.agent_id)
        ]
        asking = [item for item in own if awaits_answer(goal, latest.get((item, goal.slug)))]
        everyone = [bot.agent_id for bot in team]
        return next(iter([*asking, *own, *everyone]), "")

    @staticmethod
    def _newest(agent_ids: Sequence[str], slug: str, latest: Latest) -> GoalUpdateRecord | None:
        reports = [latest[agent_id, slug] for agent_id in agent_ids if (agent_id, slug) in latest]
        return max(reports, key=lambda item: item.id, default=None)

    # Dateien aus dem Ordner eines Bots öffnet nur, wer den Bot benutzen darf.
    def _own_files(self, person: Person, update: GoalUpdateRecord | None) -> list[str]:
        if update is None or not self.people.may_use(person, update.agent_id):
            return []
        return mentioned_files(self.bots.workspace(update.agent_id), update.done)

    def _proposer(self, slug: str) -> str | None:
        person_id = self.goals.teams.proposed_by(slug)
        return self.people.name_of(person_id) if person_id else None

    def _member(
        self,
        person: Person,
        goal: Goal,
        bot: GoalBot,
        moment: Moment,
        language: Language | str,
    ) -> dict[str, object]:
        """Return one bot of the goal with what it is doing right now."""
        return {
            **self.candidate(person, bot.agent_id, language),
            "task": bot.task,
            "leads": bot.leads,
            "should_lead": bot.should_lead,
            "state": self._state(goal, bot, moment),
            "next_at": self.goals.schedule.next_at(goal.slug, bot.agent_id),
            "may_agree": self.rights.decides_for(person, bot.agent_id),
        }

    # Von fremden Bots sieht man nur, was man zum Auswählen braucht: Name, Aussehen, Fachgebiet und
    # Besitzer.
    def candidate(
        self, person: Person, agent_id: str, language: Language | str = "de"
    ) -> dict[str, object]:
        """Return the public part of a bot."""
        shown = self.agents.show(self.bots.get(agent_id), person, language)
        public = ("id", "name", "owner", "owned", "avatar_url", "figure", "template")
        return {key: shown[key] for key in public}

    # Die Reihenfolge zählt: Oben steht, was den Bot am meisten aufhält.
    def _state(self, goal: Goal, bot: GoalBot, moment: Moment) -> str:
        """Return what the bot is doing for this goal in one word."""
        key = (bot.agent_id, goal.slug)
        if bot.consent == ASKED:
            return "asked"
        if bot.consent == NO:
            return "declined"
        if key in moment.working:
            return "working"
        if self.runs.awaits_approval(bot.agent_id):
            return "approval"
        if awaits_answer(goal, moment.latest.get(key)):
            return "question"
        if key in self.runs.errors:
            return "failed"
        if self.goals.schedule.next_at(goal.slug, bot.agent_id) is None:
            return "idle"
        return self.worker.blocked(goal.slug, bot.agent_id) or "planned"
