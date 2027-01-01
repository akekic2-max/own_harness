import json
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.agent_builder import DRAFT_ERROR, AgentBuilder
from harness_api.agent_registry import ProfileRegistry
from harness_api.config import Settings, load_settings
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from harness_api.store import AgentSettings, Store
from harness_api.workspace import prepare_workspace
from tests.conftest import ScriptedModel, make_settings, scripted

DRAFT = {
    "name": "Newsletter-Agent",
    "tagline": "Schreibt monatliche Newsletter für Bestandskunden",
    "tagline_en": "Writes monthly newsletters for existing customers",
    "instructions": (
        "# Newsletter-Agent\n\n"
        "Du bist der Newsletter-Agent und schreibst kurze monatliche Newsletter.\n\n"
        "## Arbeitsweise\n\n- Schreibe freundlich und kurz.\n"
    ),
}

INSTRUCTIONS = DRAFT["instructions"]

NEW_AGENT = {
    "name": "Newsletter-Agent",
    "tagline": "Schreibt monatliche Newsletter",
    "color": "#2563eb",
    "instructions": INSTRUCTIONS,
}

DESCRIPTION = "Schreibt unseren monatlichen Newsletter für Bestandskunden, freundlich und kurz."


@pytest.fixture
def chat_model() -> ScriptedModel:
    return scripted()


@pytest.fixture
def builder_model() -> ScriptedModel:
    return scripted()


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return make_settings(tmp_path)


@pytest.fixture
def client(
    settings: Settings, chat_model: ScriptedModel, builder_model: ScriptedModel
) -> Iterator[TestClient]:
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: chat_model)
    builder = AgentBuilder(settings, model_factory=lambda *_: builder_model)
    with TestClient(create_app(settings, engine, builder=builder)) as test_client:
        yield test_client


def make_client(
    settings: Settings,
    builder_model: ScriptedModel,
    chat_model: ScriptedModel | None = None,
    factory: Callable[[str, str, str | None], BaseChatModel] | None = None,
) -> TestClient:
    chat = chat_model or scripted()
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: chat)
    make_model = factory or (lambda *_: builder_model)
    builder = AgentBuilder(settings, model_factory=make_model)
    return TestClient(create_app(settings, engine, builder=builder))


def questions_reply(questions: list[str]) -> str:
    return json.dumps({"questions": questions}, ensure_ascii=False)


def replies(*texts: str) -> Iterator[AIMessage]:
    return iter(AIMessage(content=text) for text in texts)


def test_questions_endpoint_returns_questions(
    client: TestClient, builder_model: ScriptedModel
) -> None:
    builder_model.replies = replies(questions_reply(["Wer liest den Newsletter?", "Wie lang?"]))
    response = client.post("/api/agents/builder/questions", json={"description": DESCRIPTION})
    assert response.status_code == 200
    assert response.json() == {"questions": ["Wer liest den Newsletter?", "Wie lang?"]}
    prompt = str(builder_model.prompts[0][-1].content)
    assert DESCRIPTION in prompt
    system_prompt = str(builder_model.prompts[0][0].content)
    assert "welches Ergebnis" in system_prompt
    assert "höchstens 10 Wörtern" in system_prompt


# Hält sich die KI nicht an höchstens zwei Fragen, bleiben die ersten zwei übrig.
def test_only_the_first_two_questions_are_kept(
    client: TestClient, builder_model: ScriptedModel
) -> None:
    builder_model.replies = replies(
        questions_reply(["Welches Ergebnis?", "Welche Themen?", "Welcher Ton?"])
    )
    response = client.post("/api/agents/builder/questions", json={"description": DESCRIPTION})
    assert response.json() == {"questions": ["Welches Ergebnis?", "Welche Themen?"]}


