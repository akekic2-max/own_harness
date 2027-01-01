"""Der Ablauf einer Bot-Antwort von außen: gleichzeitige Nachrichten, Abbruch, Freigabe, Fehler.

Die Tests gehen über die Adressen der App. So prüfen sie das Verhalten und nicht den Aufbau
dahinter, der sich ändern darf. Nur ein Fehler bei der Vorbereitung lässt sich so nicht auslösen,
dafür blockieren sie die Bot-Ordner im Datenordner.
"""

import asyncio
import json
import sqlite3
import time
from collections.abc import AsyncIterator, Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from harness_api.config import Settings
from harness_api.engine import EngineEvent, TurnRequest
from harness_api.main import create_app
from tests.conftest import PausingEngine, answering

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


def new_group(client: TestClient) -> str:
    members = {"title": "Team", "agent_ids": ["kampagnen", "visuals"]}
    return client.post("/api/groups", json=members).json()["id"]


def use_provider(client: TestClient, provider: str) -> None:
    choice = {"provider": provider, "model": f"{provider}-test"}
    assert client.put("/api/agents/visuals/model", json=choice).status_code == 200


def send(client: TestClient, chat: str, content: str = "Hallo") -> Any:
    return client.post(f"/api/chats/{chat}/messages", json={"content": content})


def approve(client: TestClient, chat: str) -> Any:
    path = f"/api/chats/{chat}/approvals/{CARD['id']}"
    return client.post(path, json={"decision": "approved"})


def messages(client: TestClient, chat: str) -> list[dict[str, Any]]:
    return client.get(f"/api/chats/{chat}/messages").json()


def wait_until(ready: Callable[[], Any]) -> None:
    """Wait up to five seconds for something that happens in the background."""
    end = time.monotonic() + 5
    while not ready():
        assert time.monotonic() < end, "nicht rechtzeitig fertig"
        time.sleep(0.01)


def transcript(message: str) -> str:
    """Return the earlier conversation a bot gets with a message when it starts afresh."""
    return message.split("<verlauf>\n")[1].split("\n</verlauf>")[0]


# Liegt am Platz der Bot-Ordner eine Datei, kann die App keine Antwort vorbereiten.
@contextmanager
def broken_preparation(settings: Settings) -> Iterator[None]:
    """Let every preparation of an answer fail while the block runs."""
    blocker = settings.data_dir / "agents"
    blocker.write_text("kein Ordner", encoding="utf-8")
    yield
    blocker.unlink()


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
        again = client.post(f"/api/chats/{chat}/regenerate")
        assert (again.status_code, again.json()["detail"]) == (409, ANSWERING)

    assert [m["content"] for m in messages(client, chat)] == ["Erste", "Anfang. Ende."]
    assert len(engine.requests) == 1
    assert send(client, chat, "Dritte").status_code == 200


def test_another_chat_of_the_same_bot_can_answer_meanwhile(
    client: TestClient, engine: PausingEngine
) -> None:
    first, second = new_chat(client), new_chat(client)
    with ThreadPoolExecutor(1) as pool, answering(engine, lambda: send(client, first)):
        other = pool.submit(send, client, second)
        wait_until(lambda: len(engine.requests) == 2)
    assert other.result(5).status_code == 200
    assert messages(client, second)[-1]["content"] == "Anfang. Ende."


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


