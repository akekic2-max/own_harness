import asyncio
import json
import sqlite3
import time
from collections.abc import AsyncIterator, Iterator
from contextlib import closing
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage, ToolMessage
from langchain_core.tools import BaseTool, StructuredTool
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.config import Settings
from harness_api.engine import deep_agents as deep_agents_module
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from harness_api.routines import WAITING_MESSAGE
from harness_api.store import Store
from tests.conftest import ScriptedModel, scripted

SEND = "mail_send-email"
SEARCH = "mail_search"
DELETE = "mail_delete"


class Outbox:
    """Fake app that records which actions really ran."""

    def __init__(self) -> None:
        self.ran: list[tuple[str, dict[str, Any]]] = []

    def tools(self) -> list[BaseTool]:
        def make(name: str, metadata: dict[str, Any] | None) -> BaseTool:
            async def call(to: str = "", details: dict[str, Any] | None = None) -> str:
                self.ran.append((name, {"to": to, "details": details} if details else {"to": to}))
                return f"ok {name}"

            return StructuredTool.from_function(
                coroutine=call, name=name, description=name, metadata=metadata
            )

        return [
            make(SEND, {"title": "Send email", "readOnlyHint": False}),
            make(SEARCH, {"readOnlyHint": True}),
            make(DELETE, None),
        ]


@pytest.fixture
def outbox(monkeypatch: pytest.MonkeyPatch) -> Outbox:
    box = Outbox()

    async def load(_servers: object) -> list[BaseTool]:
        return box.tools()

    monkeypatch.setattr(deep_agents_module, "load_mcp_tools", load)
    return box


@pytest.fixture
def model() -> ScriptedModel:
    return scripted()


@pytest.fixture
def app(settings: Settings, model: ScriptedModel, outbox: Outbox) -> FastAPI:
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    app = create_app(settings, engine)
    for agent in ("kampagnen", "visuals"):
        app.state.store.save_connection(
            agent, "mail", {"name": "Mail", "url": "https://mail.example.com"}
        )
    return app


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app) as test_client:
        yield test_client


def call(name: str, call_id: str, **args: Any) -> dict[str, Any]:
    return {"name": name, "args": args, "id": call_id}


def asks(*calls: dict[str, Any], text: str = "") -> AIMessage:
    return AIMessage(content=text, tool_calls=list(calls))


def events(response: Any) -> list[tuple[str, dict[str, Any]]]:
    assert response.status_code == 200, response.text
    result = []
    for block in response.text.strip().split("\n\n"):
        fields = dict(line.split(": ", 1) for line in block.splitlines())
        result.append((fields["event"], json.loads(fields["data"])))
    return result


def send(client: TestClient, chat_id: str, text: str = "Los") -> list[tuple[str, dict[str, Any]]]:
    return events(client.post(f"/api/chats/{chat_id}/messages", json={"content": text}))


def decide(
    client: TestClient, chat_id: str, card: dict[str, Any], decision: str, **more: Any
) -> Any:
    return client.post(
        f"/api/chats/{chat_id}/approvals/{card['id']}", json={"decision": decision, **more}
    )


def cards(stream: list[tuple[str, dict[str, Any]]]) -> list[dict[str, Any]]:
    return [data for kind, data in stream if kind == "approval"]


def text(stream: list[tuple[str, dict[str, Any]]]) -> str:
    return "".join(data["text"] for kind, data in stream if kind == "text")


def new_chat(client: TestClient, agent: str = "kampagnen") -> str:
    return client.post(f"/api/agents/{agent}/chats").json()["id"]


