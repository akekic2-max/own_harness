import asyncio
import threading
from collections.abc import AsyncIterator, Callable, Iterator
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.outputs import ChatGeneration, ChatResult

from harness_api.config import API_ROOT, Settings
from harness_api.engine import EngineEvent, TurnRequest


class ScriptedModel(BaseChatModel):
    """Chat model that replies with a fixed list of messages and records prompts."""

    replies: Iterator[AIMessage]
    prompts: list[list[BaseMessage]] = []  # noqa: RUF012

    @property
    def _llm_type(self) -> str:
        return "scripted"

    def bind_tools(self, tools: Any, **kwargs: Any) -> "ScriptedModel":
        return self

    def _generate(self, messages: list[BaseMessage], *args: Any, **kwargs: Any) -> ChatResult:
        self.prompts.append(messages)
        return ChatResult(generations=[ChatGeneration(message=next(self.replies))])


def scripted(*replies: str | AIMessage) -> ScriptedModel:
    """Build a scripted model that replays the replies, then keeps answering 'Fertig.'."""

    def generate() -> Iterator[AIMessage]:
        for reply in replies:
            yield AIMessage(content=reply) if isinstance(reply, str) else reply
        while True:
            yield AIMessage(content="Fertig.")

    return ScriptedModel(replies=generate(), prompts=[])


def make_settings(tmp_path: Path, **overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "admin_name": "Alex",
        "agent_model": "deepseek-v4.1-flash",
        "api_key": None,
        "base_url": "https://opencode.ai/inference/go/openai/v1",
        "data_dir": tmp_path,
        "team_file": API_ROOT / "team.toml",
        "templates_dir": API_ROOT / "agents",
        "catalog_file": API_ROOT / "mcp_catalog.json",
        "web_origin": "http://localhost:3000",
    }
    values.update(overrides)
    return Settings(**values)


# Auf manchen Rechnern ist Claude Code installiert. Tests dürfen es nie wirklich starten.
@pytest.fixture(autouse=True)
def no_claude(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("harness_api.providers.find_claude", lambda: None)
    monkeypatch.setattr("harness_api.engine.claude_code.find_claude", lambda: None)
    monkeypatch.setattr("harness_api.claude_model.find_claude", lambda: None)


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return make_settings(tmp_path)


class PausingEngine:
    """Meldet erst `first` und wartet danach, bis der Test die Antwort zu Ende laufen lässt."""

    def __init__(self) -> None:
        self.requests: list[TurnRequest] = []
        self.first = EngineEvent("text", "Anfang. ")
        self.failure: Exception | None = None
        self.waiting = threading.Event()
        self.release = threading.Event()
        self.release.set()

    async def run(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        self.requests.append(request)
        yield self.first
        self.waiting.set()
        # Mit Zeitlimit: Lässt die App eine Anfrage zu viel durch, soll der Test scheitern statt
        # für immer zu warten.
        async with asyncio.timeout(5):
            while not self.release.is_set():
                await asyncio.sleep(0.01)
        if self.failure:
            raise self.failure
        yield EngineEvent("text", "Ende.")
        yield EngineEvent("done")


@contextmanager
def answering(engine: PausingEngine, ask: Callable[[], Any]) -> Iterator[Future[Any]]:
    """Halte eine Antwort mittendrin an, solange der Block läuft."""
    engine.waiting.clear()
    engine.release.clear()
    with ThreadPoolExecutor(1) as pool:
        sent = pool.submit(ask)
        try:
            assert engine.waiting.wait(5)
            yield sent
        finally:
            engine.release.set()
        sent.result(5)
