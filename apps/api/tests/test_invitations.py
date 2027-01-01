"""Inviting with a link: it works once, only for a few days, and only until it is taken back."""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver

from harness_api import invitations
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from tests.conftest import make_settings, scripted

ADDRESS = "https://nordhang.tail1234.ts.net:8443"
SHARE = "https://login.tailscale.com/admin/invite/abc123"
ADMIN = {"Authorization": "Bearer admin-code"}


def start(folder: Path, **settings: object) -> TestClient:
    values = make_settings(folder, admin_name="Alex", **settings)
    engine = DeepAgentsEngine(values, InMemorySaver(), model_factory=lambda *_: scripted())
    return TestClient(create_app(values, engine))


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    with start(tmp_path, access_code="admin-code", phone_url=ADDRESS) as test_client:
        yield test_client


def invite(client: TestClient, name: str = "Mia") -> dict[str, str]:
    answer = client.post("/api/people/invitations", json={"name": name}, headers=ADMIN)
    return answer.json()


def parts(link: str) -> dict[str, str]:
    return {key: values[0] for key, values in parse_qs(urlsplit(link).fragment).items()}


def join(client: TestClient, link: str):  # noqa: ANN201 - the answer as it is
    return client.post("/api/join", json={"code": parts(link)["code"]})


def person(client: TestClient) -> dict[str, object]:
    return client.get("/api/people", headers=ADMIN).json()[0]


def test_link_brings_a_person_to_their_own_workspace(client: TestClient) -> None:
    client.put("/api/people/invitations/share-link", json={"link": SHARE}, headers=ADMIN)
    invited = invite(client)
    assert (person(client)["active"], person(client)["invited"]) == (False, True)

    code = join(client, invited["link"]).json()["access_code"]
    setup = client.get("/api/setup", headers={"Authorization": f"Bearer {code}"}).json()
    assert (setup["person"]["name"], setup["person"]["is_admin"]) == ("Mia", False)
    assert (person(client)["active"], person(client)["invited"]) == (True, False)


# Der Anbieter der Seite darf nichts über die Firma erfahren.
def test_everything_secret_stays_behind_the_hash(client: TestClient) -> None:
    client.put("/api/people/invitations/share-link", json={"link": SHARE}, headers=ADMIN)
    link = invite(client)["link"]
    assert link.partition("#")[0] == invitations.PAGE
    assert (parts(link)["server"], parts(link)["tailscale"]) == (ADDRESS, SHARE)


def test_link_works_only_once(client: TestClient) -> None:
    link = invite(client)["link"]
    assert join(client, link).status_code == 200
    assert join(client, link).status_code == 403


def test_link_expires(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    link = invite(client)["link"]

    class Later(datetime):
        @classmethod
        def now(cls, tz=None):  # noqa: ANN001, ANN206
            return datetime.now(UTC) + timedelta(days=invitations.VALID_DAYS, minutes=1)

    monkeypatch.setattr(invitations, "datetime", Later)
    assert join(client, link).status_code == 403
    assert person(client)["invited"] is False


def test_new_link_or_lock_takes_the_old_one_back(client: TestClient) -> None:
    first = invite(client)["link"]
    path = f"/api/people/{person(client)['id']}"
    second = client.post(f"{path}/invitation", headers=ADMIN).json()["link"]
    assert join(client, first).status_code == 403
    client.delete(path, headers=ADMIN)
    assert join(client, second).status_code == 403


def test_own_new_code_and_withdrawing_close_an_open_link(client: TestClient) -> None:
    code = join(client, invite(client)["link"]).json()["access_code"]
    path = f"/api/people/{person(client)['id']}/invitation"
    again = client.post(path, headers=ADMIN).json()
    assert again["replaces"] is True
    member = {"Authorization": f"Bearer {code}"}
    code = client.post("/api/phone/code", headers=member).json()["code"]
    assert join(client, again["link"]).status_code == 403

    link = client.post(path, headers=ADMIN).json()["link"]
    client.delete(path, headers=ADMIN)
    assert join(client, link).status_code == 403
    member = {"Authorization": f"Bearer {code}"}
    assert client.get("/api/agents", headers=member).status_code == 200


# Wer ein neues Gerät verbindet, soll am alten nicht schon vorher ausgesperrt sein.
def test_access_stays_until_the_new_link_is_used(client: TestClient) -> None:
    old = join(client, invite(client)["link"]).json()["access_code"]
    headers = {"Authorization": f"Bearer {old}"}
    path = f"/api/people/{person(client)['id']}/invitation"
    link = client.post(path, headers=ADMIN).json()["link"]
    assert client.get("/api/agents", headers=headers).status_code == 200
    join(client, link)
    assert client.get("/api/agents", headers=headers).status_code == 401


def test_only_admins_invite(client: TestClient) -> None:
    code = join(client, invite(client)["link"]).json()["access_code"]
    member = {"Authorization": f"Bearer {code}"}
    body = {"name": "Ben"}
    assert client.post("/api/people/invitations", json=body, headers=member).status_code == 403
    assert client.get("/api/people/invitations", headers=member).status_code == 403
    assert client.post("/api/people/invitations", json=body).status_code == 401


@pytest.mark.parametrize(
    "link", ["https://example.com/", f"{SHARE}'; rm", "http://x", f"{SHARE}\n#"]
)
def test_takes_only_links_from_tailscale(client: TestClient, link: str) -> None:
    path = "/api/people/invitations/share-link"
    assert client.put(path, json={"link": link}, headers=ADMIN).status_code == 422


def test_without_an_address_nobody_is_added(tmp_path: Path) -> None:
    with start(tmp_path, access_code="admin-code") as client:
        answer = client.post("/api/people/invitations", json={"name": "Mia"}, headers=ADMIN)
        assert answer.status_code == 409
        assert client.get("/api/people", headers=ADMIN).json() == []
        assert client.get("/api/people/invitations", headers=ADMIN).json()["possible"] is False
