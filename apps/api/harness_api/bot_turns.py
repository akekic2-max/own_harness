"""Prepare a bot's turn: its model, connected apps, tools and the bots it may ask.

Every answer needs the same preparation, whether in a chat, in a group chat, in a daily run or for
another bot. It happens only here.
"""

import logging
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from harness_api import oauth
from harness_api.bots import Bots
from harness_api.chat_models import default_model
from harness_api.config import Settings
from harness_api.consult import ConsultBot, ConsultService, consult_message
from harness_api.engine import AgentEngine, McpServer, TurnRequest
from harness_api.fal_orders import APP_KEY, ORDER_TOOL, OrderBook
from harness_api.flagging import build_flag_tool
from harness_api.goal_book import GoalBook
from harness_api.goal_updates import build_goal_update_tool
from harness_api.group_chat import profile_tagline
from harness_api.model_access import OPENCODE
from harness_api.people import People, Person
from harness_api.profiles import AgentProfile
from harness_api.routine_offer import RoutineOffers
from harness_api.store import Store
from harness_api.tools import CatalogApp, server_config

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Turn:
    """A prepared turn: which engine runs it and what it gets."""

    engine: AgentEngine
    request: TurnRequest


class BotTurns:
    """Prepares turns. `prepare` is all a chat needs; the rest answers questions about a bot."""

    def __init__(
        self,
        settings: Settings,
        store: Store,
        people: People,
        bots: Bots,
        catalog: Mapping[str, CatalogApp],
        engines: Mapping[str, AgentEngine],
        goals: GoalBook,
    ) -> None:
        """Connect the parts; `engines` holds one engine per provider and is filled at start."""
        self.settings = settings
        self.store = store
        self.people = people
        self.bots = bots
        self.catalog = catalog
        self.engines = engines
        self.goals = goals

    # Das Modell eines Bots: das gewählte oder, ohne gültige Wahl, das Standardmodell.
    def model_choice(self, agent_id: str) -> dict[str, str | None]:
        """Return the provider, model and effort a bot runs on."""
        saved = self.store.agent_model(agent_id)
        if saved and saved[0] in self.engines:
            return {"provider": saved[0], "model": saved[1], "effort": saved[2]}
        provider = default_model(self.settings, self.settings.agent_model).provider
        return {"provider": provider, "model": "", "effort": None}

    def provider(self, agent_id: str) -> str:
        """Return the provider whose engine answers for a bot."""
        return self.model_choice(agent_id)["provider"] or OPENCODE

    # Hier treffen sich die gespeicherte Verbindung und die Angaben aus mcp_catalog.json. Lässt sich
    # eine Anmeldung nicht erneuern, fehlt nur diese App.
    async def apps(self, agent_id: str) -> dict[str, McpServer]:
        """Return a bot's connected apps with fresh logins."""
        servers = {}
        for key, values in self.store.connections(agent_id).items():
            if oauth.expiring(values):
                try:
                    values = await oauth.refresh(values)
                    self.store.save_connection(agent_id, key, values)
                except Exception:  # noqa: BLE001 - a broken app must not block the chat
                    logger.warning("Could not refresh token for %s", key, exc_info=True)
                    continue
            entry = self.catalog.get(key)
            servers[key] = McpServer(
                values.get("name", key),
                server_config(values),
                tuple(entry.no_approval) if entry else (),
                tuple(entry.tools) if entry else (),
                tuple(entry.library_tools) if entry else (),
                entry.hint if entry else "",
            )
        return servers

    async def prepare(
        self,
        profile: AgentProfile,
        message: str,
        thread_id: str | None = None,
        *,
        resume: bool = False,
        person: Person | None = None,
        consulted_by: str | None = None,
        heartbeat: bool = False,
        language: str = "de",
        can_approve: bool = False,
        attended: bool = False,
        batch: list[dict[str, Any]] | None = None,
    ) -> Turn:
        """Prepare one turn; without `thread_id` it starts a conversation of its own.

        `person` is who chats; only then the bot may ask other bots. `attended` means they are
        reading along, unlike in a daily run. `batch` holds the decided
        approvals of a paused turn, which then continues.
        """
        choice = self.model_choice(profile.id)
        provider = choice["provider"] or OPENCODE
        engine = self.engines.get(provider)
        if engine is None:
            msg = f"Kein Agent für Anbieter {provider}."
            raise RuntimeError(msg)
        # Täglich laufen darf nur, was der Besitzer will. Er kann es auch wieder ausschalten.
        can_offer = attended and person == self.people.bot_owner(profile.id)
        can_consult = person is not None and consulted_by is None
        workspace = self.bots.workspace(profile.id)
        servers = await self.apps(profile.id)
        orders = OrderBook(self.store, profile.id) if APP_KEY in servers else None
        allowed = frozenset(item["tool"] for item in self.store.allowed_tools(profile.id))
        # Solange eine Bestellung offen ist, gilt „Immer“ nicht: Sonst könnte ein täglicher Lauf
        # dasselbe Bild unbemerkt ein zweites Mal bestellen.
        if orders is not None and orders.open():
            allowed -= {ORDER_TOOL}
        request = TurnRequest(
            profile=profile,
            workspace=workspace,
            thread_id=thread_id or str(uuid.uuid4()),
            resume=resume,
            message=message,
            mcp_servers=servers,
            model=choice["model"] or None,
            effort=choice["effort"],
            consult=self._consult_service(profile, person) if can_consult else None,
            consulted_by=consulted_by,
            goals=self.goals.folders(profile.id),
            flags=build_flag_tool(profile.id, self.store),
            goal_updates=(
                build_goal_update_tool(profile.id, self.store, self.goals) if heartbeat else None
            ),
            language=language,
            allowed_tools=allowed,
            can_approve=can_approve,
            decisions={item["id"]: item for item in batch} if batch else None,
            paused_tools=frozenset(item["tool"] for item in batch or ()),
            orders=orders,
            routine_offers=RoutineOffers(self.store, profile.id) if can_offer else None,
        )
        return Turn(engine, request)

    # Fragen darf ein Bot nur Bots desselben Besitzers, die auch der Person im Chat offenstehen.
    def _consult_service(self, profile: AgentProfile, person: Person) -> ConsultService:
        """Return how a bot asks other bots, and which ones it may ask."""
        owner = self.people.bot_owner(profile.id)
        others = tuple(
            ConsultBot(id=other.id, name=other.name, tagline=profile_tagline(other))
            for other in self.bots.profiles.values()
            if other.id != profile.id
            and self.people.bot_owner(other.id) == owner
            and self.people.may_use(person, other.id)
        )
        return ConsultService(bots=others, run=self._consult)

    async def _consult(self, asking: AgentProfile, target: ConsultBot, question: str) -> str:
        """Ask the target bot in a conversation of its own and return its answer."""
        profile = self.bots.profiles.get(target.id)
        if profile is None:
            msg = "Bot nicht gefunden"
            raise RuntimeError(msg)
        turn = await self.prepare(
            profile,
            consult_message(asking.name, asking.owner, question),
            consulted_by=asking.name,
        )
        parts: list[str] = []
        error: str | None = None
        async for event in turn.engine.run(turn.request):
            if event.kind == "text":
                parts.append(event.text)
            elif event.kind == "error":
                error = event.text
        if error is not None:
            raise RuntimeError(error)
        answer = "".join(parts).strip()
        if not answer:
            msg = "Keine Antwort erhalten."
            raise RuntimeError(msg)
        return answer