def test_action_waits_for_the_person_and_runs_once_after_approval(
    client: TestClient, model: ScriptedModel, outbox: Outbox
) -> None:
    model.replies = iter(
        [
            asks(
                call(SEND, "c1", to="kunde@x.de", details={"betreff": "Hallo"}), text="Ich sende."
            ),
            AIMessage(content="Gesendet."),
        ]
    )
    chat = new_chat(client)
    stream = send(client, chat)

    assert outbox.ran == []
    (card,) = cards(stream)
    assert (card["app"], card["action"], card["status"]) == ("Mail", "Send email", "pending")
    assert card["args"] == [
        {"name": "to", "value": "kunde@x.de", "json": False},
        {"name": "details", "value": '{\n  "betreff": "Hallo"\n}', "json": True},
    ]
    assert stream[-1][0] == "done"
    # Der Bereich „Freigaben“ zeigt dieselbe Karte, dazu Bot, Chat und was der Bot dazu schrieb.
    (waiting,) = client.get("/api/approvals").json()
    assert {key: waiting[key] for key in card} == card
    assert (waiting["agent_id"], waiting["chat_id"]) == ("kampagnen", chat)
    assert (waiting["chat_title"], waiting["note"]) == ("Los", "Ich sende.")
    assert waiting["created_at"]

    resumed = events(decide(client, chat, card, "approved"))
    assert outbox.ran == [(SEND, {"to": "kunde@x.de", "details": {"betreff": "Hallo"}})]
    assert text(resumed) == "Gesendet."
    assert not any(kind == "activity" for kind, _ in resumed)
    assert client.get("/api/approvals").json() == []

    messages = client.get(f"/api/chats/{chat}/messages").json()
    assert [m["content"] for m in messages] == ["Los", "Ich sende.", "Gesendet."]
    assert messages[1]["approvals"][0]["status"] == "approved"
    assert messages[1]["error"] is None

    assert decide(client, chat, card, "approved").status_code == 409
    assert client.post(f"/api/chats/{chat}/regenerate").status_code == 409
    assert len(outbox.ran) == 1


def test_rejected_action_never_runs_and_the_bot_is_told(
    client: TestClient, model: ScriptedModel, outbox: Outbox
) -> None:
    model.replies = iter([asks(call(SEND, "c1", to="a")), AIMessage(content="Verstanden.")])
    chat = new_chat(client)
    (card,) = cards(send(client, chat))
    assert text(events(decide(client, chat, card, "rejected"))) == "Verstanden."
    assert outbox.ran == []
    assert "abgelehnt" in str(model.prompts[-1][-1].content)


def test_edited_action_runs_with_the_changed_values(
    client: TestClient, model: ScriptedModel, outbox: Outbox
) -> None:
    send_call = call(SEND, "c1", to="a@x.de", details={"betreff": "Hallo", "anzahl": 3})
    model.replies = iter([asks(send_call), AIMessage(content="Gesendet.")])
    chat = new_chat(client)
    (card,) = cards(send(client, chat))
    changes = {"details": '{"betreff": "Servus", "anzahl": 4}'}
    assert text(events(decide(client, chat, card, "edited", args=changes))) == "Gesendet."
    assert outbox.ran == [(SEND, {"to": "a@x.de", "details": {"betreff": "Servus", "anzahl": 4}})]

    # Der Bot erfährt, womit die Aktion wirklich lief, und die Karte zeigt es ebenfalls.
    assert "Servus" in str(model.prompts[-1][-1].content)
    stored = client.get(f"/api/chats/{chat}/messages").json()[1]["approvals"][0]
    assert stored["status"] == "edited"
    assert "Servus" in stored["args"][1]["value"]


def test_answer_reaches_the_bot_without_running_the_action(
    client: TestClient, model: ScriptedModel, outbox: Outbox
) -> None:
    model.replies = iter([asks(call(SEND, "c1", to="a")), AIMessage(content="Mache ich.")])
    chat = new_chat(client)
    (card,) = cards(send(client, chat))
    answer = decide(client, chat, card, "responded", message="Bitte kürzer schreiben.")
    assert text(events(answer)) == "Mache ich."
    assert outbox.ran == []
    told = str(model.prompts[-1][-1].content)
    assert "Bitte kürzer schreiben." in told
    assert "nicht ausgeführt" in told
    stored = client.get(f"/api/chats/{chat}/messages").json()[1]["approvals"][0]
    assert (stored["status"], stored["message"]) == ("responded", "Bitte kürzer schreiben.")


@pytest.mark.parametrize(
    "answer",
    [
        {"decision": "edited"},
        {"decision": "edited", "args": {"details": "{kaputt"}},
        {"decision": "edited", "args": {"bcc": "fremd@x.de"}},
        {"decision": "responded", "message": "  "},
    ],
)
def test_unusable_answer_leaves_the_card_open(
    client: TestClient, model: ScriptedModel, outbox: Outbox, answer: dict[str, Any]
) -> None:
    model.replies = iter([asks(call(SEND, "c1", to="a", details={"betreff": "Hallo"}))])
    chat = new_chat(client)
    (card,) = cards(send(client, chat))
    assert decide(client, chat, card, **answer).status_code == 422
    assert [item["id"] for item in client.get("/api/approvals").json()] == [card["id"]]
    assert outbox.ran == []


