import asyncio
import json
import shutil
import sys
from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path

import pytest
from deepagents.backends import CompositeBackend
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage, ToolMessage
from langchain_openai import ChatOpenAI
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.config import Settings
from harness_api.engine.base import McpServer, TurnRequest
from harness_api.engine.deep_agents import DeepAgentsEngine, resolve_model_id
from harness_api.goals import write_goal
from harness_api.knowledge import add_document, bot_memory_path, user_memory_path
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
    assert "Konkurrenzanalyse-Agent" in system_prompt  # instructions.md loaded as memory
    assert "/instructions.md" in system_prompt
    assert "/wissen/organization_memory.md" in system_prompt
    assert "/memories/user/AGENTS.md" in system_prompt
    assert "/nutzer/" not in system_prompt
    assert "# Unternehmensregeln" in system_prompt  # company rules loaded as memory
    assert "# Gedächtnis von Konkurrenz-Agent" in system_prompt  # bot memory loaded
    assert "wettbewerber-vergleich" in system_prompt  # skill listed
    assert "web-recherche" in system_prompt  # subagent offered to the task tool


def test_deep_agent_loads_brand_profile_memory(
    client: TestClient, model: ScriptedModel, tmp_path: Path
) -> None:
    brand_file = tmp_path / "wissen" / "markenprofil.md"
    brand_file.parent.mkdir(parents=True, exist_ok=True)
    brand_file.write_text("# Markenprofil\n\n- **Oswald** – Headlines\n", encoding="utf-8")
    chat = client.post("/api/agents/konkurrenz/chats").json()
    response = client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Marke"})

    assert response.status_code == 200
    system_prompt = str(model.prompts[0][0].content)
    assert "/wissen/markenprofil.md" in system_prompt
    assert "Oswald" in system_prompt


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


def test_engine_builds_chat_model_with_base_url_and_chat_thread(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, api_key="test-key")
    engine = DeepAgentsEngine(settings, InMemorySaver())
    with TestClient(create_app(settings, engine)) as client:
        chat = client.post("/api/agents/kampagnen/chats").json()
    thread_id = Store(settings.data_dir / "harness.sqlite").get_chat(chat["id"]).thread_id

    model = engine.build_model(settings.agent_model, thread_id)

    assert isinstance(model, ChatOpenAI)
    assert model.model_name == settings.agent_model
    assert model.openai_api_base == settings.base_url
    assert model.streaming is True
    assert model.default_headers["User-Agent"] == "marketing-harness/0.1"
    assert model.default_headers["x-opencode-session"] == thread_id
    assert model.openai_api_key is not None
    assert model.openai_api_key.get_secret_value() == "test-key"
    assert model.reasoning_effort is None
    assert "reasoning_effort" not in model.model_fields_set


def test_engine_passes_reasoning_effort_only_when_set(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, api_key="test-key")
    engine = DeepAgentsEngine(settings, InMemorySaver())

    with_effort = engine.build_model("deepseek-v4.1-flash", "sess-1", "high")
    without_effort = engine.build_model("deepseek-v4.1-flash", "sess-1")

    assert isinstance(with_effort, ChatOpenAI)
    assert with_effort.reasoning_effort == "high"
    assert isinstance(without_effort, ChatOpenAI)
    assert "reasoning_effort" not in without_effort.model_fields_set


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
    calls: list[tuple[str, str, str | None]] = []

    def factory(model_id: str, thread_id: str, effort: str | None) -> ScriptedModel:
        calls.append((model_id, thread_id, effort))
        return scripted()

    captured: dict[str, object] = {}

    def fake_create(**kwargs: object) -> object:
        captured.update(kwargs)
        return object()

    monkeypatch.setattr(deep_agents_module, "create_deep_agent", fake_create)
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=factory)
    profile = load_profiles(settings.team_file, settings.templates_dir)["konkurrenz"]
    workspace = prepare_workspace(tmp_path, profile)
    request = TurnRequest(profile, workspace, "sess-1", False, "hi", effort="high")

    engine.build_agent(request, [])
    main_model = captured["model"]
    first_subagent = next(iter(captured["subagents"]))  # type: ignore[arg-type]
    assert calls == [(settings.agent_model, "sess-1", "high")]
    assert first_subagent["model"] is main_model

    path = workspace / "subagents" / "web-recherche" / "agent.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["model_id"] = "kimi-k3"
    path.write_text(json.dumps(data), encoding="utf-8")
    engine.build_agent(request, [])
    assert calls == [
        (settings.agent_model, "sess-1", "high"),
        (settings.agent_model, "sess-1", "high"),
        ("kimi-k3", "sess-1", None),
    ]
    assert next(iter(captured["subagents"]))["model"] is not captured["model"]  # type: ignore[arg-type]

    data["model_id"] = settings.agent_model
    path.write_text(json.dumps(data), encoding="utf-8")
    engine.build_agent(request, [])
    assert calls[-2:] == [
        (settings.agent_model, "sess-1", "high"),
        (settings.agent_model, "sess-1", "high"),
    ]


