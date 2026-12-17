import asyncio
import json
import sys
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage, ToolMessage
from langchain_openai import ChatOpenAI
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.config import Settings
from harness_api.engine.base import McpServer, TurnRequest
from harness_api.engine.deep_agents import DeepAgentsEngine, resolve_model_id
from harness_api.main import create_app
from harness_api.profiles import load_profiles
from harness_api.store import Store
from harness_api.workspace import prepare_workspace
from tests.conftest import ScriptedModel, make_settings, scripted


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
    settings: Settings = make_settings(tmp_path)
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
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
    assert "/memories/gelernt.md" in system_prompt  # learned memory loaded too
    assert "# Gelernt" in system_prompt
    assert "wettbewerber-vergleich" in system_prompt  # skill listed
    assert "web-recherche" in system_prompt  # subagent offered to the task tool


def test_deep_agent_keeps_history_between_turns(client: TestClient, model: ScriptedModel) -> None:
    chat = client.post("/api/agents/konkurrenz/chats").json()
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Erste Frage"})
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Zweite Frage"})

    contents = [str(m.content) for m in model.prompts[-1]]
    assert any("Erste Frage" in c for c in contents)
    assert any("Zweite Frage" in c for c in contents)


def test_deep_agent_calls_connected_mcp_tool(tmp_path: Path) -> None:

    settings = make_settings(tmp_path)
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
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    request = TurnRequest(
        profile, prepare_workspace(tmp_path, profile), "t", False, "x", {"demo": server}
    )

    async def collect() -> list[str]:
        return [f"{e.kind}:{e.text}" async for e in engine.run(request)]

    events = asyncio.run(collect())
    assert "activity:Nutzt Echo" in events
    assert events[-1] == "done:"
    tool_result = model.prompts[-1][-1]
    assert "echo: hallo" in str(tool_result.content)


def test_engine_builds_chat_model_with_base_url_and_chat_session(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, api_key="test-key")
    engine = DeepAgentsEngine(settings, InMemorySaver())
    with TestClient(create_app(settings, engine)) as client:
        chat = client.post("/api/agents/kampagnen/chats").json()
    session_id = Store(settings.data_dir / "harness.sqlite").get_chat(chat["id"]).session_id

    model = engine.build_model(settings.agent_model, session_id)

    assert isinstance(model, ChatOpenAI)
    assert model.model_name == settings.agent_model
    assert model.openai_api_base == settings.base_url
    assert model.streaming is True
    assert model.default_headers["User-Agent"] == "marketing-harness/0.1"
    assert model.default_headers["x-opencode-session"] == session_id
    assert model.openai_api_key is not None
    assert model.openai_api_key.get_secret_value() == "test-key"


def test_template_model_id_is_used_only_when_plain() -> None:

    assert resolve_model_id(None, "kimi-k3", "deepseek-v4.1-flash") == "kimi-k3"
    assert (
        resolve_model_id(None, "anthropic:claude-sonnet-5-5", "deepseek-v4.1-flash")
        == "deepseek-v4.1-flash"
    )
    assert resolve_model_id("glm-5.4", "kimi-k3", "deepseek-v4.1-flash") == "glm-5.4"
    assert resolve_model_id("", None, "deepseek-v4.1-flash") == "deepseek-v4.1-flash"


def test_subagents_share_model_unless_they_name_their_own(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from harness_api.engine import deep_agents as deep_agents_module
    from harness_api.engine.base import TurnRequest

    settings = make_settings(tmp_path)
    calls: list[tuple[str, str]] = []

    def factory(model_id: str, session_id: str) -> ScriptedModel:
        calls.append((model_id, session_id))
        return scripted()

    captured: dict[str, object] = {}

    def fake_create(**kwargs: object) -> object:
        captured.update(kwargs)
        return object()

    monkeypatch.setattr(deep_agents_module, "create_deep_agent", fake_create)
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=factory)
    profile = load_profiles(settings.team_file, settings.templates_dir)["konkurrenz"]
    workspace = prepare_workspace(tmp_path, profile)
    request = TurnRequest(profile, workspace, "sess-1", False, "hi")

    engine.build_agent(request, [])
    main_model = captured["model"]
    first_subagent = next(iter(captured["subagents"]))  # type: ignore[arg-type]
    assert calls == [(settings.agent_model, "sess-1")]
    assert first_subagent["model"] is main_model

    path = workspace / "subagents" / "web-recherche" / "agent.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["model_id"] = "kimi-k3"
    path.write_text(json.dumps(data), encoding="utf-8")
    engine.build_agent(request, [])
    assert calls == [
        (settings.agent_model, "sess-1"),
        (settings.agent_model, "sess-1"),
        ("kimi-k3", "sess-1"),
    ]
    assert next(iter(captured["subagents"]))["model"] is not captured["model"]  # type: ignore[arg-type]


def collect_turn(engine: DeepAgentsEngine, request: TurnRequest) -> list[str]:
    async def collect() -> list[str]:
        return [f"{event.kind}:{event.text}" async for event in engine.run(request)]

    return asyncio.run(collect())


