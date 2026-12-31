"""The narrow interface every agent engine implements."""

from collections.abc import AsyncIterator, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, Protocol

from langchain_core.tools import BaseTool

from harness_api.consult import ConsultService
from harness_api.fal_orders import OrderBook
from harness_api.profiles import AgentProfile
from harness_api.routine_offer import RoutineOffers

EventKind = Literal["text", "activity", "thread", "done", "error", "media", "consult", "approval"]


@dataclass(frozen=True)
class EngineEvent:
    """One piece of a streamed agent answer.

    `text` carries a chunk of the answer, `activity` a short German status line such as
    "Liest eine Datei", `thread` an engine-assigned thread id (stored so the next turn
    can resume it), `media` a saved library image or video in `data` (`path`, `kind`,
    `name`), `consult` the status of a `frage_bot` call in `data` (`id`, `agent_id`, `name`,
    `question`, `status`, and once finished `answer`), `approval` an app action in `data` that
    is paused until the person decides (see `approvals.approval_card`),
    `done` the end of the turn (also when it paused for approvals) and
    `error` a message the user can read.
    """

    kind: EventKind
    text: str = ""
    data: dict[str, Any] | None = None


@dataclass(frozen=True)
class McpServer:
    """A connected MCP server: display name and neutral config.

    `config` holds either `url` and `headers` (remote server) or `command`, `args` and `env`
    (local server). It contains secrets and is only handed to the engine in memory, never
    written into the agent's folder. `no_approval` names tools that never ask for approval,
    `tools` the only ones the agent gets (empty: all) and `library_tools` the only ones whose
    media goes into the library (empty: every tool that creates something). `hint` tells the
    agent what to know before using the app.
    """

    name: str
    config: dict[str, Any]
    no_approval: tuple[str, ...] = ()
    tools: tuple[str, ...] = ()
    library_tools: tuple[str, ...] = ()
    hint: str = ""


@dataclass(frozen=True)
class TurnRequest:
    """Everything an engine needs to run one turn of a chat.

    `allowed_tools` are app tools the person always allows. `decisions` maps approval ids to
    their decided cards (see `approvals.card_changes`) and continues a paused turn instead of
    sending `message`;
    `paused_tools` names the tools that turn is paused on. With `can_approve=False` nobody can
    answer a card, so tools that need one are not offered. `orders` remembers what the bot orders
    at fal.ai. `goals` maps the slug of each goal the bot works on to its real folder; the engine
    shows it to the bot as `/ziele/<slug>/`. `locked_goals` are those of them whose file another
    bot writes; this one only adds results. `foreign` means the bot of another person asks: the
    engine then keeps this bot's memory and own files out of reach. `goal_tools` are set only while
    the bot works on its goals. `routine_offers` lets the bot offer daily work; it is set only while
    the bot's owner is chatting.
    """

    profile: AgentProfile
    workspace: Path
    thread_id: str
    resume: bool
    message: str
    mcp_servers: dict[str, McpServer] = field(default_factory=dict)
    model: str | None = None
    effort: str | None = None
    consult: ConsultService | None = None
    consulted_by: str | None = None
    foreign: bool = False
    flags: BaseTool | None = None
    goals: Mapping[str, Path] = field(default_factory=dict)
    locked_goals: frozenset[str] = frozenset()
    goal_tools: tuple[BaseTool, ...] = ()
    language: str = "de"
    allowed_tools: frozenset[str] = frozenset()
    can_approve: bool = True
    decisions: Mapping[str, Mapping[str, Any]] | None = None
    paused_tools: frozenset[str] = frozenset()
    orders: OrderBook | None = None
    routine_offers: RoutineOffers | None = None


class AgentEngine(Protocol):
    """Runs agent turns and streams their output."""

    def run(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        """Run one turn and yield its events, ending with `done` or `error`."""
        ...