def test_mixed_batch_gives_every_action_its_own_answer(
    client: TestClient, model: ScriptedModel, outbox: Outbox
) -> None:
    batch = asks(*(call(SEND, f"c{n}", to=to) for n, to in enumerate("abcd")))
    model.replies = iter([batch, AIMessage(content="Fertig.")])
    chat = new_chat(client)
    first, second, third, fourth = cards(send(client, chat))
    decide(client, chat, second, "edited", args={"to": "neu"})
    decide(client, chat, third, "responded", message="Später.")
    decide(client, chat, fourth, "rejected")
    assert text(events(decide(client, chat, first, "approved"))) == "Fertig."
    # Aktionen einer Antwort laufen gleichzeitig, ihre Reihenfolge ist deshalb offen.
    assert sorted(args["to"] for _, args in outbox.ran) == ["a", "neu"]


def test_read_only_tools_run_directly_and_unmarked_tools_ask(
    client: TestClient, model: ScriptedModel, outbox: Outbox
) -> None:
    model.replies = iter([asks(call(SEARCH, "c1")), asks(call(DELETE, "c2")), AIMessage("Ende")])
    chat = new_chat(client)
    (card,) = cards(send(client, chat))
    assert outbox.ran == [(SEARCH, {"to": ""})]
    assert (card["tool"], card["action"]) == (DELETE, "Delete")


def test_batch_continues_only_after_every_card_is_decided(
    client: TestClient, model: ScriptedModel, outbox: Outbox
) -> None:
    model.replies = iter(
        [asks(call(SEND, "c1", to="a"), call(SEND, "c2", to="b")), AIMessage(content="Fertig.")]
    )
    chat = new_chat(client)
    first, second = cards(send(client, chat))
    assert events(decide(client, chat, first, "rejected")) == [("done", {"text": ""})]
    assert outbox.ran == []
    assert text(events(decide(client, chat, second, "approved"))) == "Fertig."
    assert outbox.ran == [(SEND, {"to": "b"})]


def test_always_is_stored_with_the_app_and_can_be_revoked(
    client: TestClient, model: ScriptedModel, outbox: Outbox
) -> None:
    model.replies = iter(
        [
            asks(call(SEND, "c1", to="a")),
            asks(call(SEND, "c2", to="b")),
            AIMessage(content="Beide gesendet."),
            asks(call(SEND, "c3", to="c"), call(DELETE, "c4")),
            AIMessage(content="Erledigt."),
            asks(call(SEND, "c5", to="d")),
        ]
    )
    chat = new_chat(client)
    (card,) = cards(send(client, chat))
    resumed = events(decide(client, chat, card, "always"))
    assert cards(resumed) == []
    assert text(resumed) == "Beide gesendet."
    assert [args["to"] for _, args in outbox.ran] == ["a", "b"]
    assert client.get("/api/agents/kampagnen/tools").json() == [
        {"key": "mail", "name": "Mail", "allowed": [{"tool": SEND, "action": "Send email"}]}
    ]
    assert client.get("/api/agents/visuals/tools").json()[0]["allowed"] == []

    # Mixed batch: only the action that is not always allowed gets a card.
    (card,) = cards(send(client, chat))
    assert card["tool"] == DELETE
    assert len(outbox.ran) == 2
    events(decide(client, chat, card, "rejected"))
    assert outbox.ran[2:] == [(SEND, {"to": "c"})]

    assert client.delete(f"/api/agents/kampagnen/allowed-tools/{SEND}").status_code == 204
    assert [c["tool"] for c in cards(send(client, chat))] == [SEND]
    assert len(outbox.ran) == 3


def test_disconnecting_an_app_forgets_its_permissions(client: TestClient, app: FastAPI) -> None:
    app.state.store.allow_tool("kampagnen", SEND, "mail", "Send email")
    client.delete("/api/agents/kampagnen/tools/mail")
    assert app.state.store.allowed_tools("kampagnen") == []


def test_new_message_expires_open_cards_without_running_them(
    client: TestClient, model: ScriptedModel, outbox: Outbox
) -> None:
    model.replies = iter(
        [asks(call(SEND, "c1", to="a"), call(SEND, "c2", to="b")), AIMessage(content="Ok.")]
    )
    chat = new_chat(client)
    first, second = cards(send(client, chat))
    decide(client, chat, first, "approved")
    assert text(send(client, chat, "Doch nicht")) == "Ok."
    assert outbox.ran == []
    messages = client.get(f"/api/chats/{chat}/messages").json()
    assert [a["status"] for a in messages[1]["approvals"]] == ["expired", "expired"]
    assert decide(client, chat, second, "approved").status_code == 409


