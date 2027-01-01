"""A workflow that went well in a chat becomes a skill the bot uses from then on."""

import json
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.agent_builder import AgentBuilder
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from tests.conftest import ScriptedModel, make_settings, scripted

SKILL = {
    "title": "Newsletter für Bestandskunden",
    "description": "Nutze diesen Skill, wenn ein Newsletter geschrieben werden soll: kurz & klar.",
    "steps": "1. Thema klären.\n2. Drei Betreffzeilen vorschlagen.",
}
NAME = "newsletter-fur-bestandskunden"


@pytest.fixture
def bot_model() -> ScriptedModel:
    return scripted()


@pytest.fixture
def builder_model() -> ScriptedModel:
    return scripted()


@pytest.fixture
def client(
    tmp_path: Path, bot_model: ScriptedModel, builder_model: ScriptedModel
) -> Iterator[TestClient]:
    settings = make_settings(tmp_path)
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: bot_model)
    builder = AgentBuilder(settings, model_factory=lambda *_: builder_model)
    with TestClient(create_app(settings, engine, builder=builder)) as test_client:
        yield test_client


def new_chat(client: TestClient) -> str:
    return client.post("/api/agents/kampagnen/chats").json()["id"]


def send(client: TestClient, chat: str, text: str) -> str:
    return client.post(f"/api/chats/{chat}/messages", json={"content": text}).text


def own_skills(client: TestClient) -> list[str]:
    skills = client.get("/api/agents/kampagnen/skills").json()
    return [skill["name"] for skill in skills if skill["own"]]


def test_draft_is_made_from_the_whole_chat(
    client: TestClient, bot_model: ScriptedModel, builder_model: ScriptedModel
) -> None:
    bot_model.replies = iter([AIMessage(content="Hier sind drei Betreffzeilen.")])
    builder_model.replies = iter([AIMessage(content=json.dumps(SKILL))])
    chat = new_chat(client)
    send(client, chat, "Schreib unseren Newsletter")

    response = client.post(f"/api/chats/{chat}/skill-draft")

    assert response.status_code == 200
    assert response.json() == SKILL
    prompt = str(builder_model.prompts[-1])
    assert "Schreib unseren Newsletter" in prompt
    assert "Hier sind drei Betreffzeilen." in prompt
    assert own_skills(client) == []  # erst die Person speichert


def test_empty_chat_has_nothing_to_learn_from(client: TestClient) -> None:
    assert client.post(f"/api/chats/{new_chat(client)}/skill-draft").status_code == 409


def test_unusable_model_answer_is_reported(client: TestClient) -> None:
    chat = new_chat(client)
    send(client, chat, "Schreib unseren Newsletter")
    response = client.post(f"/api/chats/{chat}/skill-draft")
    assert response.status_code == 502
    assert "Skill" in response.json()["detail"]


def test_running_chat_knows_a_new_skill_and_forgets_a_deleted_one(
    client: TestClient, bot_model: ScriptedModel
) -> None:
    chat = new_chat(client)
    send(client, chat, "Hallo")
    assert NAME not in str(bot_model.prompts[-1])

    saved = client.post("/api/agents/kampagnen/skills", json=SKILL)
    assert saved.status_code == 201
    assert saved.json() == {"name": NAME}
    send(client, chat, "Noch einmal bitte")
    prompt = str(bot_model.prompts[-1])
    assert NAME in prompt
    assert SKILL["description"] in prompt

    assert client.delete(f"/api/agents/kampagnen/skills/{NAME}").status_code == 204
    send(client, chat, "Und jetzt?")
    assert SKILL["description"] not in str(bot_model.prompts[-1])


def test_running_chat_knows_a_goal_added_later(
    client: TestClient, bot_model: ScriptedModel
) -> None:
    chat = new_chat(client)
    send(client, chat, "Hallo")
    goal = {"title": "Messe", "desired_outcome": "80 Termine am Stand", "next_step": "Los"}
    assert client.post("/api/agents/kampagnen/goals", json=goal).status_code == 201

    send(client, chat, "Und jetzt?")

    assert "80 Termine am Stand" in str(bot_model.prompts[-1])


def test_bot_reads_the_saved_steps(client: TestClient, bot_model: ScriptedModel) -> None:
    client.post("/api/agents/kampagnen/skills", json=SKILL)
    call = {"name": "read_file", "args": {"file_path": f"/skills/{NAME}/SKILL.md"}, "id": "1"}
    bot_model.replies = iter(
        [AIMessage(content="", tool_calls=[call]), AIMessage(content="Erledigt.")]
    )
    send(client, new_chat(client), "Schreib den Newsletter")
    assert "Drei Betreffzeilen vorschlagen." in str(bot_model.prompts[-1])


def test_tricky_text_stays_a_valid_skill(client: TestClient) -> None:
    text = 'Nutze ihn bei "A: B" --- oder\n# so'
    client.post("/api/agents/kampagnen/skills", json={**SKILL, "description": text})
    skills = client.get("/api/agents/kampagnen/skills").json()
    skill = next(item for item in skills if item["own"])
    assert skill["description"] == 'Nutze ihn bei "A: B" – oder # so'
    assert skill["title"] == SKILL["title"]


def test_same_name_is_refused_instead_of_overwritten(client: TestClient) -> None:
    assert client.post("/api/agents/kampagnen/skills", json=SKILL).status_code == 201
    again = client.post("/api/agents/kampagnen/skills", json={**SKILL, "steps": "Anders"})
    assert again.status_code == 409
    builtin = client.post("/api/agents/kampagnen/skills", json={**SKILL, "title": "Kampagnenplan"})
    assert builtin.status_code == 409


@pytest.mark.parametrize("field", ["title", "description", "steps"])
def test_blank_fields_are_refused(client: TestClient, field: str) -> None:
    response = client.post("/api/agents/kampagnen/skills", json={**SKILL, field: "  "})
    assert response.status_code == 422
    assert own_skills(client) == []


@pytest.mark.parametrize("name", ["kampagnenplan", "dreaming", "gibt-es-nicht"])
def test_only_own_skills_can_be_deleted(client: TestClient, name: str) -> None:
    before = client.get("/api/agents/kampagnen/skills").json()
    assert client.delete(f"/api/agents/kampagnen/skills/{name}").status_code == 404
    assert client.get("/api/agents/kampagnen/skills").json() == before
