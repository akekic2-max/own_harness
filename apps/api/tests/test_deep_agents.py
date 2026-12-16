from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.config import Settings
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from tests.conftest import ScriptedModel, make_settings


@pytest.fixture
def model() -> ScriptedModel:
    return ScriptedModel(
        replies=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "read_file",
                            "args": {"file_path": "/skills/wettbewerber-vergleich/SKILL.md"},
                            "id": "call-1",
                        }
                    ],
                ),
                AIMessage(content="Hier ist der Vergleich."),
                AIMessage(content="Zweite Antwort."),
            ]
        ),
        prompts=[],
    )


@pytest.fixture
def client(tmp_path: Path, model: ScriptedModel) -> Iterator[TestClient]:
    settings: Settings = make_settings(tmp_path, engine="deepagents")
    engine = DeepAgentsEngine(settings.agent_model, InMemorySaver())
    engine.model = model  # type: ignore[assignment]
    with TestClient(create_app(settings, engine)) as test_client:
        yield test_client


def test_deep_agent_uses_folder_memory_skills_and_subagents(
    client: TestClient, model: ScriptedModel
) -> None:
    chat = client.post("/api/agents/konkurrenz/chats").json()
    response = client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Vergleich"})

    assert "event: activity" in response.text
    assert "Hier ist der Vergleich." in response.text
    assert response.text.rstrip().endswith('event: done\ndata: {"text": ""}')

    system_prompt = str(model.prompts[0][0].content)
    assert "Konkurrenzanalyse-Agent" in system_prompt  # AGENTS.md loaded as memory
    assert "wettbewerber-vergleich" in system_prompt  # skill listed
    assert "web-recherche" in system_prompt  # subagent offered to the task tool


def test_deep_agent_keeps_history_between_turns(client: TestClient, model: ScriptedModel) -> None:
    chat = client.post("/api/agents/konkurrenz/chats").json()
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Erste Frage"})
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Zweite Frage"})

    contents = [str(m.content) for m in model.prompts[-1]]
    assert any("Erste Frage" in c for c in contents)
    assert any("Zweite Frage" in c for c in contents)


def test_server_side_web_search_shows_activity() -> None:
    from langchain_core.messages import AIMessageChunk

    from harness_api.engine.deep_agents import events_from_chunk

    chunk = AIMessageChunk(
        content=[{"type": "server_tool_use", "name": "web_search", "id": "s1", "index": 0}]
    )
    assert [e.text for e in events_from_chunk(chunk, {"checkpoint_ns": "model:1"})] == [
        "Sucht im Web"
    ]
    assert events_from_chunk(chunk, {"checkpoint_ns": "tools:1|model:2"}) == []


def test_deep_agent_calls_connected_mcp_tool(tmp_path: Path) -> None:
    import sys

    from harness_api.engine.base import McpServer, TurnRequest
    from harness_api.profiles import load_profiles
    from harness_api.workspace import prepare_workspace

    settings = make_settings(tmp_path, engine="deepagents")
    profile = load_profiles(settings.team_file, settings.templates_dir)["kampagnen"]
    script = str(Path(__file__).parent / "echo_mcp_server.py")
    server = McpServer("Echo", {"command": sys.executable, "args": [script], "env": {}})
    model = ScriptedModel(
        replies=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[{"name": "demo_echo", "args": {"text": "hallo"}, "id": "c1"}],
                ),
                AIMessage(content="Fertig."),
            ]
        ),
        prompts=[],
    )
    engine = DeepAgentsEngine("unused", InMemorySaver())
    engine.model = model  # type: ignore[assignment]
    request = TurnRequest(
        profile, prepare_workspace(tmp_path, profile), "t", False, "x", {"demo": server}
    )

    async def collect() -> list[str]:
        return [f"{e.kind}:{e.text}" async for e in engine.run(request)]

    import asyncio

    events = asyncio.run(collect())
    assert "activity:Nutzt Echo" in events
    assert events[-1] == "done:"
    tool_result = model.prompts[-1][-1]
    assert "echo: hallo" in str(tool_result.content)
