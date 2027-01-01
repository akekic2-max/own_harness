"""Who may do what with a goal. To change such a rule, change it only here."""

from collections.abc import Iterable

from harness_api.goal_team import ASKED, YES, GoalBot, Origin
from harness_api.people import People, Person


class GoalRights:
    """Answer what a person may do with a goal; reading is open to everyone in the company."""

    def __init__(self, people: People) -> None:
        """Use who is an admin and who owns which bot."""
        self.people = people

    # Vorschlagen darf jeder, darum gibt es dafür keine Regel.
    def may_start(self, person: Person) -> bool:
        """Whether this person starts goals and chooses the bots."""
        return person.is_admin

    # Ein Ziel mit fremden Bots gehört nicht mehr einer Person allein.
    def may_edit(self, person: Person, bots: Iterable[GoalBot]) -> bool:
        """Whether this person may change or delete a goal with these bots."""
        team = list(bots)
        own = bool(team) and all(self.decides_for(person, bot.agent_id) for bot in team)
        return self.may_start(person) or own

    # Das gilt für die Zustimmung, für Fragen des Bots und für „Jetzt daran arbeiten“. Wem ein Bot
    # nur freigeschaltet ist, der chattet mit ihm, entscheidet aber nicht für ihn.
    def decides_for(self, person: Person, agent_id: str) -> bool:
        """Whether this person decides about the bot's work on goals."""
        return self.people.bot_owner(agent_id) == person

    # Schreibt ein Bot im Chat selbst ein Ziel, ist nicht sicher, wer ihn darum gebeten hat: Einen
    # freigeschalteten Bot nutzen auch andere. Dann bleibt es ein Vorschlag, und der Besitzer wird
    # gefragt, ob sein Bot mitarbeiten soll.
    def origin(self, agent_id: str) -> Origin:
        """Return who proposed a goal the bot wrote itself and whether the owner agreed."""
        owner = self.people.bot_owner(agent_id)
        if self.people.shared_with(agent_id):
            return Origin(owner.id, ASKED)
        return Origin(None if self.may_start(owner) else owner.id, YES)
