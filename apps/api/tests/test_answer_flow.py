"""Der Ablauf einer Bot-Antwort von außen: gleichzeitige Nachrichten, Abbruch, Freigabe, Fehler.

Alle Tests gehen über die Adressen der App. So prüfen sie das Verhalten und nicht den Aufbau
dahinter, der sich ändern darf.
"""

import asyncio
import json
import threading
from collections.abc import AsyncIterator, Callable, Iterator
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import contextmanager
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from harness_api.config import Settings
from harness_api.engine import EngineEvent, TurnRequest
from harness_api.main import create_app

ANSWERING = "Der Agent antwortet in diesem Chat noch"
CARD = {
    "id": "karte-0",
    "tool": "mail_send",
    "app_key": "mail",
    "app": "Mail",
    "action": "Send",
    "args": [],
    "status": "pending",
}


class PausingEngine:
    """Meldet erst `first` und wartet danach, bis der Test die Antwort zu Ende laufen lässt."""

    def __init__(self) -> None:
        self.requests: list[TurnRequest] = []
        self.first = EngineEvent("text", "Anfang. ")
        self.failure: Exception | None = None
        self.waiting = threading.Event()
        self.release = threading.Event()
        self.release.set()

    async def run(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        self.requests.append(request)
        yield self.first
        self.waiting.set()
        while not self.release.is_set():
            await asyncio.sleep(0.01)
        if self.failure:
            raise self.failure
        yield EngineEvent("text", "Ende.")
        yield EngineEvent("done")


@pytest.fixture
def engine() -> PausingEngine:
    return PausingEngine()


@pytest.fixture
def app(settings: Settings, engine: PausingEngine) -> FastAPI:
    return create_app(settings, engines={"opencode": engine, "gemini": engine})


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield test_client


def new_chat(client: TestClient, agent: str = "visuals") -> str:
    return client.post(f"/api/agents/{agent}/chats").json()["id"]


def send(client: TestClient, chat: str, content: str = "Hallo") -> Any:
    return client.post(f"/api/chats/{chat}/messages", json={"content": content})


def messages(client: TestClient, chat: str) -> list[dict[str, Any]]:
    return client.get(f"/api/chats/{chat}/messages").json()


@contextmanager
def answering(engine: PausingEngine, ask: Callable[[], Any]) -> Iterator[Future[Any]]:
    """Halte eine Antwort mittendrin an, solange der Block läuft."""
    engine.waiting.clear()
    engine.release.clear()
    with ThreadPoolExecutor(1) as pool:
        sent = pool.submit(ask)
        try:
            assert engine.waiting.wait(5)
            yield sent
        finally:
            engine.release.set()
        sent.result(5)


# TestClient liest eine Antwort immer bis zum Ende. Ein geschlossenes Browserfenster lässt sich
# deshalb nur direkt an der App nachstellen.
def leave_during_answer(
    client: TestClient, app: FastAPI, engine: PausingEngine, path: str, content: str = "Hallo"
) -> None:
    """Schicke eine Nachricht und trenne die Verbindung, während der Bot antwortet."""
    engine.waiting.clear()
    engine.release.clear()
    body = json.dumps({"content": content}).encode()

    async def request() -> None:
        parts = iter([{"type": "http.request", "body": body, "more_body": False}])

        async def receive() -> dict[str, Any]:
            if part := next(parts, None):
                return part
            while not engine.waiting.is_set():
                await asyncio.sleep(0.01)
            return {"type": "http.disconnect"}

        async def ignore(_message: Any) -> None:
            pass

        scope = {
            "type": "http",
            "asgi": {"version": "3.0", "spec_version": "2.3"},
            "http_version": "1.1",
            "method": "POST",
            "scheme": "http",
            "path": path,
            "raw_path": path.encode(),
            "query_string": b"",
            "root_path": "",
            "headers": [(b"content-type", b"application/json"), (b"host", b"testserver")],
            "client": ("test", 1),
            "server": ("testserver", 80),
        }
        await asyncio.wait_for(app(scope, receive, ignore), 5)

    client.portal.call(request)
    engine.release.set()


def test_second_message_is_refused_while_the_bot_answers(
    client: TestClient, engine: PausingEngine
) -> None:
    chat = new_chat(client)
    with answering(engine, lambda: send(client, chat, "Erste")):
        refused = send(client, chat, "Zweite")
        assert (refused.status_code, refused.json()["detail"]) == (409, ANSWERING)
        assert client.post(f"/api/chats/{chat}/regenerate").status_code == 409
        # Ein anderer Chat desselben Bots ist davon nicht betroffen, er wartet nur hier im Test.
        assert messages(client, new_chat(client)) == []

    assert [m["content"] for m in messages(client, chat)] == ["Erste", "Anfang. Ende."]
    assert len(engine.requests) == 1
    assert send(client, chat, "Dritte").status_code == 200


def test_bot_can_not_be_deleted_or_reset_while_it_answers(
    client: TestClient, engine: PausingEngine
) -> None:
    body = {"name": "Eigener", "tagline": "Test", "color": "#123456", "instructions": "# Rolle"}
    bot = client.post("/api/agents", json=body).json()["id"]
    chat = new_chat(client, bot)
    with answering(engine, lambda: send(client, chat)):
        assert client.delete(f"/api/agents/{bot}").status_code == 409
        assert client.post(f"/api/agents/{bot}/memory/reset").status_code == 409
    assert client.post(f"/api/agents/{bot}/memory/reset").status_code == 204
    assert client.delete(f"/api/agents/{bot}").status_code == 204


def test_leaving_keeps_the_partial_answer_and_frees_the_chat(
    client: TestClient, app: FastAPI, engine: PausingEngine
) -> None:
    chat = new_chat(client)
    leave_during_answer(client, app, engine, f"/api/chats/{chat}/messages", "Erste")
    question, answer = messages(client, chat)
    assert question["content"] == "Erste"
    assert (answer["content"], answer["error"]) == ("Anfang. ", "Abgebrochen")

    # Der abgebrochene Thread ist unbrauchbar. Der Bot beginnt neu und bekommt den Verlauf mit.
    assert send(client, chat, "Zweite").status_code == 200
    first, second = engine.requests
    assert not second.resume
    assert second.thread_id != first.thread_id
    assert "Agent: Anfang." in second.message and second.message.endswith("Zweite")


def test_leaving_a_running_conversation_keeps_its_thread(
    client: TestClient, app: FastAPI, engine: PausingEngine
) -> None:
    chat = new_chat(client)
    send(client, chat, "Erste")
    leave_during_answer(client, app, engine, f"/api/chats/{chat}/messages", "Zweite")
    assert send(client, chat, "Dritte").status_code == 200
    assert [r.resume for r in engine.requests] == [False, True, True]
    assert len({r.thread_id for r in engine.requests}) == 1
    assert engine.requests[-1].message == "Dritte"


def test_card_survives_leaving_and_continues_the_same_thread(
    client: TestClient, app: FastAPI, engine: PausingEngine
) -> None:
    chat = new_chat(client)
    engine.first = EngineEvent("approval", data=dict(CARD))
    leave_during_answer(client, app, engine, f"/api/chats/{chat}/messages")
    (card,) = client.get("/api/approvals").json()

    engine.first = EngineEvent("text", "Gesendet. ")
    path = f"/api/chats/{chat}/approvals/{card['id']}"

    def approve() -> Any:
        return client.post(path, json={"decision": "approved"})

    with answering(engine, approve) as sent:
        assert approve().json()["detail"] == ANSWERING
    assert sent.result().status_code == 200
    paused, resumed = engine.requests
    assert resumed.resume and resumed.thread_id == paused.thread_id
    assert resumed.message == ""
    assert resumed.decisions is not None
    assert resumed.decisions[card["id"]]["status"] == "approved"
    assert resumed.paused_tools == {"mail_send"}
    assert messages(client, chat)[-1]["content"] == "Gesendet. Ende."


def test_failed_answer_frees_the_chat(client: TestClient, engine: PausingEngine) -> None:
    chat = new_chat(client)
    engine.failure = RuntimeError("boom")
    send(client, chat)
    engine.failure = None
    assert send(client, chat).status_code == 200
    assert messages(client, chat)[-1]["content"] == "Anfang. Ende."


# Scheitert schon die Vorbereitung, beginnt nie eine Antwort, die den Chat wieder freigeben könnte.
def test_failed_preparation_frees_the_chat(client: TestClient, settings: Settings) -> None:
    chat = new_chat(client)
    blocker = settings.data_dir / "agents"
    blocker.write_text("kein Ordner", encoding="utf-8")
    assert send(client, chat).status_code == 500
    blocker.unlink()
    assert send(client, chat).status_code == 200


def test_another_provider_starts_fresh_with_the_history(
    client: TestClient, app: FastAPI, engine: PausingEngine
) -> None:
    chat = new_chat(client)
    send(client, chat, "Erste")
    app.state.store.set_agent_model("visuals", "gemini", "gemini-test", None)
    send(client, chat, "Zweite")
    first, second = engine.requests
    assert not second.resume
    assert second.thread_id != first.thread_id
    assert second.model == "gemini-test"
    assert "Nutzer: Erste\n\nAgent: Anfang. Ende." in second.message


def test_regenerate_asks_again_without_the_old_answer(
    client: TestClient, engine: PausingEngine
) -> None:
    chat = new_chat(client)
    assert client.post(f"/api/chats/{chat}/regenerate").status_code == 409
    send(client, chat, "Idee")
    assert client.post(f"/api/chats/{chat}/regenerate").status_code == 200
    assert engine.requests[-1].message.endswith("noch einmal neu und anders:\nIdee")
    assert [m["content"] for m in messages(client, chat)] == ["Idee", "Anfang. Ende."]


def test_leaving_a_group_chat_frees_it(
    client: TestClient, app: FastAPI, engine: PausingEngine
) -> None:
    members = {"title": "Team", "agent_ids": ["kampagnen", "visuals"]}
    group = client.post("/api/groups", json=members).json()["id"]
    path = f"/api/groups/{group}/messages"
    leave_during_answer(client, app, engine, path)
    answer = client.get(path).json()[-1]
    assert (answer["content"], answer["error"]) == ("Anfang. ", "Abgebrochen")
    with answering(engine, lambda: client.post(path, json={"content": "Weiter"})):
        assert client.post(path, json={"content": "Zu früh"}).status_code == 409
    assert client.post(path, json={"content": "Danach"}).status_code == 200