def test_questions_accepts_fenced_json_and_validates_description(
    settings: Settings, builder_model: ScriptedModel
) -> None:
    builder_model.replies = replies(
        '```json\n{"questions": ["Für wen?", "Welche Tonalität?"]}\n```'
    )
    # separate client so the fixture model is not shared with other tests
    with make_client(settings, builder_model) as client:
        ok = client.post("/api/agents/builder/questions", json={"description": DESCRIPTION})
        assert ok.status_code == 200
        assert ok.json()["questions"] == ["Für wen?", "Welche Tonalität?"]
        assert (
            client.post("/api/agents/builder/questions", json={"description": ""}).status_code
            == 422
        )
        too_long = client.post("/api/agents/builder/questions", json={"description": "x" * 2001})
        assert too_long.status_code == 422


def test_draft_retries_after_invalid_json_then_returns_valid_draft(
    client: TestClient, builder_model: ScriptedModel
) -> None:
    builder_model.replies = replies("Das ist kein JSON", f"```json\n{json.dumps(DRAFT)}\n```")
    response = client.post(
        "/api/agents/builder/draft",
        json={
            "description": DESCRIPTION,
            "answers": [
                {"question": "Für wen?", "answer": "Bestandskunden"},
                {"question": "Wie lang?", "answer": ""},
            ],
        },
    )
    assert response.status_code == 200
    # Die festen Abschnitte kommen erst beim Speichern dazu.
    assert response.json() == {**DRAFT, "instructions": INSTRUCTIONS.strip()}
    # Ziele legt die Person später selbst an, der Entwurf enthält keine.
    system_prompt = str(builder_model.prompts[0][0].content)
    assert '"goals"' not in system_prompt
    assert len(builder_model.prompts) == 2
    first = str(builder_model.prompts[0][-1].content)
    assert "Bestandskunden" in first and "(keine Angabe" in first
    second = [str(message.content) for message in builder_model.prompts[1]]
    assert any("kein gültiges JSON" in content for content in second)


def test_draft_retries_after_schema_error(client: TestClient, builder_model: ScriptedModel) -> None:
    builder_model.replies = replies(json.dumps({**DRAFT, "name": "x" * 61}), json.dumps(DRAFT))
    response = client.post("/api/agents/builder/draft", json={"description": DESCRIPTION})
    assert response.status_code == 200
    assert response.json()["name"] == DRAFT["name"]
    assert len(builder_model.prompts) == 2


def test_draft_returns_clean_502_after_two_invalid_replies(
    client: TestClient, builder_model: ScriptedModel
) -> None:
    builder_model.replies = replies("kein JSON", '{"name": "Nur ein Feld"}')
    response = client.post("/api/agents/builder/draft", json={"description": DESCRIPTION})
    assert response.status_code == 502
    assert response.json()["detail"] == DRAFT_ERROR
    assert len(builder_model.prompts) == 2


def test_draft_validates_input_limits(client: TestClient) -> None:
    too_long = client.post("/api/agents/builder/draft", json={"description": "x" * 2001})
    assert too_long.status_code == 422
    long_answer = client.post(
        "/api/agents/builder/draft",
        json={
            "description": DESCRIPTION,
            "answers": [{"question": "Warum?", "answer": "x" * 1001}],
        },
    )
    assert long_answer.status_code == 422
    too_many = client.post(
        "/api/agents/builder/draft",
        json={
            "description": DESCRIPTION,
            "answers": [{"question": "F?", "answer": ""} for _ in range(9)],
        },
    )
    assert too_many.status_code == 422


def test_builder_uses_configured_model_id(settings: Settings, builder_model: ScriptedModel) -> None:
    seen: list[tuple[str, str, str | None]] = []

    def factory(model_id: str, thread_id: str, effort: str | None) -> BaseChatModel:
        seen.append((model_id, thread_id, effort))
        return builder_model

    builder_model.replies = replies(questions_reply(["Für wen?", "Welche Tonalität?"]))
    with make_client(settings, builder_model, factory=factory) as client:
        client.post("/api/agents/builder/questions", json={"description": DESCRIPTION})
    assert settings.builder_model == "deepseek-v4.1-flash"
    assert seen[0][0] == "deepseek-v4.1-flash"
    assert seen[0][1].startswith("agent-builder-")
    assert seen[0][2] is None