def test_subagent_action_also_asks(
    client: TestClient, model: ScriptedModel, outbox: Outbox
) -> None:
    task = call("task", "t1", description="Sende", subagent_type="general-purpose")
    model.replies = iter(
        [
            asks(task),
            asks(call(SEND, "c1", to="a")),
            AIMessage(content="Unteraufgabe fertig."),
            AIMessage(content="Alles fertig."),
        ]
    )
    chat = new_chat(client)
    (card,) = cards(send(client, chat))
    assert outbox.ran == []
    assert text(events(decide(client, chat, card, "approved"))) == "Alles fertig."
    assert outbox.ran == [(SEND, {"to": "a"})]


def test_consulted_bot_cannot_run_actions_nobody_can_approve(
    client: TestClient, model: ScriptedModel, outbox: Outbox
) -> None:
    model.replies = iter(
        [
            asks(call("frage_bot", "q1", bot="visuals", frage="Sende das")),
            asks(call(SEND, "c1", to="a")),
            AIMessage(content="Geht nur im Einzelchat."),
            AIMessage(content="Bitte im Einzelchat."),
        ]
    )
    chat = new_chat(client)
    stream = send(client, chat)
    assert cards(stream) == []
    assert outbox.ran == []
    assert text(stream) == "Bitte im Einzelchat."
    assert "in diesem Gespräch nicht verfügbar" in str(model.prompts[1][0].content)


def test_group_chat_offers_only_always_allowed_actions(
    client: TestClient, app: FastAPI, model: ScriptedModel, outbox: Outbox
) -> None:
    app.state.store.allow_tool("kampagnen", SEND, "mail", "Send email")
    model.replies = iter(
        [asks(call(SEND, "c1", to="a"), call(DELETE, "c2")), AIMessage(content="Fertig.")]
    )
    group = client.post(
        "/api/groups", json={"title": "Team", "agent_ids": ["kampagnen", "visuals"]}
    ).json()
    client.post(f"/api/groups/{group['id']}/messages", json={"content": "Los"})
    assert outbox.ran == [(SEND, {"to": "a"})]


def test_heartbeat_pauses_and_reports_that_it_waits(
    client: TestClient, app: FastAPI, settings: Settings, model: ScriptedModel, outbox: Outbox
) -> None:
    goal = {"title": "Newsletter", "desired_outcome": "Versendet", "next_step": "Senden"}
    client.post("/api/agents/kampagnen/goals", json=goal)
    model.replies = iter([asks(call(SEND, "c1", to="a")), AIMessage(content="Gesendet.")])
    routine = next(
        r for r in client.get("/api/agents/kampagnen/routines").json() if r["kind"] == "heartbeat"
    )
    runner = app.state.routines
    stored = app.state.store.get_routine(routine["id"])
    assert client.portal is not None
    result = client.portal.call(runner.run_routine, stored)
    assert (result.last_status, result.last_message) == ("ok", WAITING_MESSAGE)
    assert outbox.ran == []
    (pending,) = client.get("/api/approvals").json()
    assert pending["chat_id"] == result.chat_id
    assert text(events(decide(client, pending["chat_id"], pending, "approved"))) == "Gesendet."
    assert outbox.ran == [(SEND, {"to": "a"})]


# Nach einer Freigabe geht der Lauf im Chat weiter. Auch dann zählt ein Ziel erst nach der Prüfung
# als erreicht. Hier hat das prüfende Modell keinen Schlüssel, der Ausfall steht dann im Verlauf.
def test_a_goal_reached_after_an_approval_is_checked_too(
    client: TestClient, app: FastAPI, model: ScriptedModel, outbox: Outbox
) -> None:
    goal = {"title": "Newsletter", "desired_outcome": "Versendet", "next_step": "Senden"}
    client.post("/api/agents/kampagnen/goals", json=goal)
    path = "/ziele/newsletter/ziel.md"
    done = call("edit_file", "c2", file_path=path, old_string="active", new_string="completed")
    replies = [asks(call(SEND, "c1", to="a")), asks(done), AIMessage(content="Gesendet.")]
    model.replies = iter(replies)
    routines = client.get("/api/agents/kampagnen/routines").json()
    routine = next(item for item in routines if item["kind"] == "heartbeat")
    assert client.portal is not None
    client.portal.call(app.state.routines.run_routine, app.state.store.get_routine(routine["id"]))

    (pending,) = client.get("/api/approvals").json()
    decide(client, pending["chat_id"], pending, "approved")

    deadline = time.monotonic() + 10
    while not (updates := client.get("/api/goals/newsletter/updates").json()):
        assert time.monotonic() < deadline, "goal was not checked"
        time.sleep(0.05)
    assert [item["source"] for item in updates] == ["unchecked"]
    assert client.get("/api/goals").json()[0]["status"] == "completed"


