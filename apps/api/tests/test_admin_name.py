"""The admin's name: asked for once, changeable later, and never one that came with the code."""

import asyncio
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from tests.conftest import make_settings, scripted


def make_client(tmp_path: Path, **overrides: object) -> TestClient:
    settings = make_settings(tmp_path, **{"admin_name": None, **overrides})
    return TestClient(create_app(settings))


def rename(client: TestClient, name: str) -> int:
    return client.put("/api/setup/name", json={"name": name}).status_code


def test_fresh_installation_knows_no_name(tmp_path: Path) -> None:
    client = make_client(tmp_path)
    setup = client.get("/api/setup").json()
    assert (setup["named"], setup["person"]["name"]) == (False, "die Person")


def test_entered_name_counts_at_once_and_after_a_restart(tmp_path: Path) -> None:
    client = make_client(tmp_path)
    assert rename(client, "  Mia   Berg ") == 200
    for current in (client, make_client(tmp_path), make_client(tmp_path, admin_name="Alt")):
        setup = current.get("/api/setup").json()
        assert (setup["named"], setup["person"]["name"]) == (True, "Mia Berg")
        assert {agent["owner"] for agent in current.get("/api/agents").json()} == {"Mia Berg"}


def test_name_must_have_one_to_sixty_characters(tmp_path: Path) -> None:
    client = make_client(tmp_path)
    assert [rename(client, name) for name in ("", "   ", "x" * 61)] == [422, 422, 422]
    assert client.get("/api/setup").json()["named"] is False


# Vor dieser Änderung fragte auf dem eigenen Gerät niemand nach dem Namen.
def test_existing_installation_keeps_the_name_of_its_own_bots(tmp_path: Path) -> None:
    record = {"id": "alt-1234", "name": "Alt-Agent", "owner": "Mia"}
    path = tmp_path / "custom_agents.json"
    path.write_text(json.dumps([record]), encoding="utf-8")
    assert make_client(tmp_path).get("/api/setup").json()["person"]["name"] == "Mia"
    # Der Name bleibt auch, wenn dieser Bot später gelöscht wird.
    path.write_text("[]", encoding="utf-8")
    assert make_client(tmp_path).get("/api/setup").json()["person"]["name"] == "Mia"


def test_own_team_file_may_still_name_the_owner(tmp_path: Path) -> None:
    team = tmp_path / "team.toml"
    team.write_text(
        '[[agents]]\nid = "k"\nname = "K"\nowner = "Mia"\ntemplate = "kampagnen"\n',
        encoding="utf-8",
    )
    setup = make_client(tmp_path, team_file=team).get("/api/setup").json()
    assert (setup["named"], setup["person"]["name"]) == (True, "Mia")


def test_only_the_admin_changes_their_name(tmp_path: Path) -> None:
    client = make_client(tmp_path, access_code="admin-code", admin_name="Alex")
    admin = {"Authorization": "Bearer admin-code"}
    code = client.post("/api/people", json={"name": "Mia"}, headers=admin).json()["code"]
    member = {"Authorization": f"Bearer {code}"}
    refused = client.put("/api/setup/name", json={"name": "Chef"}, headers=member)
    assert refused.status_code == 403
    assert client.get("/api/setup", headers=member).json()["named"] is True
    assert client.get("/api/setup", headers=admin).json()["person"]["name"] == "Alex"


# Liegen mehrere alte Gedächtnisse da, zählt der Name. Auch Skills und Routinen legen den Ordner an.
@pytest.mark.parametrize("first", ["skills", "routine"])
def test_old_memory_moves_whoever_opens_the_bot_first(tmp_path: Path, first: str) -> None:
    for owner in ("mia", "ben"):
        path = tmp_path / "users" / owner / "user_memory.md"
        path.parent.mkdir(parents=True)
        path.write_text(f"- Notiz von {owner}\n", encoding="utf-8")
    make_client(tmp_path).get("/api/agents/kampagnen/skills")
    memory = tmp_path / "agents" / "kampagnen" / "memories" / "user" / "AGENTS.md"
    memory.unlink()
    client = make_client(tmp_path, admin_name="Mia")
    if first == "skills":
        assert client.get("/api/agents/kampagnen/skills").status_code == 200
    else:
        state = client.app.state
        routine = state.store.create_routine(
            "kampagnen", name="Test", kind="custom", prompt="Hallo", time="08:00"
        )
        asyncio.run(state.routines.run_routine(routine))
    assert "Notiz von mia" in memory.read_text(encoding="utf-8")


# Was der Anbieter des Modells wirklich bekommt, auch beim Bot, den ein anderer Bot fragt.
def test_bots_hear_the_entered_name_and_the_asked_bot_too(tmp_path: Path) -> None:
    ask = {"name": "frage_bot", "args": {"bot": "Visuals-Agent", "frage": "Farbe?"}, "id": "c1"}
    model = scripted(AIMessage(content="", tool_calls=[ask]), "Blau", "Blau.")
    settings = make_settings(tmp_path, admin_name=None)
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine)) as client:
        rename(client, "Mia")
        chat = client.post("/api/agents/kampagnen/chats").json()
        client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Welche Farbe?"})
    systems = [str(prompt[0].content) for prompt in model.prompts]
    assert len(systems) == 3
    assert all("Marketing-Harness für Mia." in system for system in systems)
