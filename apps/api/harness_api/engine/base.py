"""The narrow interface every agent engine implements."""

from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, Protocol

from langchain_core.tools import BaseTool

from harness_api.consult import ConsultService
from harness_api.profiles import AgentProfile

EventKind = Literal["text", "activity", "session", "done", "error", "media", "consult"]


@dataclass(frozen=True)
class EngineEvent:
    """One piece of a streamed agent answer.

    `text` carries a chunk of the answer, `activity` a short German status line such as
    "Liest eine Datei", `session` an engine-assigned session id (stored so the next turn
    can resume it), `media` a saved library image or video in `data` (`path`, `kind`,
    `name`), `consult` the status of a `frage_bot` call in `data` (`id`, `agent_id`, `name`,
    `question`, `status`, and once finished `answer`), `done` the end of the turn and
    `error` a message the user can read.
    """

    kind: EventKind
    text: str = ""
    data: dict[str, str] | None = None


@dataclass(frozen=True)
class McpServer:
    """A connected MCP server: display name and neutral config.

    `config` holds either `url` and `headers` (remote server) or `command`, `args` and `env`
    (local server). It contains secrets and is only handed to the engine in memory, never
    written into the agent's folder.
    """

    name: str
    config: dict[str, Any]


@dataclass(frozen=True)
class TurnRequest:
    """Everything an engine needs to run one turn of a chat."""

    profile: AgentProfile
    workspace: Path
    session_id: str
    resume: bool
    message: str
    mcp_servers: dict[str, McpServer] = field(default_factory=dict)
    model: str | None = None
    effort: str | None = None
    consult: ConsultService | None = None
    consulted_by: str | None = None
    flags: BaseTool | None = None
    goal_updates: BaseTool | None = None
    language: str = "de"


class AgentEngine(Protocol):
    """Runs agent turns and streams their output."""

    def run(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        """Run one turn and yield its events, ending with `done` or `error`."""
        ...