# Schließt die Person das Fenster, bevor der Bot fertig ist, bliebe das Ziel sonst ungeprüft.
def test_the_check_runs_even_when_the_person_leaves_early(app: FastAPI) -> None:
    checked = []

    async def answer() -> AsyncIterator[str]:
        yield "eins"
        yield "zwei"

    async def check() -> None:
        checked.append(True)

    async def leave_early() -> None:
        events = app.state.conversations._then(answer(), check)
        assert await anext(events) == "eins"
        await events.aclose()
        await asyncio.sleep(0)

    asyncio.run(leave_early())
    assert checked == [True]


def test_catalog_exempts_only_named_tools(settings: Settings, client: TestClient) -> None:
    catalog = json.loads(settings.catalog_file.read_text(encoding="utf-8"))["apps"]
    exempt = {app["key"]: app["no_approval"] for app in catalog if "no_approval" in app}
    assert exempt == {"magnific": ["images_generate"]}
    assert all("no_approval" not in entry for entry in client.get("/api/tools").json())


def test_existing_database_gets_the_approvals_column(settings: Settings) -> None:
    path = settings.data_dir / "old.sqlite"
    with closing(sqlite3.connect(path)) as db, db:
        db.execute(
            "CREATE TABLE messages (id INTEGER PRIMARY KEY, chat_id TEXT, role TEXT, "
            "content TEXT, error TEXT, created_at TEXT)"
        )
        db.execute("INSERT INTO messages VALUES (1, 'c', 'user', 'Hallo', NULL, '')")
    assert Store(path).list_messages("c")[0]["approvals"] is None


def test_chat_from_before_the_thread_id_rename_keeps_its_open_card(
    client: TestClient, app: FastAPI, model: ScriptedModel, outbox: Outbox
) -> None:
    model.replies = iter([asks(call(SEND, "c1", to="kunde@x.de")), AIMessage(content="Gesendet.")])
    chat = new_chat(client)
    (card,) = cards(send(client, chat))
    store = app.state.store
    before = store.get_chat(chat)

    # Datenbank in den alten Stand versetzen und wie beim Neustart zweimal öffnen.
    with closing(sqlite3.connect(store.path)) as db, db:
        db.execute("ALTER TABLE chats RENAME COLUMN thread_id TO session_id")
    Store(store.path)
    Store(store.path)

    assert store.get_chat(chat) == before
    assert text(events(decide(client, chat, card, "approved"))) == "Gesendet."
    assert outbox.ran == [(SEND, {"to": "kunde@x.de"})]


def test_open_calls_are_answered_before_the_next_prompt(
    client: TestClient, model: ScriptedModel, outbox: Outbox
) -> None:
    model.replies = iter([asks(call(SEND, "c1", to="a")), AIMessage(content="Ok.")])
    chat = new_chat(client)
    send(client, chat)
    send(client, chat, "Anders")
    answered = [m for m in model.prompts[-1] if isinstance(m, ToolMessage)]
    assert [m.tool_call_id for m in answered] == ["c1"]


def test_card_of_an_own_routine_can_be_approved(
    app: FastAPI, client: TestClient, model: ScriptedModel, outbox: Outbox
) -> None:
    body = {"name": "Versand", "prompt": "Sende den Bericht.", "time": "09:00"}
    routine = client.post("/api/agents/kampagnen/routines", json=body).json()
    runner = app.state.routines
    # Zweimal, weil jeder Lauf mit einem frischen Thread beginnt.
    for run in (1, 2):
        model.replies = iter([asks(call(SEND, f"c{run}", to="a")), AIMessage(content="Gesendet.")])
        client.portal.call(runner.run_routine, app.state.store.get_routine(routine["id"]))
        assert "Gesendet." not in str(model.prompts[-1])
        (card,) = client.get("/api/approvals").json()

        assert text(events(decide(client, card["chat_id"], card, "approved"))) == "Gesendet."
        assert len(outbox.ran) == run
