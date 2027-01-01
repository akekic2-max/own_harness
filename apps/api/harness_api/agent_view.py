"""What the interface shows about a bot, in the person's language."""

import logging
from dataclasses import replace
from pathlib import Path
from time import monotonic

from harness_api.agent_builder import AgentBuilder
from harness_api.agent_registry import (
    ProfileRegistry,
    load_custom_agents,
    save_custom_agent_ui_translation,
)
from harness_api.bot_turns import BotTurns
from harness_api.i18n import Language
from harness_api.people import People, Person
from harness_api.profiles import AgentProfile, localized_ui
from harness_api.store import Store
from harness_api.workspace import list_skills

logger = logging.getLogger(__name__)

TRANSLATION_FAILURE_SECONDS = 600.0
LAST_MESSAGE_PREVIEW = 200


def agent_json(
    profile: AgentProfile,
    model: dict[str, str | None],
    name: str | None = None,
    avatar_url: str | None = None,
    language: Language | str = "de",
) -> dict[str, object]:
    """Return what the frontend shows about an agent in the requested UI language."""
    ui = localized_ui(profile.template, language)
    return {
        "model": model,
        "id": profile.id,
        "name": name or profile.name,
        "avatar_url": avatar_url,
        "owner": profile.owner,
        "custom": profile.custom,
        "template": {
            "key": profile.template.key,
            "label": ui.get("label", profile.template.key),
            "tagline": ui.get("tagline", profile.template.config.get("description", "")),
            "color": ui.get("color", "#525252"),
        },
        "skills": [s.name for s in list_skills(profile.template.path)],
    }


class AgentView:
    """Puts together what the interface shows about a bot."""

    def __init__(
        self,
        data_dir: Path,
        store: Store,
        people: People,
        profiles: ProfileRegistry,
        turns: BotTurns,
        builder: AgentBuilder,
    ) -> None:
        """Use these sources; `builder` translates the texts of custom bots."""
        self.data_dir = data_dir
        self.store = store
        self.people = people
        self.profiles = profiles
        self.turns = turns
        self.builder = builder
        self.failed_until: dict[str, float] = {}

    # Alles, was die Oberfläche über einen Bot zeigt, den die Person nutzen darf.
    def show(
        self, profile: AgentProfile, person: Person, language: Language | str = "de"
    ) -> dict[str, object]:
        """Return a bot as the interface shows it to this person."""
        if language == "en" and profile.custom:
            profile = self._with_english(profile)
        return {
            **self._base(profile, person, language),
            "last_chat": self._last_chat(profile.id, person),
        }

    # Von fremden Bots sieht man nur, was auch im Ziel und im Workspace der anderen Person steht:
    # Name, Aussehen, Fachgebiet und Besitzer. Chats gehören nie dazu. Eine fehlende Übersetzung
    # holt erst `show`, sonst wartete die Liste aller Bots auf viele Antworten eines Modells.
    def card(
        self, profile: AgentProfile, person: Person, language: Language | str = "de"
    ) -> dict[str, object]:
        """Return the public part of a bot."""
        shown = self._base(profile, person, language)
        public = ("id", "name", "owner", "owned", "avatar_url", "figure", "template")
        return {key: shown[key] for key in public}

    # Eigener Name und eigenes Bild gehen vor.
    def _base(
        self, profile: AgentProfile, person: Person, language: Language | str
    ) -> dict[str, object]:
        """Return everything that is stored about a bot itself."""
        owner = self.people.bot_owner(profile.id)
        profile = replace(profile, owner=owner.name)
        overrides = self.store.agent_settings(profile.id)
        avatar_url = None
        if overrides.avatar:
            avatar = self.data_dir / "avatars" / f"{profile.id}.{overrides.avatar}"
            if avatar.is_file():
                avatar_url = f"/api/agents/{profile.id}/avatar?v={avatar.stat().st_mtime_ns}"
        shown = agent_json(
            profile, self.turns.model_choice(profile.id), overrides.name, avatar_url, language
        )
        return {**shown, "owned": owner == person, "figure": overrides.figure}

    # Für die Liste der Chats: womit es zuletzt weiterging. Einen freigeschalteten Bot nutzen
    # mehrere, deshalb zählen nur die Chats dieser Person.
    def _last_chat(self, agent_id: str, person: Person) -> dict[str, str] | None:
        """Return the start of the newest message and its time in this person's latest chat."""
        for chat in self.store.list_chats(agent_id):
            if self.people.chat_person(chat.id, agent_id) != person:
                continue
            content = self.store.last_message(chat.id)
            if content:
                return {
                    "id": chat.id,
                    "content": content[:LAST_MESSAGE_PREVIEW],
                    "updated_at": chat.updated_at,
                }
        return None

    def _with_english(self, profile: AgentProfile) -> AgentProfile:
        """Translate a custom bot's tagline once on first English request and cache them."""
        english = profile.template.ui.get("en")
        en = english if isinstance(english, dict) else {}
        if en.get("tagline"):
            return profile
        record = next(
            (agent for agent in load_custom_agents(self.data_dir) if agent.id == profile.id),
            None,
        )
        if record is None:
            return profile
        if record.tagline_en:
            self.profiles.reload()
            return self.profiles[profile.id] if profile.id in self.profiles else profile
        if monotonic() < self.failed_until.get(profile.id, 0.0):
            return profile
        try:
            translated = self.builder.translate_ui(record.tagline)
        except Exception:  # noqa: BLE001 - a failed translation must not break the request
            logger.warning("Agent UI translation failed for %s", profile.id, exc_info=True)
            translated = None
        if translated is None:
            self.failed_until[profile.id] = monotonic() + TRANSLATION_FAILURE_SECONDS
            return profile
        save_custom_agent_ui_translation(
            self.data_dir,
            profile.id,
            tagline_en=translated.tagline_en,
        )
        self.failed_until.pop(profile.id, None)
        self.profiles.reload()
        return self.profiles[profile.id] if profile.id in self.profiles else profile
