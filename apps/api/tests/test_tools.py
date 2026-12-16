import json
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from harness_api.config import Settings
from harness_api.engine.base import TurnRequest
from harness_api.engine.claude_cli import ClaudeCliEngine
from harness_api.main import create_app


class RecordingEngine(ClaudeCliEngine):
    def __init__(self, claude_bin: str) -> None:
        super().__init__(claude_bin)
        self.requests: list[TurnRequest] = []

    def run(self, request: TurnRequest):  # type: ignore[override]
        self.requests.append(request)
        return super().run(request)


@pytest.fixture
def engine(settings: Settings) -> RecordingEngine:
    return RecordingEngine(settings.claude_bin)


@pytest.fixture
def client(settings: Settings, engine: RecordingEngine) -> Iterator[TestClient]:
    with TestClient(create_app(settings, engine)) as test_client:
        yield test_client


def test_catalog_lists_tools_without_server_commands(client: TestClient) -> None:
    tools = client.get("/api/tools").json()
    notion = next(t for t in tools if t["key"] == "notion")
    assert notion["fields"][0]["name"] == "NOTION_TOKEN"
    assert "server" not in notion


def test_connect_requires_fields(client: TestClient) -> None:
    response = client.put("/api/agents/kampagnen/tools/notion", json={"values": {}})
    assert response.status_code == 422


def test_connected_tools_are_per_agent_and_reach_the_cli(
    client: TestClient, engine: RecordingEngine, tmp_path: Path
) -> None:
    client.put("/api/agents/kampagnen/tools/notion", json={"values": {"NOTION_TOKEN": "secret"}})
    client.post(
        "/api/agents/kampagnen/tools/custom",
        json={"name": "Unser CRM", "url": "https://crm.example.com/mcp", "token": "t"},
    )
    assert [t["name"] for t in client.get("/api/agents/kampagnen/tools").json()] == [
        "Notion",
        "Unser CRM",
    ]
    assert client.get("/api/agents/visuals/tools").json() == []

    chat = client.post("/api/agents/kampagnen/chats").json()
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "hi"})
    request = engine.requests[-1]
    command = engine.build_command(request)
    config = json.loads(Path(command[command.index("--mcp-config") + 1]).read_text())
    assert config["mcpServers"]["notion"]["env"] == {"NOTION_TOKEN": "secret"}
    assert config["mcpServers"]["custom_unser_crm"]["headers"] == {"Authorization": "Bearer t"}
    assert "mcp__notion" in command
    # Secrets stay outside the agent's own folder.
    assert not list((tmp_path / "agents" / "kampagnen").rglob("*mcp*.json"))

    client.delete("/api/agents/kampagnen/tools/notion")
    assert [t["key"] for t in client.get("/api/agents/kampagnen/tools").json()] == [
        "custom_unser_crm"
    ]


def test_deep_agents_labels_mcp_tools() -> None:
    from langchain_core.messages import AIMessage

    from harness_api.engine.base import McpServer
    from harness_api.engine.deep_agents import ACTIVITY_LABELS, events_from_chunk, mcp_labels

    labels = {**ACTIVITY_LABELS, **mcp_labels({"notion": McpServer("Notion", {})})}
    chunk = AIMessage(content="", tool_calls=[{"name": "notion_search", "args": {}, "id": "1"}])
    assert events_from_chunk(chunk, {}, labels)[0].text == "Nutzt Notion"
