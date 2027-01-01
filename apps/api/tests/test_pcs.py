"""Einen zweiten PC verbinden: ihn im Tailscale-Netz finden, mit kurzem Code hereinkommen."""

import json
from collections.abc import Iterator
from functools import partial
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from harness_api import nearby
from harness_api.main import create_app
from harness_api.pairing import VALID_SECONDS, Pairing
from harness_api.phone import PhoneAccess
from tests.conftest import PausingEngine, make_settings

NAME = "werkstatt.beispiel.ts.net"
URL = f"https://{NAME}:8443"
# So kommt eine Anfrage an, die Tailscale von einem anderen PC weiterreicht.
ELSEWHERE = {"X-Forwarded-For": "100.64.0.2"}


def peer(
    name: str, system: str = "linux", *, online: bool = True, user: int = 1
) -> dict[str, object]:
    return {"DNSName": f"{name}.beispiel.ts.net.", "OS": system, "Online": online, "UserID": user}


@pytest.fixture(autouse=True)
def tailscale(monkeypatch: pytest.MonkeyPatch) -> dict[str, object]:
    """Ersetzt das Programm „tailscale“. Was im Netz ist, steht in „Peer“."""
    status: dict[str, object] = {
        "BackendState": "Running",
        "Self": {"DNSName": f"{NAME}.", "UserID": 1},
    }

    async def run(*args: str) -> tuple[bool, str]:
        return True, json.dumps(status if args[0] == "status" else {})

    monkeypatch.setattr("harness_api.main.PhoneAccess", partial(PhoneAccess, run=run))
    return status


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    with TestClient(create_app(make_settings(tmp_path), engine=PausingEngine())) as test_client:
        yield test_client


def test_finds_only_computers_on_which_a_harness_answers(
    client: TestClient, tailscale: dict[str, object], monkeypatch: pytest.MonkeyPatch
) -> None:
    def answer(request: httpx.Request) -> httpx.Response:
        name = request.url.host.partition(".")[0]
        if name == "stumm":
            raise httpx.ConnectError("niemand da")
        if name == "fremd":
            return httpx.Response(200, json=["etwas anderes"])
        assert str(request.url).endswith(":8443/api/health")
        return httpx.Response(200, json={"status": "ok", "busy": False})

    monkeypatch.setattr(
        nearby.httpx,
        "AsyncClient",
        partial(httpx.AsyncClient, transport=httpx.MockTransport(answer)),
    )
    assert client.get("/api/pcs/nearby").json() == []
    tailscale["Peer"] = {
        "1": peer("linux-pc"),
        "2": peer("stumm"),
        "3": peer("fremd", "windows"),
        "4": peer("telefon", "iOS"),
        "5": peer("ausgeschaltet", online=False),
        "6": peer("laptop", "macOS"),
        "7": peer("kollegin", user=2),
    }
    assert client.get("/api/pcs/nearby").json() == [
        {"name": "laptop", "url": "https://laptop.beispiel.ts.net:8443"},
        {"name": "linux-pc", "url": "https://linux-pc.beispiel.ts.net:8443"},
    ]


def test_says_when_tailscale_is_signed_out(
    client: TestClient, tailscale: dict[str, object]
) -> None:
    tailscale["BackendState"] = "NeedsLogin"
    for answer in (client.get("/api/pcs/nearby"), client.post("/api/pcs/code")):
        assert answer.status_code == 409 and "melde dich an" in answer.json()["detail"]


def test_short_code_lets_another_pc_in_once(client: TestClient) -> None:
    shown = client.post("/api/pcs/code").json()
    assert shown["url"] == URL and len(shown["code"]) == 6

    def pair() -> httpx.Response:
        return client.post("/api/pair", json={"code": shown["code"]}, headers=ELSEWHERE)

    access = pair().json()["access_code"]
    headers = {**ELSEWHERE, "Authorization": f"Bearer {access}"}
    assert client.get("/api/agents", headers=ELSEWHERE).status_code == 401
    assert client.get("/api/agents", headers=headers).status_code == 200
    assert pair().status_code == 403
    stale = client.post("/api/pcs/code").json()["code"]
    client.post("/api/phone/code")
    assert client.post("/api/pair", json={"code": stale}).status_code == 403
    # Ein Gast von außen darf sich den Code nicht selbst holen.
    assert client.post("/api/pcs/code", headers=ELSEWHERE).status_code == 401


def test_on_a_server_everyone_passes_on_their_own_access(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, access_code="admin-code", phone_url=URL)
    with TestClient(create_app(settings, engine=PausingEngine())) as client:
        admin = {"Authorization": "Bearer admin-code"}
        mia = client.post("/api/people", json={"name": "Mia"}, headers=admin).json()["code"]
        own = {"Authorization": f"Bearer {mia}"}
        short = client.post("/api/pcs/code", headers=own).json()["code"]
        assert client.post("/api/pair", json={"code": short}).json() == {"access_code": mia}
        assert client.get("/api/pcs/nearby", headers=own).status_code == 403


def test_short_codes_expire_and_cannot_be_guessed() -> None:
    clock = [0.0]
    pairing = Pairing(now=lambda: clock[0])
    short = pairing.offer("geheim")
    clock[0] = VALID_SECONDS + 1
    assert pairing.redeem(short) is None

    short = pairing.offer("geheim")
    wrong = f"{(int(short) + 1) % 10**6:06}"
    for _ in range(5):
        assert pairing.redeem(wrong) is None
    assert pairing.redeem(short) is None

    # Wer sich selbst neue Codes holt, darf damit nicht weiterraten.
    short = pairing.offer("geheim")
    for _ in range(5):
        pairing.redeem(wrong if wrong != short else f"{(int(short) + 1) % 10**6:06}")
        pairing.offer("anderer")
    assert pairing.redeem(short) is None

    first, second = pairing.offer("geheim"), pairing.offer("geheim")
    if first != second:
        assert pairing.redeem(first) is None
    assert pairing.redeem(second) == "geheim"
