"""Which bots the interface shows as working."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from harness_api.config import Settings
from harness_api.main import create_app
from tests.conftest import PausingEngine, answering, make_settings


@pytest.fixture
def engine() -> PausingEngine:
    return PausingEngine()


@pytest.fixture
def client(settings: Settings, engine: PausingEngine) -> Iterator[TestClient]:
    app = create_app(settings, engine)
    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield test_client


def working_during(client: TestClient, engine: PausingEngine, path: str, content: str) -> list[str]:
    """Send a message and return who is working while the answer is still open."""
    with answering(engine, lambda: client.post(path, json={"content": content})):
        return client.get("/api/activity").json()


def test_bot_is_working_only_during_its_answer(client: TestClient, engine: PausingEngine) -> None:
    assert client.get("/api/activity").json() == []
    chat = client.post("/api/agents/visuals/chats").json()
    path = f"/api/chats/{chat['id']}/messages"
    assert working_during(client, engine, path, "Hallo") == ["visuals"]
    assert client.get("/api/activity").json() == []


def test_bot_rests_again_after_a_failure(client: TestClient, engine: PausingEngine) -> None:
    engine.failure = RuntimeError("boom")
    chat = client.post("/api/agents/visuals/chats").json()
    path = f"/api/chats/{chat['id']}/messages"
    assert working_during(client, engine, path, "Hallo") == ["visuals"]
    assert client.get("/api/activity").json() == []


def test_only_the_answering_bot_of_a_group_works(client: TestClient, engine: PausingEngine) -> None:
    members = {"title": "Team", "agent_ids": ["kampagnen", "visuals"]}
    group = client.post("/api/groups", json=members).json()
    path = f"/api/groups/{group['id']}/messages"
    assert working_during(client, engine, path, "@Visuals-Agent Hallo") == ["visuals"]


def test_foreign_bots_stay_hidden(tmp_path: Path, engine: PausingEngine) -> None:
    settings = make_settings(tmp_path, access_code="admin-code", admin_name="Admir")
    admin = {"Authorization": "Bearer admin-code"}
    with TestClient(create_app(settings, engine)) as client:
        code = client.post("/api/people", json={"name": "Mia"}, headers=admin).json()["code"]
        chat = client.post("/api/agents/visuals/chats", headers=admin).json()
        path = f"/api/chats/{chat['id']}/messages"
        mia = {"Authorization": f"Bearer {code}"}
        with answering(engine, lambda: client.post(path, json={"content": "Hallo"}, headers=admin)):
            assert client.get("/api/activity", headers=admin).json() == ["visuals"]
            assert client.get("/api/activity", headers=mia).json() == []
