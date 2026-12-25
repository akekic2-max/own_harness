"""Which bots are working right now."""

from collections import Counter
from collections.abc import AsyncIterator
from contextlib import aclosing

from harness_api.engine import AgentEngine, EngineEvent, TurnRequest


# Chat, Gruppenchat, Rückfrage eines anderen Bots und tägliche Läufe gehen alle durch `run`. Deshalb
# wird nur hier gezählt und nicht an jeder dieser Stellen einzeln.
class TrackedEngine:
    """Wraps an engine and counts each bot's turns while they run."""

    def __init__(self, engine: AgentEngine, working: Counter[str]) -> None:
        """Count the turns of `engine` in `working`, by bot id."""
        self.engine = engine
        self.working = working

    async def run(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        """Run one turn; the bot counts as working until it ends, fails or is stopped."""
        self.working[request.profile.id] += 1
        try:
            async with aclosing(self.engine.run(request)) as events:
                async for event in events:
                    yield event
        finally:
            self.working[request.profile.id] -= 1
