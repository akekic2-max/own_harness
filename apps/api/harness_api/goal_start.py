"""Who joins a goal and when its bots begin: choosing bots, starting, saying yes or no."""

from collections.abc import Iterable
from dataclasses import replace
from datetime import UTC, datetime

from harness_api.goal_book import GoalBook
from harness_api.goal_rights import GoalRights
from harness_api.goal_team import ASKED, NO, YES, GoalBot
from harness_api.people import Person


# Hier wird nur der Termin gesetzt. Los geht es erst durch `goal_worker`, damit Tageslimit und
# gesperrte Besitzer immer zählen.
class GoalStart:
    """Set the bots of a goal and let those begin that may."""

    def __init__(self, goals: GoalBook, rights: GoalRights) -> None:
        """Use the goals and who decides about which bot."""
        self.goals = goals
        self.rights = rights

    # Startet das Ziel oder ändert, wer mitarbeitet. Wer schon dabei war, wird dadurch nicht noch
    # einmal geweckt.
    def choose(self, person: Person, slug: str, chosen: Iterable[GoalBot]) -> None:
        """Replace the bots of a goal, start it and let everyone begin who may."""
        teams = self.goals.teams
        before = {bot.agent_id for bot in teams.bots(slug)} if teams.is_started(slug) else set()
        team = [replace(bot, consent=self._consent(person, slug, bot.agent_id)) for bot in chosen]
        teams.set_bots(slug, team)
        teams.start(slug)
        for bot in team:
            if bot.consent == YES and bot.agent_id not in before:
                self._begin(slug, bot.agent_id)

    # Sagt der koordinierende Bot ab, übernimmt ein anderer (siehe `GoalTeams.bots`). Der muss dann
    # auch loslegen, sonst bliebe das Ziel bis zum nächsten täglichen Lauf stehen.
    def answer(self, slug: str, agent_id: str, *, agreed: bool) -> None:
        """Store the owner's decision and let the bot begin or stop."""
        led = self.goals.leads(agent_id, slug)
        self.goals.teams.answer(slug, agent_id, agreed=agreed)
        if agreed:
            self._begin(slug, agent_id)
            return
        self.goals.schedule.plan(slug, agent_id, None)
        leader = next(iter(self.goals.teams.bots(slug)))
        if led and leader.consent == YES:
            self._begin(slug, leader.agent_id)

    # Wer schon zugestimmt oder abgelehnt hat, wird nicht noch einmal gefragt. Bei den eigenen Bots
    # ist die Auswahl schon das Ja, außer man hat den Bot vorher selbst herausgenommen.
    def _consent(self, person: Person, slug: str, agent_id: str) -> str:
        before = self.goals.teams.bot(slug, agent_id)
        if before and before.consent == NO:
            return NO
        if self.rights.decides_for(person, agent_id):
            return YES
        return before.consent if before else ASKED

    def _begin(self, slug: str, agent_id: str) -> None:
        self.goals.schedule.plan(slug, agent_id, datetime.now(UTC))
