from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.outputs import ChatGeneration, ChatResult

from harness_api.config import API_ROOT, Settings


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
        "agent_model": "deepseek-v4.1-flash",
        "api_key": None,
        "base_url": "https://opencode.ai/inference/go/openai/v1",
        "data_dir": tmp_path,
        "team_file": API_ROOT / "team.toml",
        "templates_dir": API_ROOT / "agents",
        "catalog_file": API_ROOT / "mcp_catalog.json",
        "web_origin": "http://localhost:3000",
        "public_url": "http://localhost:8000",
    }
    values.update(overrides)
    return Settings(**values)


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return make_settings(tmp_path)