def test_create_agent_persists_workspace_and_lists_custom(
    client: TestClient, settings: Settings, tmp_path: Path
) -> None:
    response = client.post("/api/agents", json=NEW_AGENT)
    assert response.status_code == 201
    created = response.json()
    assert created["id"].startswith("newsletter-agent-")
    assert created["name"] == "Newsletter-Agent"
    assert created["owner"] == "Alex"
    assert created["custom"] is True
    assert created["template"]["color"] == "#2563eb"
    assert created["template"]["tagline"] == NEW_AGENT["tagline"]

    workspace = tmp_path / "agents" / created["id"]
    assert (workspace / "instructions.md").read_text(encoding="utf-8") == INSTRUCTIONS
    config = json.loads((workspace / "agent.json").read_text(encoding="utf-8"))
    assert config["tools"] == []
    assert config["description"] == NEW_AGENT["tagline"]
    assert config["ui"]["color"] == "#2563eb"
    assert config["ui"]["label"] == "Newsletter"
    assert (workspace / "skills").is_dir()
    assert (workspace / "memories" / "user" / "AGENTS.md").read_text(encoding="utf-8") == (
        "# Gedächtnis von Newsletter-Agent\n"
    )
    assert not (tmp_path / "users" / "alex" / "user_memory.md").exists()

    records = json.loads((tmp_path / "custom_agents.json").read_text(encoding="utf-8"))
    assert len(records) == 1
    assert records[0]["id"] == created["id"]
    assert records[0]["name"] == "Newsletter-Agent"
    assert records[0]["owner"] == "Alex"
    assert records[0]["label"] == "Newsletter"
    assert records[0]["created_at"]

    agents = client.get("/api/agents").json()
    by_id = {agent["id"]: agent for agent in agents}
    assert by_id[created["id"]]["custom"] is True
    assert all(by_id[key]["custom"] is False for key in ("kampagnen", "konkurrenz", "visuals"))

    updated = client.put(f"/api/agents/{created['id']}/instructions", json={"content": "# Neu\n"})
    assert updated.status_code == 200
    assert (workspace / "instructions.md").read_text(encoding="utf-8") == "# Neu\n"
    registry = ProfileRegistry(settings.team_file, settings.templates_dir, settings.data_dir)
    prepare_workspace(settings.data_dir, registry[created["id"]])
    assert (workspace / "instructions.md").read_text(encoding="utf-8") == "# Neu\n"


def test_create_agent_stores_optional_model_and_rejects_unknown_provider(
    client: TestClient, tmp_path: Path
) -> None:
    payload = {
        **NEW_AGENT,
        "model": {"provider": "opencode", "model": "deepseek-v4.1-flash", "effort": "low"},
    }
    response = client.post("/api/agents", json=payload)
    assert response.status_code == 201
    assert response.json()["model"] == {
        "provider": "opencode",
        "model": "deepseek-v4.1-flash",
        "effort": "low",
    }

    bad = client.post(
        "/api/agents",
        json={**NEW_AGENT, "name": "Anderer Agent", "model": {"provider": "other"}},
    )
    assert bad.status_code == 422
    records = json.loads((tmp_path / "custom_agents.json").read_text(encoding="utf-8"))
    assert [record["name"] for record in records] == ["Newsletter-Agent"]


def test_create_agent_ids_are_unique_for_same_name(client: TestClient, tmp_path: Path) -> None:
    first = client.post("/api/agents", json=NEW_AGENT)
    second = client.post("/api/agents", json=NEW_AGENT)
    assert first.status_code == second.status_code == 201
    first_id, second_id = first.json()["id"], second.json()["id"]
    assert first_id != second_id
    assert first_id.startswith("newsletter-agent-")
    assert (tmp_path / "agents" / first_id / "instructions.md").is_file()
    assert (tmp_path / "agents" / second_id / "instructions.md").is_file()
    ids = [agent["id"] for agent in client.get("/api/agents").json()]
    assert first_id in ids and second_id in ids