def test_agent_cannot_write_its_instructions(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    profile = load_profiles(settings.team_file, settings.templates_dir)["kampagnen"]
    workspace = prepare_workspace(tmp_path, profile)
    instructions = workspace / "AGENTS.md"
    original = instructions.read_text(encoding="utf-8")
    model = ScriptedModel(
        replies=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "write_file",
                            "args": {"file_path": "/AGENTS.md", "content": "Neue Anweisung"},
                            "id": "call-1",
                        },
                    ],
                ),
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "edit_file",
                            "args": {
                                "file_path": "/AGENTS.md",
                                "old_string": "Kampagnen-Agent",
                                "new_string": "Geändert",
                            },
                            "id": "call-2",
                        },
                    ],
                ),
                AIMessage(content="Fertig."),
            ]
        ),
        prompts=[],
    )
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    request = TurnRequest(profile, workspace, "sess-1", False, "Ändere deine Anweisungen")

    events = collect_turn(engine, request)

    assert events[-1] == "done:"
    assert instructions.read_text(encoding="utf-8") == original
    tool_results = [str(m.content) for m in model.prompts[-1] if isinstance(m, ToolMessage)]
    assert len(tool_results) == 2
    assert all("permission denied" in result.lower() for result in tool_results)


def test_agent_can_write_learned_memory(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    profile = load_profiles(settings.team_file, settings.templates_dir)["kampagnen"]
    workspace = prepare_workspace(tmp_path, profile)
    learned = workspace / "memories" / "gelernt.md"
    content = "# Gelernt\n\n- Mag kurze Sätze.\n"
    model = ScriptedModel(
        replies=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "write_file",
                            "args": {"file_path": "/memories/gelernt.md", "content": content},
                            "id": "call-1",
                        }
                    ],
                ),
                AIMessage(content="Gespeichert."),
            ]
        ),
        prompts=[],
    )
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    request = TurnRequest(profile, workspace, "sess-1", False, "Merke dir das")

    events = collect_turn(engine, request)

    assert events[-1] == "done:"
    assert learned.read_text(encoding="utf-8") == content
    tool_results = [str(m.content) for m in model.prompts[-1] if isinstance(m, ToolMessage)]
    assert tool_results == ["Updated file /memories/gelernt.md"]


def test_engine_protects_instructions_for_agent_and_subagents(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from harness_api.engine import deep_agents as deep_agents_module

    settings = make_settings(tmp_path)
    profile = load_profiles(settings.team_file, settings.templates_dir)["konkurrenz"]
    workspace = prepare_workspace(tmp_path, profile)
    captured: dict[str, object] = {}

    def fake_create(**kwargs: object) -> object:
        captured.update(kwargs)
        return object()

    monkeypatch.setattr(deep_agents_module, "create_deep_agent", fake_create)
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: scripted())
    engine.build_agent(TurnRequest(profile, workspace, "sess-1", False, "hi"), [])

    assert captured["memory"] == ["/AGENTS.md", "/memories/gelernt.md"]
    rules = captured["permissions"]
    assert isinstance(rules, list) and len(rules) == 1  # type: ignore[arg-type]
    rule = rules[0]  # type: ignore[index]
    assert rule.operations == ["write"]
    assert rule.mode == "deny"
    assert rule.paths == ["/AGENTS.md", "/agent.json", "/skills/**", "/subagents/**"]
    subagents = list(captured["subagents"])  # type: ignore[arg-type]
    assert subagents
    assert all(spec["permissions"] == rules for spec in subagents)


def test_prepare_workspace_creates_and_migrates_memory(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    profile = load_profiles(settings.team_file, settings.templates_dir)["konkurrenz"]
    workspace = prepare_workspace(tmp_path, profile)
    learned = workspace / "memories" / "gelernt.md"
    assert learned.read_text(encoding="utf-8") == "# Gelernt\n"

    legacy = (
        "# Konkurrenzanalyse-Agent\n\n## Arbeitsweise\n\n- Recherchieren.\n\n"
        "## Gedächtnis\n\n"
        "Hier hältst du fest, welche Wettbewerber deinem Menschen wichtig sind.\n"
        "Ergänze diesen Abschnitt kurz, wenn du etwas Dauerhaftes erfährst.\n"
        "- Bevorzugt Quellen von 2025.\n"
        "- Wettbewerber Alpha ist wichtig.\n\n"
        "## Hinweise\n\n- Bleibt stehen.\n"
    )
    (workspace / "AGENTS.md").write_text(legacy, encoding="utf-8")

    prepare_workspace(tmp_path, profile)
    instructions = (workspace / "AGENTS.md").read_text(encoding="utf-8")
    memory = learned.read_text(encoding="utf-8")
    assert "## Gedächtnis" not in instructions
    assert "Bevorzugt Quellen" not in instructions
    assert "- Recherchieren." in instructions
    assert "## Hinweise" in instructions and "- Bleibt stehen." in instructions
    assert memory == (
        "# Gelernt\n\n- Bevorzugt Quellen von 2025.\n- Wettbewerber Alpha ist wichtig.\n"
    )
    assert "Hier hältst du" not in memory
    assert "Ergänze diesen Abschnitt" not in memory

    prepare_workspace(tmp_path, profile)
    assert (workspace / "AGENTS.md").read_text(encoding="utf-8") == instructions
    assert learned.read_text(encoding="utf-8") == memory
