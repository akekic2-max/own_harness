"""Which bots the interface shows as working."""

import asyncio
import threading
from collections.abc import AsyncIterator, Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from harness_api.config import Settings
from harness_api.engine import EngineEvent, TurnRequest
from harness_api.main import create_app
from tests.conftest import make_settings


class WaitingEngine:
    """Answers only once the test allows it, so the bot can be watched while it works."""

    def __init__(self) -> None:
        self.started = threading.Event()
        self.release = threading.Event()
        self.failure: Exception | None = None

    async def run(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        self.started.set()
        while not self.release.is_set():
            await asyncio.sleep(0.01)
        if self.failure:
            raise self.failure
        yield EngineEvent("text", "Fertig.")
        yield EngineEvent("done")


@pytest.fixture
def engine() -> WaitingEngine:
    return WaitingEngine()


@pytest.fixture
def client(settings: Settings, engine: WaitingEngine) -> Iterator[TestClient]:
    app = create_app(settings, engine)
    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield test_client


def working_during(client: TestClient, engine: WaitingEngine, path: str, content: str) -> list[str]:
    """Send a message and return who is working while the answer is still open."""
    with ThreadPoolExecutor(1) as pool:
        sent = pool.submit(client.post, path, json={"content": content})
        try:
            assert engine.started.wait(5)
            seen = client.get("/api/activity").json()
        finally:
            engine.release.set()
        sent.result(5)
    return seen


def test_bot_is_working_only_during_its_answer(client: TestClient, engine: WaitingEngine) -> None:
    assert client.get("/api/activity").json() == []
    chat = client.post("/api/agents/visuals/chats").json()
    path = f"/api/chats/{chat['id']}/messages"
    assert working_during(client, engine, path, "Hallo") == ["visuals"]
    assert client.get("/api/activity").json() == []


def test_bot_rests_again_after_a_failure(client: TestClient, engine: WaitingEngine) -> None:
    engine.failure = RuntimeError("boom")
    chat = client.post("/api/agents/visuals/chats").json()
    path = f"/api/chats/{chat['id']}/messages"
    assert working_during(client, engine, path, "Hallo") == ["visuals"]
    assert client.get("/api/activity").json() == []


def test_only_the_answering_bot_of_a_group_works(client: TestClient, engine: WaitingEngine) -> None:
    members = {"title": "Team", "agent_ids": ["kampagnen", "visuals"]}
    group = client.post("/api/groups", json=members).json()
    path = f"/api/groups/{group['id']}/messages"
    assert working_during(client, engine, path, "@Visuals-Agent Hallo") == ["visuals"]


def test_foreign_bots_stay_hidden(tmp_path: Path, engine: WaitingEngine) -> None:
    settings = make_settings(tmp_path, access_code="admin-code", admin_name="Admir")
    admin = {"Authorization": "Bearer admin-code"}
    with TestClient(create_app(settings, engine)) as client, ThreadPoolExecutor(1) as pool:
        code = client.post("/api/people", json={"name": "Mia"}, headers=admin).json()["code"]
        chat = client.post("/api/agents/visuals/chats", headers=admin).json()
        path = f"/api/chats/{chat['id']}/messages"
        sent = pool.submit(client.post, path, json={"content": "Hallo"}, headers=admin)
        try:
            assert engine.started.wait(5)
            mia = {"Authorization": f"Bearer {code}"}
            assert client.get("/api/activity", headers=admin).json() == ["visuals"]
            assert client.get("/api/activity", headers=mia).json() == []
        finally:
            engine.release.set()
        sent.result(5)
