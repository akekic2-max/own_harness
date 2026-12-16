"""The narrow interface every agent engine implements."""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Protocol

from harness_api.profiles import AgentProfile

EventKind = Literal["text", "activity", "done", "error"]


@dataclass(frozen=True)
class EngineEvent:
    """One piece of a streamed agent answer.

    `text` carries a chunk of the answer, `activity` a short German status line such as
    "Sucht im Web", `done` the end of the turn and `error` a message the user can read.
    """

    kind: EventKind
    text: str = ""


@dataclass(frozen=True)
class TurnRequest:
    """Everything an engine needs to run one turn of a chat."""

    profile: AgentProfile
    workspace: Path
    session_id: str
    resume: bool
    message: str


class AgentEngine(Protocol):
    """Runs agent turns and streams their output."""

    def run(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        """Run one turn and yield its events, ending with `done` or `error`."""
        ...