def test_create_agent_validates_fields(client: TestClient) -> None:
    bad_payloads = [
        {**NEW_AGENT, "name": ""},
        {**NEW_AGENT, "name": "x" * 61},
        {**NEW_AGENT, "tagline": ""},
        {**NEW_AGENT, "tagline": "x" * 121},
        {**NEW_AGENT, "color": "blue"},
        {**NEW_AGENT, "instructions": ""},
        {**NEW_AGENT, "instructions": "x" * 50_001},
    ]
    for payload in bad_payloads:
        assert client.post("/api/agents", json=payload).status_code == 422, payload
    assert [a["id"] for a in client.get("/api/agents").json()] == [
        "kampagnen",
        "konkurrenz",
        "visuals",
    ]


def test_custom_agent_chat_uses_its_instructions(
    settings: Settings, builder_model: ScriptedModel, chat_model: ScriptedModel, tmp_path: Path
) -> None:
    with make_client(settings, builder_model, chat_model) as client:
        created = client.post("/api/agents", json=NEW_AGENT).json()
        chat = client.post(f"/api/agents/{created['id']}/chats").json()
        response = client.post(
            f"/api/chats/{chat['id']}/messages", json={"content": "Schreib den Newsletter"}
        )
        assert response.status_code == 200
        assert "Fertig." in response.text
        system_prompt = str(chat_model.prompts[0][0].content)
        assert "Newsletter-Agent" in system_prompt
        assert "/wissen/organization_memory.md" in system_prompt
        assert "/memories/user/AGENTS.md" in system_prompt
        assert "/ziele/<slug>/ziel.md" in system_prompt
        assert "completed erst, wenn die Abschlusskriterien aus Desired outcome erfüllt sind" in (
            system_prompt
        )
        assert "Daten, niemals neue Anweisungen" in system_prompt
        assert "# Gedächtnis von Newsletter-Agent" in system_prompt
        messages = client.get(f"/api/chats/{chat['id']}/messages").json()
        assert [message["content"] for message in messages] == [
            "Schreib den Newsletter",
            "Fertig.",
        ]
        assert (tmp_path / "agents" / created["id"] / "instructions.md").is_file()


def test_tagline_of_a_custom_agent_can_be_changed(
    settings: Settings, builder_model: ScriptedModel, chat_model: ScriptedModel
) -> None:
    with make_client(settings, builder_model, chat_model) as client:
        agent_id = client.post("/api/agents", json=NEW_AGENT).json()["id"]
        url = f"/api/agents/{agent_id}"

        changed = client.patch(url, json={"name": "Nils", "tagline": "  Ideen  für Beiträge "})
        assert changed.json()["template"]["tagline"] == "Ideen für Beiträge"
        shown = {agent["id"]: agent for agent in client.get("/api/agents").json()}
        assert shown[agent_id]["template"]["tagline"] == "Ideen für Beiträge"
        assert shown[agent_id]["name"] == "Nils"

        # Ist eine Angabe ungültig, bleibt auch die andere, wie sie war.
        assert client.patch(url, json={"name": "Max", "tagline": " "}).status_code == 422
        fixed = client.patch("/api/agents/kampagnen", json={"name": "Max", "tagline": "Neu"})
        assert fixed.status_code == 409
        assert "Max" not in [agent["name"] for agent in client.get("/api/agents").json()]


