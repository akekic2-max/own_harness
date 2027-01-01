"""Mitteilungen aufs Handy, von der Anmeldung bis zum entschlüsselten Text auf dem Gerät.

Nachgestellt ist nur der Dienst von Apple oder Google: ein kleiner Server, der wie das echte Gerät
entschlüsselt.
"""

import json
import re
import time
from base64 import urlsafe_b64decode, urlsafe_b64encode
from collections.abc import Callable, Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from threading import Thread
from typing import Any

import http_ece
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi import FastAPI
from fastapi.testclient import TestClient

from harness_api.engine import EngineEvent
from harness_api.main import create_app
from tests.conftest import PausingEngine, answering, leave_during_answer, make_settings

Leave = Callable[[str], None]
ADMIN = {"Authorization": "Bearer admin-code"}
CARD = {
    "id": "karte-0",
    "tool": "mail_send",
    "app_key": "mail",
    "app": "Mail",
    "action": "Newsletter senden",
    "args": [],
    "status": "pending",
}


class Phone:
    """Ein Handy samt seinem Dienst: nimmt Mitteilungen an und entschlüsselt sie."""

    def __init__(self) -> None:
        self.status = 201
        self.received: list[dict[str, Any]] = []
        self.signatures: list[str] = []
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.auth = b"0123456789abcdef"
        phone = self

        class Service(BaseHTTPRequestHandler):
            def do_POST(self) -> None:  # noqa: N802 - so heißt es in der Bibliothek
                body = self.rfile.read(int(self.headers["Content-Length"]))
                text = http_ece.decrypt(body, private_key=phone.key, auth_secret=phone.auth)
                phone.received.append(json.loads(text))
                phone.signatures.append(self.headers["Authorization"])
                self.send_response(phone.status)
                self.end_headers()

            def log_message(self, *_: Any) -> None:
                pass

        self.server = HTTPServer(("127.0.0.1", 0), Service)
        self.address = f"http://127.0.0.1:{self.server.server_port}"
        Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    def subscription(self) -> dict[str, Any]:
        point = self.key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
        keys = {"p256dh": encoded(point), "auth": encoded(self.auth)}
        return {"endpoint": f"{self.address}/geraet", "keys": keys}


def encoded(data: bytes) -> str:
    return urlsafe_b64encode(data).decode().rstrip("=")


@pytest.fixture
def phone(monkeypatch: pytest.MonkeyPatch) -> Iterator[Phone]:
    phone = Phone()
    for module in ("push", "push_routes"):
        monkeypatch.setattr(
            f"harness_api.{module}.PUSH_SERVICES", re.compile(re.escape(phone.address))
        )
    yield phone
    phone.close()


@pytest.fixture
def engine() -> PausingEngine:
    return PausingEngine()


@pytest.fixture
def app(tmp_path: Path, engine: PausingEngine) -> FastAPI:
    return create_app(make_settings(tmp_path, access_code="admin-code"), engine=engine)


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app, headers=ADMIN) as test_client:
        yield test_client


def register(client: TestClient, phone: Phone, **headers: str) -> None:
    answer = client.put("/api/push/devices", json=phone.subscription(), headers=headers)
    assert answer.status_code == 204


def wait_until(ready: Callable[[], Any]) -> None:
    end = time.monotonic() + 5
    while not ready():
        assert time.monotonic() < end, "nicht rechtzeitig fertig"
        time.sleep(0.01)


@pytest.fixture
def leave(client: TestClient, app: FastAPI, engine: PausingEngine) -> Leave:
    """Schickt eine Nachricht, und niemand wartet auf die Antwort."""
    return lambda place: leave_during_answer(client, app, engine, f"{place}/messages", **ADMIN)


def new_chat(client: TestClient) -> str:
    return client.post("/api/agents/visuals/chats").json()["id"]


def test_answer_reaches_the_phone_when_nobody_watches(
    client: TestClient, engine: PausingEngine, leave: Leave, phone: Phone
) -> None:
    register(client, phone)
    chat = new_chat(client)
    leave(f"/api/chats/{chat}")
    wait_until(lambda: phone.received)
    (note,) = phone.received
    assert note["text"] == "Anfang. Ende."
    assert note["place"] == {"agentId": "visuals", "chatId": chat, "groupId": None}
    assert note["title"] == "Visuals-Agent"


def test_watched_or_stopped_answer_stays_quiet(
    client: TestClient, engine: PausingEngine, phone: Phone
) -> None:
    register(client, phone)
    chat = new_chat(client)
    ask = lambda: client.post(f"/api/chats/{chat}/messages", json={"content": "Hallo"})  # noqa: E731
    ask()
    with answering(engine, ask):
        client.delete(f"/api/chats/{chat}/answer")
    time.sleep(0.2)
    assert not phone.received


