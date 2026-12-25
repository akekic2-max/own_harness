"""The figure a person picks for a bot."""

import sqlite3
from contextlib import closing
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.config import Settings
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from harness_api.store import AgentSettings, Store
from tests.conftest import scripted

BOT = {
    "name": "Texter",
    "tagline": "Schreibt Texte",
    "color": "#2563eb",
    "instructions": "Du schreibst kurze, klare Texte für das Marketing.",
}


@pytest.fixture
def client(settings: Settings) -> TestClient:
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: scripted())
    return TestClient(create_app(settings, engine))


def figures(client: TestClient) -> dict[str, str | None]:
    return {bot["id"]: bot["figure"] for bot in client.get("/api/agents").json()}


def test_new_bot_keeps_the_picked_figure(client: TestClient) -> None:
    bot = client.post("/api/agents", json={**BOT, "figure": "bell-wink"}).json()
    assert bot["figure"] == "bell-wink"
    assert figures(client)[bot["id"]] == "bell-wink"
    assert figures(client)["visuals"] is None


def test_figure_and_name_change_independently(client: TestClient) -> None:
    client.patch("/api/agents/visuals", json={"figure": "egg-happy"})
    renamed = client.patch("/api/agents/visuals", json={"name": "Bilder"}).json()
    assert (renamed["name"], renamed["figure"]) == ("Bilder", "egg-happy")


def test_unreadable_figure_is_refused(client: TestClient) -> None:
    response = client.patch("/api/agents/visuals", json={"figure": "<svg>"})
    assert response.status_code == 422
    assert figures(client)["visuals"] is None


def test_older_database_gets_the_figure_column(tmp_path: Path) -> None:
    path = tmp_path / "harness.sqlite"
    with closing(sqlite3.connect(path)) as db, db:
        db.execute(
            "CREATE TABLE agent_settings (agent_id TEXT PRIMARY KEY, name TEXT, avatar TEXT)"
        )
        db.execute("INSERT INTO agent_settings VALUES ('visuals', 'Bilder', NULL)")
    store = Store(path)
    assert store.agent_settings("visuals") == AgentSettings("Bilder")
    store.set_agent_figure("visuals", "ball-calm")
    assert store.agent_settings("visuals") == AgentSettings("Bilder", None, "ball-calm")