def collect_turn(engine: DeepAgentsEngine, request: TurnRequest) -> list[str]:
    async def collect() -> list[str]:
        return [f"{event.kind}:{event.text}" async for event in engine.run(request)]

    return asyncio.run(collect())


def test_agent_cannot_write_its_instructions(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    profile = load_profiles(settings.team_file, settings.templates_dir)["kampagnen"]
    workspace = prepare_workspace(tmp_path, profile)
    instructions = workspace / "instructions.md"
    original = instructions.read_text(encoding="utf-8")
    model = ScriptedModel(
        replies=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "write_file",
                            "args": {"file_path": "/instructions.md", "content": "Neue Anweisung"},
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
                                "file_path": "/instructions.md",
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


def test_agent_can_write_bot_memory(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    profile = load_profiles(settings.team_file, settings.templates_dir)["kampagnen"]
    workspace = prepare_workspace(tmp_path, profile)
    learned = bot_memory_path(workspace)
    assert learned.read_text(encoding="utf-8") == "# Gedächtnis von Kampagnen-Agent\n"
    content = "# Gedächtnis von Kampagnen-Agent\n\n- Mag kurze Sätze.\n"
    model = ScriptedModel(
        replies=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "write_file",
                            "args": {"file_path": "/memories/user/AGENTS.md", "content": content},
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
    assert learned == workspace / "memories" / "user" / "AGENTS.md"
    assert learned.read_text(encoding="utf-8") == content
    tool_results = [str(m.content) for m in model.prompts[-1] if isinstance(m, ToolMessage)]
    assert tool_results == ["Updated file /memories/user/AGENTS.md"]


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

    assert captured["memory"] == [
        "/instructions.md",
        "/wissen/organization_memory.md",
        "/wissen/markenprofil.md",
        "/memories/user/AGENTS.md",
        "/memories/user/buffer.md",
    ]
    backend = captured["backend"]
    assert isinstance(backend, CompositeBackend)
    assert set(backend.routes) == {"/wissen/"}
    rules = captured["permissions"]
    assert isinstance(rules, list) and len(rules) == 1  # type: ignore[arg-type]
    rule = rules[0]  # type: ignore[index]
    assert rule.operations == ["write"]
    assert rule.mode == "deny"
    assert rule.paths == [
        "/instructions.md",
        "/agent.json",
        "/skills/**",
        "/subagents/**",
        "/wissen/**",
    ]
    subagents = list(captured["subagents"])  # type: ignore[arg-type]
    assert subagents
    assert all(spec["permissions"] == rules for spec in subagents)


def test_prepare_workspace_creates_and_migrates_memory(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    profile = load_profiles(settings.team_file, settings.templates_dir)["konkurrenz"]
    workspace = prepare_workspace(tmp_path, profile)
    bot_memory = bot_memory_path(workspace)
    assert bot_memory.read_text(encoding="utf-8") == "# Gedächtnis von Konkurrenz-Agent\n"
    assert (tmp_path / "wissen" / "organization_memory.md").read_text(encoding="utf-8") == (
        "# Unternehmensregeln\n"
    )
    assert not (workspace / "memories" / "gelernt.md").exists()

    legacy = (
        "# Konkurrenzanalyse-Agent\n\n## Arbeitsweise\n\n- Recherchieren.\n\n"
        "## Gedächtnis\n\n"
        "Hier hältst du fest, welche Wettbewerber deinem Menschen wichtig sind.\n"
        "Ergänze diesen Abschnitt kurz, wenn du etwas Dauerhaftes erfährst.\n"
        "- Bevorzugt Quellen von 2025.\n"
        "- Wettbewerber Alpha ist wichtig.\n\n"
        "## Hinweise\n\n- Bleibt stehen.\n"
    )
    (workspace / "instructions.md").write_text(legacy, encoding="utf-8")

    prepare_workspace(tmp_path, profile)
    instructions = (workspace / "instructions.md").read_text(encoding="utf-8")
    memory = bot_memory.read_text(encoding="utf-8")
    assert "## Gedächtnis" not in instructions
    assert "Bevorzugt Quellen" not in instructions
    assert "- Recherchieren." in instructions
    assert "## Hinweise" in instructions and "- Bleibt stehen." in instructions
    assert memory == (
        "# Gedächtnis von Konkurrenz-Agent\n\n"
        "- Bevorzugt Quellen von 2025.\n"
        "- Wettbewerber Alpha ist wichtig.\n"
    )
    assert "Hier hältst du" not in memory
    assert "Ergänze diesen Abschnitt" not in memory
    assert (workspace / "memories" / "gelernt.migrated.md").is_file()
    assert not (workspace / "memories" / "gelernt.md").exists()

    prepare_workspace(tmp_path, profile)
    assert (workspace / "instructions.md").read_text(encoding="utf-8") == instructions
    assert bot_memory.read_text(encoding="utf-8") == memory


def test_prepare_workspace_renames_agents_md_to_instructions(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    profile = load_profiles(settings.team_file, settings.templates_dir)["konkurrenz"]
    workspace = prepare_workspace(tmp_path, profile)
    subagent = workspace / "subagents" / "web-recherche"
    (workspace / "instructions.md").rename(workspace / "AGENTS.md")
    (subagent / "instructions.md").rename(subagent / "AGENTS.md")
    (workspace / "AGENTS.md").write_text("# Alte Rolle\n", encoding="utf-8")
    (subagent / "AGENTS.md").write_text("# Alter Subagent\n", encoding="utf-8")

    prepare_workspace(tmp_path, profile)

    assert not (workspace / "AGENTS.md").exists()
    assert (workspace / "instructions.md").read_text(encoding="utf-8") == "# Alte Rolle\n"
    assert not (subagent / "AGENTS.md").exists()
    assert (subagent / "instructions.md").read_text(encoding="utf-8") == "# Alter Subagent\n"
    prepare_workspace(tmp_path, profile)
    assert (workspace / "instructions.md").read_text(encoding="utf-8") == "# Alte Rolle\n"
    assert (subagent / "instructions.md").read_text(encoding="utf-8") == "# Alter Subagent\n"


def test_prepare_workspace_migrates_owner_memory_and_gelernt_into_bot_memory(
    tmp_path: Path,
) -> None:
    settings = make_settings(tmp_path)
    loaded = load_profiles(settings.team_file, settings.templates_dir)
    profiles = {key: replace(item, owner="Alex") for key, item in loaded.items()}
    owner_memory = user_memory_path(tmp_path, "Alex")
    owner_memory.parent.mkdir(parents=True, exist_ok=True)
    owner_memory.write_text(
        "# Gelernt über Alex\n\n- Mag kurze Sätze.\n- Duzt Kunden.\n", encoding="utf-8"
    )
    workspace = tmp_path / "agents" / "kampagnen"
    shutil.copytree(profiles["kampagnen"].template.path, workspace)
    learned = workspace / "memories" / "gelernt.md"
    learned.parent.mkdir(parents=True, exist_ok=True)
    learned.write_text("# Gelernt\n\n- Nutzt gern Beispiele.\n", encoding="utf-8")

    prepare_workspace(tmp_path, profiles["kampagnen"])

    memory_path = bot_memory_path(workspace)
    memory = memory_path.read_text(encoding="utf-8")
    assert memory == (
        "# Gedächtnis von Kampagnen-Agent\n\n"
        "- Mag kurze Sätze.\n"
        "- Duzt Kunden.\n"
        "- Nutzt gern Beispiele.\n"
    )
    assert not learned.exists()
    assert (workspace / "memories" / "gelernt.migrated.md").is_file()
    assert owner_memory.read_text(encoding="utf-8") == (
        "# Gelernt über Alex\n\n- Mag kurze Sätze.\n- Duzt Kunden.\n"
    )
    # A bot whose workspace did not exist yet is new and starts with an empty memory.
    visuals = prepare_workspace(tmp_path, profiles["visuals"])
    assert bot_memory_path(visuals).read_text(encoding="utf-8") == (
        "# Gedächtnis von Visuals-Agent\n"
    )
    # Existing bot memory is never overwritten again.
    memory_path.write_text("# Gedächtnis von Kampagnen-Agent\n\n- Eigener Stand.\n")
    prepare_workspace(tmp_path, profiles["kampagnen"])
    assert memory_path.read_text(encoding="utf-8") == (
        "# Gedächtnis von Kampagnen-Agent\n\n- Eigener Stand.\n"
    )


def test_engine_knowledge_is_read_only_and_bot_memory_is_writable(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    profile = load_profiles(settings.team_file, settings.templates_dir)["kampagnen"]
    workspace = prepare_workspace(tmp_path, profile)
    rules = tmp_path / "wissen" / "organization_memory.md"
    rules.write_text("# Unternehmensregeln\n\n- Immer freundlich.\n", encoding="utf-8")
    entry = add_document(tmp_path, "Leitfaden.txt", b"Unsere Marke spricht klar.")
    document = tmp_path / "wissen" / "dokumente" / entry["text"]
    original_document = document.read_text(encoding="utf-8")
    other_document = tmp_path / "wissen" / "dokumente" / "x.md"
    other_document.write_text("Alt", encoding="utf-8")
    memory_file = bot_memory_path(workspace)
    new_memory = "# Gedächtnis von Kampagnen-Agent\n\n- Bevorzugt Duzen.\n"
    model = ScriptedModel(
        replies=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "write_file",
                            "args": {
                                "file_path": "/wissen/organization_memory.md",
                                "content": "Geändert",
                            },
                            "id": "c1",
                        },
                        {
                            "name": "write_file",
                            "args": {"file_path": "/wissen/dokumente/x.md", "content": "Neu"},
                            "id": "c2",
                        },
                    ],
                ),
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "write_file",
                            "args": {
                                "file_path": "/memories/user/AGENTS.md",
                                "content": new_memory,
                            },
                            "id": "c3",
                        }
                    ],
                ),
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "read_file",
                            "args": {"file_path": f"/wissen/dokumente/{entry['text']}"},
                            "id": "c4",
                        }
                    ],
                ),
                AIMessage(content="Fertig."),
            ]
        ),
        prompts=[],
    )
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    request = TurnRequest(profile, workspace, "sess-1", False, "Prüfe die Wissensbasis")

    events = collect_turn(engine, request)

    assert events[-1] == "done:"
    tool_results = [str(m.content) for m in model.prompts[-1] if isinstance(m, ToolMessage)]
    assert len(tool_results) == 4
    assert all("permission denied" in result.lower() for result in tool_results[:2])
    assert "Updated file /memories/user/AGENTS.md" in tool_results[2]
    assert "Unsere Marke spricht klar." in tool_results[3]
    assert rules.read_text(encoding="utf-8") == "# Unternehmensregeln\n\n- Immer freundlich.\n"
    assert other_document.read_text(encoding="utf-8") == "Alt"
    assert document.read_text(encoding="utf-8") == original_document
    assert memory_file.read_text(encoding="utf-8") == new_memory


