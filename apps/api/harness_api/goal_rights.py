"""Who may do what with a goal. To change such a rule, change it only here."""

from harness_api.goal_team import GoalTeams
from harness_api.people import People, Person


class GoalRights:
    """Answer what a person may do with a goal; reading is open to everyone in the company."""

    def __init__(self, people: People, teams: GoalTeams) -> None:
        """Use who owns the bots and who works on which goal."""
        self.people = people
        self.teams = teams

    # Vorschlagen darf jeder, darum gibt es dafür keine Regel.
    def may_start(self, person: Person) -> bool:
        """Whether this person starts goals and chooses the bots."""
        return person.is_admin

    # Ein Ziel mit fremden Bots gehört nicht mehr einer Person allein.
    def may_edit(self, person: Person, slug: str) -> bool:
        """Whether this person may change or delete the goal."""
        bots = self.teams.bots(slug)
        own = bool(bots) and all(self.people.may_use(person, bot.agent_id) for bot in bots)
        return self.may_start(person) or own

    def may_agree(self, person: Person, agent_id: str) -> bool:
        """Whether this person decides if the bot takes part."""
        return self.people.bot_owner(agent_id) == person

    def proposer(self, agent_id: str) -> str | None:
        """Return who only proposes goals for this bot, or None when they start right away."""
        owner = self.people.bot_owner(agent_id)
        return None if self.may_start(owner) else owner.id