class AskingEngine(PausingEngine):
    """Der Kampagnen-Agent fragt den Visuals-Agent, und dessen Antwort hält an."""

    async def run(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        if request.profile.id == "kampagnen":
            assert request.consult is not None
            tool = request.consult.tool(request.profile)
            answer = await tool.ainvoke({"bot": "Visuals-Agent", "frage": "Welche Farbe?"})
            yield EngineEvent("text", str(answer))
            return
        async for event in super().run(request):
            yield event


def test_bot_can_not_be_deleted_while_another_bot_asks_it(settings: Settings) -> None:
    engine = AskingEngine()
    with TestClient(create_app(settings, engine)) as client:
        chat = new_chat(client, "kampagnen")
        with answering(engine, lambda: send(client, chat)):
            assert client.delete("/api/agents/visuals").status_code == 409
        assert client.delete("/api/agents/visuals").status_code == 204


def test_group_chat_and_its_bots_are_occupied_while_it_answers(
    client: TestClient, engine: PausingEngine
) -> None:
    body = {"name": "Eigener", "tagline": "Test", "color": "#123456", "instructions": "# Rolle"}
    bot = client.post("/api/agents", json=body).json()["id"]
    members = {"title": "Team", "agent_ids": [bot, "kampagnen"]}
    group = client.post("/api/groups", json=members).json()["id"]
    path = f"/api/groups/{group}/messages"
    with answering(engine, lambda: client.post(path, json={"content": "Erste"})):
        refused = client.post(path, json={"content": "Zweite"})
        assert refused.status_code == 409
        assert refused.json()["detail"] == "Im Gruppenchat antwortet gerade ein Bot."
        blocked = client.delete(f"/api/agents/{bot}")
        assert (blocked.status_code, blocked.json()["detail"]) == (409, "Der Agent arbeitet gerade")
    contents = [m["content"] for m in client.get(path).json()]
    assert contents == ["Erste", "Anfang. Ende."]
    assert client.delete(f"/api/agents/{bot}").status_code == 204


def test_routine_does_not_start_while_its_chat_answers(
    client: TestClient, app: FastAPI, engine: PausingEngine
) -> None:
    body = {"name": "Morgenbrief", "prompt": "Los.", "time": "08:30"}
    created = client.post("/api/agents/visuals/routines", json=body).json()
    store = app.state.store
    ran = client.portal.call(app.state.routines.run_routine, store.get_routine(created["id"]))
    with answering(engine, lambda: send(client, ran.chat_id)):
        refused = client.post(f"/api/agents/visuals/routines/{ran.id}/run")
    assert (refused.status_code, refused.json()["detail"]) == (409, "Die Routine läuft gerade")


# Das Handy trennt die Verbindung, sobald der Bildschirm ausgeht. Der Bot arbeitet dann weiter.
def test_bot_finishes_its_answer_when_the_person_leaves(
    client: TestClient, app: FastAPI, engine: PausingEngine
) -> None:
    chat = new_chat(client)
    leave_during_answer(client, app, engine, f"/api/chats/{chat}/messages")
    wait_until(lambda: len(messages(client, chat)) == 2)
    answer = messages(client, chat)[-1]
    assert (answer["content"], answer["error"]) == ("Anfang. Ende.", None)


@pytest.mark.parametrize("kind", ["chats", "groups"])
def test_returning_person_sees_the_running_answer_from_its_beginning(
    client: TestClient, engine: PausingEngine, kind: str
) -> None:
    place = f"/api/{kind}/{new_chat(client) if kind == 'chats' else new_group(client)}"
    ask = lambda: client.post(f"{place}/messages", json={"content": "Hallo"})  # noqa: E731
    with ThreadPoolExecutor(1) as pool, answering(engine, ask) as sent:
        returned = pool.submit(client.get, f"{place}/answer")
        time.sleep(0.05)
        engine.release.set()
        assert "Anfang. " in returned.result(5).text
        assert returned.result().text == sent.result(5).text
    assert client.get(f"{place}/answer").status_code == 204


def test_deleting_a_chat_ends_its_answer(client: TestClient, engine: PausingEngine) -> None:
    chat = new_chat(client)
    with answering(engine, lambda: send(client, chat)):
        assert client.delete(f"/api/chats/{chat}").status_code == 204
        assert client.get(f"/api/chats/{chat}/messages").status_code == 404


def test_stopping_keeps_the_partial_answer_and_frees_the_chat(
    client: TestClient, engine: PausingEngine
) -> None:
    chat = new_chat(client)
    with answering(engine, lambda: send(client, chat, "Erste")):
        assert client.delete(f"/api/chats/{chat}/answer").status_code == 204
    question, answer = messages(client, chat)
    assert question["content"] == "Erste"
    assert (answer["content"], answer["error"]) == ("Anfang. ", "Abgebrochen")

    # Der abgebrochene Thread ist unbrauchbar. Der Bot beginnt neu und bekommt den Verlauf mit.
    assert send(client, chat, "Zweite").status_code == 200
    first, second = engine.requests
    assert not second.resume
    assert second.thread_id != first.thread_id
    assert "Agent: Anfang." in second.message and second.message.endswith("Zweite")


def test_stopping_a_running_conversation_keeps_its_thread(
    client: TestClient, engine: PausingEngine
) -> None:
    chat = new_chat(client)
    send(client, chat, "Erste")
    with answering(engine, lambda: send(client, chat, "Zweite")):
        client.delete(f"/api/chats/{chat}/answer")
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
    wait_until(lambda: client.get("/api/approvals").json())
    (card,) = client.get("/api/approvals").json()

    engine.first = EngineEvent("text", "Gesendet. ")
    with answering(engine, lambda: approve(client, chat)) as sent:
        assert approve(client, chat).json()["detail"] == ANSWERING
    assert sent.result().status_code == 200
    paused, resumed = engine.requests
    assert resumed.resume and resumed.thread_id == paused.thread_id
    assert resumed.message == ""
    assert resumed.decisions is not None
    assert resumed.decisions[card["id"]]["status"] == "approved"
    assert resumed.paused_tools == {"mail_send"}
    assert resumed.goal_updates is None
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
    with broken_preparation(settings):
        assert send(client, chat).status_code == 500
    assert send(client, chat).status_code == 200


def test_failed_preparation_frees_the_group_chat(client: TestClient, settings: Settings) -> None:
    path = f"/api/groups/{new_group(client)}/messages"
    with broken_preparation(settings):
        client.post(path, json={"content": "Hallo"})
        assert [item["role"] for item in client.get(path).json()] == ["user"]
    assert client.post(path, json={"content": "Noch einmal"}).status_code == 200
    assert client.get(path).json()[-1]["content"] == "Anfang. Ende."


def test_another_provider_starts_fresh_with_the_history(
    client: TestClient, engine: PausingEngine
) -> None:
    chat = new_chat(client)
    send(client, chat, "Erste")
    use_provider(client, "gemini")
    send(client, chat, "Zweite")
    first, second = engine.requests
    assert not second.resume
    assert second.thread_id != first.thread_id
    assert second.model == "gemini-test"
    # Die neue Frage steht nur am Ende und nicht auch noch im Verlauf.
    assert transcript(second.message) == "Nutzer: Erste\n\nAgent: Anfang. Ende."
    assert second.message.endswith("Neue Nachricht:\nZweite")


def test_regenerate_asks_again_without_the_old_answer(
    client: TestClient, engine: PausingEngine
) -> None:
    chat = new_chat(client)
    assert client.post(f"/api/chats/{chat}/regenerate").status_code == 409
    send(client, chat, "Idee")
    assert client.post(f"/api/chats/{chat}/regenerate").status_code == 200
    assert engine.requests[-1].message.endswith("noch einmal neu und anders:\nIdee")
    assert [m["content"] for m in messages(client, chat)] == ["Idee", "Anfang. Ende."]


# Den Verlauf bekommt der Bot nur, wenn er neu beginnt, hier nach einem Wechsel des Anbieters.
def test_regenerate_brings_only_what_came_before_the_question(
    client: TestClient, engine: PausingEngine
) -> None:
    chat = new_chat(client)
    send(client, chat, "Erste")
    send(client, chat, "Idee")
    use_provider(client, "gemini")
    client.post(f"/api/chats/{chat}/regenerate")
    message = engine.requests[-1].message
    assert transcript(message) == "Nutzer: Erste\n\nAgent: Anfang. Ende."
    assert message.endswith("noch einmal neu und anders:\nIdee")


def test_every_answer_uses_the_language_of_the_interface(
    client: TestClient, engine: PausingEngine
) -> None:
    client.headers["X-UI-Language"] = "en"
    chat = new_chat(client)
    engine.first = EngineEvent("approval", data=dict(CARD))
    send(client, chat)
    engine.first = EngineEvent("text", "Start. ")
    approve(client, chat)
    other = new_chat(client)
    send(client, other)
    client.post(f"/api/chats/{other}/regenerate")
    client.post(f"/api/groups/{new_group(client)}/messages", json={"content": "Hello"})
    assert [r.language for r in engine.requests] == ["en"] * 5


# Nur damit kann der Bot nach der Freigabe noch melden, was er am Ziel erreicht hat.
def test_goal_run_keeps_its_report_tool_after_an_approval(
    client: TestClient, engine: PausingEngine
) -> None:
    goal = {"title": "Messe", "desired_outcome": "Stand gebucht", "next_step": "Angebot"}
    assert client.post("/api/agents/visuals/goals", json=goal).status_code == 201
    engine.first = EngineEvent("approval", data=dict(CARD))
    client.post("/api/agents/visuals/goals/messe/run")
    wait_until(lambda: client.get("/api/approvals").json())
    wait_until(lambda: not client.get("/api/goals").json()[0]["working"])
    (card,) = client.get("/api/approvals").json()
    engine.first = EngineEvent("text", "Gebucht. ")
    assert approve(client, card["chat_id"]).status_code == 200
    paused, resumed = engine.requests
    assert paused.goal_updates is not None
    assert resumed.goal_updates is not None


def test_stopping_a_group_chat_frees_it(client: TestClient, engine: PausingEngine) -> None:
    group = new_group(client)
    path = f"/api/groups/{group}/messages"
    with answering(engine, lambda: client.post(path, json={"content": "Hallo"})):
        assert client.delete(f"/api/groups/{group}/answer").status_code == 204
    answer = client.get(path).json()[-1]
    assert (answer["content"], answer["error"]) == ("Anfang. ", "Abgebrochen")
    with answering(engine, lambda: client.post(path, json={"content": "Weiter"})):
        assert client.post(path, json={"content": "Zu früh"}).status_code == 409
    assert client.post(path, json={"content": "Danach"}).status_code == 200


# Lässt sich die Antwort nicht speichern, etwa bei voller Festplatte, darf der Chat nicht bis zum
# Neustart gesperrt bleiben.
def test_chat_is_free_again_when_the_answer_cannot_be_saved(
    client: TestClient, app: FastAPI, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = app.state.store
    save = store.add_message

    def full_disk(chat_id: str, role: str, *args: Any, **kwargs: Any) -> Any:
        if role == "assistant":
            raise sqlite3.OperationalError("database or disk is full")
        return save(chat_id, role, *args, **kwargs)

    body = {"name": "Morgenbrief", "prompt": "Los.", "time": "08:30"}
    created = client.post("/api/agents/visuals/routines", json=body).json()
    run = app.state.routines.run_routine

    with monkeypatch.context() as broken:
        broken.setattr(store, "add_message", full_disk)
        failed = client.portal.call(run, store.get_routine(created["id"]))
    assert failed.last_status == "error"

    assert client.portal.call(run, failed).last_status == "ok"
    assert send(client, failed.chat_id).status_code == 200