def test_legacy_memory_migration_is_idempotent(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    profile = load_profiles(settings.team_file, settings.templates_dir)["visuals"]
    workspace = prepare_workspace(tmp_path, profile)
    legacy = workspace / "memories" / "gelernt.md"
    legacy.parent.mkdir(parents=True, exist_ok=True)
    legacy.write_text("# Gelernt\n\n- Nutzt gern kurze Sätze.\n", encoding="utf-8")

    prepare_workspace(tmp_path, profile)
    prepare_workspace(tmp_path, profile)

    memory = bot_memory_path(workspace).read_text(encoding="utf-8")
    assert memory == "# Gedächtnis von Visuals-Agent\n\n- Nutzt gern kurze Sätze.\n"
    assert not legacy.exists()
    assert (workspace / "memories" / "gelernt.migrated.md").is_file()


def test_build_agent_memory_includes_goal_files(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from harness_api.engine import deep_agents as deep_agents_module

    settings = make_settings(tmp_path)
    profile = load_profiles(settings.team_file, settings.templates_dir)["kampagnen"]
    workspace = prepare_workspace(tmp_path, profile)
    write_goal(
        workspace,
        "Newsletter-Rhythmus",
        "Jeden Monat erscheint ein fertiger Newsletter.",
        "Redaktionsplan mit der Person abstimmen.",
    )
    write_goal(
        workspace,
        "Reichweite steigern",
        "Die Öffnungsrate steigt um zehn Prozent.",
        "Aktuelle Öffnungsraten auswerten.",
    )
    captured: dict[str, object] = {}

    def fake_create(**kwargs: object) -> object:
        captured.update(kwargs)
        return object()

    monkeypatch.setattr(deep_agents_module, "create_deep_agent", fake_create)
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: scripted())
    engine.build_agent(TurnRequest(profile, workspace, "sess-1", False, "hi"), [])

    assert captured["memory"] == [
        "/instructions.md",
        "/wissen/organization_memory.md",
        "/wissen/markenprofil.md",
        "/memories/user/AGENTS.md",
        "/memories/user/buffer.md",
        "/memories/user/goals/newsletter-rhythmus.md",
        "/memories/user/goals/reichweite-steigern.md",
    ]