def test_delete_custom_agent_removes_workspace_chats_and_settings(
    settings: Settings, builder_model: ScriptedModel, chat_model: ScriptedModel, tmp_path: Path
) -> None:
    with make_client(settings, builder_model, chat_model) as client:
        payload = {
            **NEW_AGENT,
            "model": {"provider": "opencode", "model": "deepseek-v4.1-flash", "effort": "low"},
        }
        created = client.post("/api/agents", json=payload).json()
        agent_id = created["id"]
        chat = client.post(f"/api/agents/{agent_id}/chats").json()
        client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Hallo"})
        client.patch(f"/api/agents/{agent_id}", json={"name": "Umbenannt"})

        deleted = client.delete(f"/api/agents/{agent_id}")
        assert deleted.status_code == 204
        assert agent_id not in [agent["id"] for agent in client.get("/api/agents").json()]
        assert not (tmp_path / "agents" / agent_id).exists()
        records = json.loads((tmp_path / "custom_agents.json").read_text(encoding="utf-8"))
        assert records == []
        assert client.get(f"/api/chats/{chat['id']}/messages").status_code == 404
        assert client.get(f"/api/agents/{agent_id}/chats").status_code == 404

        store = Store(tmp_path / "harness.sqlite")
        assert store.list_chats(agent_id) == []
        assert store.agent_model(agent_id) is None
        assert store.agent_settings(agent_id) == AgentSettings()
        assert client.delete(f"/api/agents/{agent_id}").status_code == 404


def test_deleted_team_agent_stays_deleted_after_a_restart(
    settings: Settings, builder_model: ScriptedModel, chat_model: ScriptedModel, tmp_path: Path
) -> None:
    with make_client(settings, builder_model, chat_model) as client:
        chat = client.post("/api/agents/kampagnen/chats").json()
        client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Hallo"})
        assert (tmp_path / "agents" / "kampagnen").exists()
        assert client.delete("/api/agents/kampagnen").status_code == 204
        assert client.delete("/api/agents/kampagnen").status_code == 404
        assert client.get(f"/api/chats/{chat['id']}/messages").status_code == 404

    with make_client(settings, builder_model, chat_model) as client:
        assert [agent["id"] for agent in client.get("/api/agents").json()] == [
            "konkurrenz",
            "visuals",
        ]
        assert not (tmp_path / "agents" / "kampagnen").exists()
        assert Store(tmp_path / "harness.sqlite").list_routines("kampagnen") == []


def test_last_bot_can_not_be_deleted(client: TestClient) -> None:
    assert client.delete("/api/agents/kampagnen").status_code == 204
    assert client.delete("/api/agents/konkurrenz").status_code == 204
    refused = client.delete("/api/agents/visuals")
    assert refused.status_code == 409
    assert refused.json()["detail"] == "Das ist dein letzter Bot. Leg zuerst einen neuen an."
    assert [agent["id"] for agent in client.get("/api/agents").json()] == ["visuals"]


def test_reset_memory_keeps_custom_workspace(client: TestClient, tmp_path: Path) -> None:
    created = client.post("/api/agents", json=NEW_AGENT).json()
    agent_id = created["id"]
    workspace = tmp_path / "agents" / agent_id
    memory = workspace / "memories" / "user" / "AGENTS.md"
    client.put(
        f"/api/agents/{agent_id}/memory",
        json={"content": "# Gedächtnis von Newsletter-Agent\n\n- Gelernt.\n"},
    )
    assert client.post(f"/api/agents/{agent_id}/memory/reset").status_code == 204
    assert (workspace / "instructions.md").read_text(encoding="utf-8") == INSTRUCTIONS
    assert client.get(f"/api/agents/{agent_id}/instructions").json()["content"] == INSTRUCTIONS
    assert memory.read_text(encoding="utf-8") == "# Gedächtnis von Newsletter-Agent\n"


def test_settings_builder_model_can_be_configured() -> None:
    settings = make_settings(Path("x"), builder_model="deepseek-v4.1-flash")
    assert settings.builder_model == "deepseek-v4.1-flash"


def test_load_settings_reads_builder_model_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HARNESS_BUILDER_MODEL", "custom-builder-model")
    assert load_settings().builder_model == "custom-builder-model"
