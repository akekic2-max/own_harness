"""Look up a bot: its profile, name and folder, and who may use it."""

from collections.abc import Mapping
from dataclasses import replace
from pathlib import Path

from fastapi import HTTPException

from harness_api.knowledge_origin import DELETED_BOT
from harness_api.people import People, Person
from harness_api.profiles import AgentProfile
from harness_api.store import Store
from harness_api.workspace import prepare_workspace


class Bots:
    """All bots of the team, with the names people gave them."""

    def __init__(
        self, data_dir: Path, profiles: Mapping[str, AgentProfile], store: Store, people: People
    ) -> None:
        """Use these profiles, the names stored for them and who may use which bot."""
        self.data_dir = data_dir
        self.profiles = profiles
        self.store = store
        self.people = people

    def get(self, agent_id: str) -> AgentProfile:
        """Return a bot's profile with its owner's current name, or raise 404."""
        if agent_id not in self.profiles:
            raise HTTPException(404, "Agent nicht gefunden")
        return replace(self.profiles[agent_id], owner=self.people.bot_owner(agent_id).name)

    # Der Name, den die Person ihrem Bot gegeben hat, sonst der aus der Vorlage.
    def name(self, agent_id: str) -> str:
        """Return the name to show for a bot, also for a deleted one."""
        profile = self.profiles.get(agent_id)
        if profile is None:
            return DELETED_BOT
        return self.store.agent_settings(profile.id).name or profile.name

    # Fehlt der Ordner noch, entsteht er dabei aus der Vorlage.
    def workspace(self, agent_id: str) -> Path:
        """Return the folder a bot works in, or raise 404."""
        return prepare_workspace(self.data_dir, self.get(agent_id))

    def usable_by(self, person: Person) -> list[AgentProfile]:
        """Return the bots a person may use: their own and the shared ones."""
        return [item for item in self.profiles.values() if self.people.may_use(person, item.id)]