def test_waiting_approval_reaches_the_phone_in_its_language(
    client: TestClient, engine: PausingEngine, leave: Leave, phone: Phone
) -> None:
    register(client, phone, **{"X-UI-Language": "en"})
    engine.first = EngineEvent("approval", data=dict(CARD))
    leave(f"/api/chats/{new_chat(client)}")
    wait_until(lambda: phone.received)
    assert phone.received[0]["text"] == "Waiting for your approval: Newsletter senden"


def test_approval_of_a_daily_run_reaches_the_phone(
    client: TestClient, engine: PausingEngine, phone: Phone
) -> None:
    register(client, phone)
    routine = {"name": "Newsletter", "prompt": "Schick ihn", "time": "08:00"}
    added = client.post("/api/agents/visuals/routines", json=routine).json()
    run = f"/api/agents/visuals/routines/{added['id']}/run"
    client.post(run)
    wait_until(lambda: len(engine.requests) == 1)
    engine.first = EngineEvent("approval", data=dict(CARD))
    wait_until(lambda: client.post(run).status_code < 300)
    wait_until(lambda: phone.received)
    (note,) = phone.received
    assert note["text"] == "Wartet auf deine Freigabe: Newsletter senden"


def test_group_answer_reaches_the_phone(
    client: TestClient, engine: PausingEngine, leave: Leave, phone: Phone
) -> None:
    register(client, phone)
    members = {"title": "Sommeraktion", "agent_ids": ["kampagnen", "visuals"]}
    group = client.post("/api/groups", json=members).json()["id"]
    leave(f"/api/groups/{group}")
    wait_until(lambda: phone.received)
    note = phone.received[0]
    assert (note["title"], note["place"]["groupId"]) == ("Sommeraktion", group)


def test_message_is_signed_with_the_published_key(
    client: TestClient, leave: Leave, phone: Phone
) -> None:
    register(client, phone)
    leave(f"/api/chats/{new_chat(client)}")
    wait_until(lambda: phone.received)
    token = re.search(r"t=([^,]+)", phone.signatures[0])
    public = client.get("/api/push/key").json()["key"]
    point = urlsafe_b64decode(public + "=" * (-len(public) % 4))
    key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), point)
    assert token
    claims = jwt.decode(token[1], key, algorithms=["ES256"], audience=phone.address)
    assert claims["sub"].startswith("https://")


def test_deleted_app_is_forgotten(client: TestClient, leave: Leave, phone: Phone) -> None:
    register(client, phone)
    phone.status = 410
    for _ in range(2):
        leave(f"/api/chats/{new_chat(client)}")
        time.sleep(0.2)
    assert len(phone.received) == 1


def test_signed_off_phone_gets_nothing(client: TestClient, leave: Leave, phone: Phone) -> None:
    register(client, phone)
    endpoint = {"endpoint": phone.subscription()["endpoint"]}
    assert client.request("DELETE", "/api/push/devices", json=endpoint).status_code == 204
    leave(f"/api/chats/{new_chat(client)}")
    time.sleep(0.2)
    assert not phone.received


# Nach einem verlorenen Handy gibt der Admin einen neuen Code aus. Das alte Gerät ist damit draußen.
def test_new_access_code_ends_notifications_on_old_devices(
    client: TestClient, app: FastAPI, phone: Phone
) -> None:
    invited = client.post("/api/people", json={"name": "Mia"}).json()
    (mia,) = client.get("/api/people").json()
    register(client, phone, Authorization=f"Bearer {invited['code']}")
    push = app.state.push
    person = app.state.push.devices.people.by_code(invited["code"])
    assert push.devices.of(person)
    client.post(f"/api/people/{mia['id']}/code")
    assert not push.devices.of(person)


def test_only_known_push_services_are_accepted(client: TestClient) -> None:
    phone = Phone()
    phone.close()
    for endpoint in ("http://192.168.0.1/", "https://fcm.googleapis.com.example.com/x"):
        body = {**phone.subscription(), "endpoint": endpoint}
        assert client.put("/api/push/devices", json=body).status_code == 422
    body = {**phone.subscription(), "endpoint": "https://web.push.apple.com/abc"}
    assert client.put("/api/push/devices", json=body).status_code == 204


def test_muted_bot_stays_quiet_while_others_still_notify(
    client: TestClient, leave: Leave, phone: Phone
) -> None:
    register(client, phone)
    bot = "/api/push/agents/visuals"
    assert client.get(bot).json() == {"on": True}
    assert client.put(bot, json={"on": False}).status_code == 204
    assert client.get(bot).json() == {"on": False}

    leave(f"/api/chats/{new_chat(client)}")
    group = client.post(
        "/api/groups", json={"title": "Team", "agent_ids": ["visuals", "kampagnen"]}
    ).json()["id"]
    leave(f"/api/groups/{group}")
    wait_until(lambda: phone.received)
    assert [note["title"] for note in phone.received] == ["Team"]

    client.put(bot, json={"on": True})
    assert client.get(bot).json() == {"on": True}
