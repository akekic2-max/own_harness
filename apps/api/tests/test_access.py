"""Several people on one server: everyone sees only what is theirs or shared with them."""

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from langgraph.checkpoint.memory import InMemorySaver

from harness_api import main
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from tests.conftest import ScriptedModel, make_settings, scripted

BOT = {
    "name": "Texter",
    "tagline": "Schreibt Texte",
    "color": "#2563eb",
    "instructions": "Du schreibst kurze, klare Texte für das Marketing.",
}


@dataclass
class Caller:
    """One person's requests."""

    client: TestClient
    code: str
    id: str = "admin"

    def __call__(self, method: str, path: str, **kwargs: object) -> Response:
        headers = {"Authorization": f"Bearer {self.code}"}
        return self.client.request(method, f"/api{path}", headers=headers, **kwargs)

    def bots(self) -> list[str]:
        return [bot["id"] for bot in self("GET", "/agents").json()]

    def new_bot(self) -> str:
        return self("POST", "/agents", json=BOT).json()["id"]

    def new_chat(self, bot: str) -> str:
        return self("POST", f"/agents/{bot}/chats").json()["id"]


@pytest.fixture
def model() -> ScriptedModel:
    return scripted()


@pytest.fixture
def client(tmp_path: Path, model: ScriptedModel) -> Iterator[TestClient]:
    settings = make_settings(tmp_path, access_code="admin-code", admin_name="Alex")
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine)) as test_client:
        yield test_client


@pytest.fixture
def admin(client: TestClient) -> Caller:
    return Caller(client, "admin-code")


def invite(admin: Caller, name: str) -> Caller:
    person = admin("POST", "/people", json={"name": name}).json()
    return Caller(admin.client, person["code"], person["id"])


@pytest.fixture
def mia(admin: Caller) -> Caller:
    return invite(admin, "Mia")


@pytest.fixture
def ben(admin: Caller) -> Caller:
    return invite(admin, "Ben")


# --- Zugangscode ---


def test_only_a_valid_code_opens_the_server(client: TestClient, admin: Caller) -> None:
    assert client.get("/api/agents").status_code == 401
    assert Caller(client, "falsch")("GET", "/agents").status_code == 401
    assert Caller(client, "")("GET", "/agents").status_code == 401
    assert admin("GET", "/agents").status_code == 200


def test_browser_can_read_the_rejection(client: TestClient) -> None:
    response = client.get("/api/agents", headers={"Origin": "http://localhost:3000"})
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
    assert response.json() == {"detail": "Der Zugangscode stimmt nicht."}


def test_file_token_opens_only_the_own_files(
    client: TestClient, admin: Caller, mia: Caller
) -> None:
    token = {"file_token": mia("GET", "/setup").json()["file_token"]}
    bot = mia.new_bot()
    own = f"/api/agents/{bot}/library/file"
    foreign = "/api/agents/kampagnen/library/file"
    assert client.get(own, params={"path": "agent.json"}).status_code == 401
    assert client.get(own, params={"path": "agent.json", **token}).status_code != 401
    assert client.get(foreign, params={"path": "agent.json", **token}).json() == {
        "detail": "Agent nicht gefunden"
    }
    assert client.get("/api/agents", params=token).status_code == 401
    assert client.delete(f"/api/agents/{bot}/avatar", params=token).status_code == 401


def test_locked_person_gets_out_and_back_in_with_a_new_code(admin: Caller, mia: Caller) -> None:
    bot = mia.new_bot()
    admin("DELETE", f"/people/{mia.id}")
    assert mia("GET", "/agents").status_code == 401
    assert bot not in admin.bots()
    mia.code = admin("POST", f"/people/{mia.id}/code").json()["code"]
    assert mia.bots() == [bot]


def test_no_code_is_needed_on_the_own_device(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: scripted())
    with TestClient(create_app(settings, engine)) as client:
        assert len(client.get("/api/agents").json()) == 3
        assert client.post("/api/people", json={"name": "Mia"}).status_code == 409


def test_agent_never_opens_to_other_devices_without_code(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("HARNESS_HOST", "100.64.0.1")
    monkeypatch.delenv("HARNESS_ACCESS_CODE", raising=False)
    monkeypatch.setattr("uvicorn.run", lambda *_, **__: pytest.fail("started without a code"))
    with pytest.raises(SystemExit, match="HARNESS_ACCESS_CODE"):
        main.run()


# --- Eigene Bots ---


def test_everyone_sees_only_their_own_bots(admin: Caller, mia: Caller, ben: Caller) -> None:
    bot = mia.new_bot()
    assert mia.bots() == [bot]
    assert ben.bots() == []
    assert bot not in admin.bots()


# Geht jede Route durch, in deren Adresse ein Bot, Chat oder Gruppenchat steht. So fällt auch eine
# künftige Route auf, die jemand ohne Prüfung einbaut.
def test_foreign_bots_chats_and_groups_do_not_exist(
    client: TestClient, admin: Caller, mia: Caller
) -> None:
    bot = mia.new_bot()
    chat = mia.new_chat(bot)
    members = [bot, mia.new_bot()]
    group = mia("POST", "/groups", json={"title": "G", "agent_ids": members}).json()["id"]
    values = {"agent_id": bot, "chat_id": chat, "group_id": group}
    checked = 0
    for path, operations in client.app.openapi()["paths"].items():
        if not any(f"{{{name}}}" in path for name in values):
            continue
        address = path.removeprefix("/api")
        for name, value in values.items():
            address = address.replace(f"{{{name}}}", value)
        address = address.replace("{", "").replace("}", "")
        for method in operations:
            response = admin(method.upper(), address, json={})
            assert response.status_code == 404, f"{method} {path}"
            checked += 1
    assert checked > 40
    assert mia("GET", f"/chats/{chat}/messages").status_code == 200


def test_lists_leave_out_what_belongs_to_others(admin: Caller, mia: Caller) -> None:
    bots = [mia.new_bot(), mia.new_bot()]
    mia("POST", "/groups", json={"title": "Team", "agent_ids": bots})
    assert len(mia("GET", "/groups").json()) == 1
    assert admin("GET", "/groups").json() == []


def test_group_cannot_pull_in_a_foreign_bot(mia: Caller) -> None:
    body = {"title": "Team", "agent_ids": [mia.new_bot(), "kampagnen"]}
    assert mia("POST", "/groups", json=body).status_code == 422


# --- Freigeschaltete Bots ---


def test_only_the_owner_teaches_a_shared_bot(admin: Caller, mia: Caller, ben: Caller) -> None:
    skill = {"title": "Newsletter", "description": "Für Newsletter", "steps": "1. Thema"}
    admin("PUT", "/people/bots/kampagnen", json={"person_ids": [mia.id]})
    assert mia("POST", "/agents/kampagnen/skills", json=skill).status_code == 403
    assert ben("POST", "/agents/kampagnen/skills", json=skill).status_code == 404
    assert admin("POST", "/agents/kampagnen/skills", json=skill).status_code == 201
    assert mia("DELETE", "/agents/kampagnen/skills/newsletter").status_code == 403
    assert mia("POST", f"/chats/{admin.new_chat('kampagnen')}/skill-draft").status_code == 404


def test_admin_shares_a_bot_and_takes_it_back(admin: Caller, mia: Caller, ben: Caller) -> None:
    admin("PUT", "/people/bots/kampagnen", json={"person_ids": [mia.id]})
    assert mia.bots() == ["kampagnen"]
    assert ben.bots() == []
    chat = mia.new_chat("kampagnen")
    admin("PUT", "/people/bots/kampagnen", json={"person_ids": []})
    assert mia.bots() == []
    assert mia("GET", f"/chats/{chat}/messages").status_code == 404


def test_chats_with_a_shared_bot_stay_private(admin: Caller, mia: Caller) -> None:
    admin("PUT", "/people/bots/kampagnen", json={"person_ids": [mia.id]})
    own, foreign = admin.new_chat("kampagnen"), mia.new_chat("kampagnen")
    assert [c["id"] for c in admin("GET", "/agents/kampagnen/chats").json()] == [own]
    assert admin("GET", f"/chats/{foreign}/messages").status_code == 404
    mia("DELETE", "/agents/kampagnen/chats")
    assert admin("GET", f"/chats/{own}/messages").status_code == 200


def test_bot_list_shows_only_the_own_last_message(admin: Caller, mia: Caller) -> None:
    admin("PUT", "/people/bots/kampagnen", json={"person_ids": [mia.id]})
    chat = admin.new_chat("kampagnen")
    admin("POST", f"/chats/{chat}/messages", json={"content": "Nur für mich"})

    def last_chat(person: Caller) -> object:
        bots = person("GET", "/agents").json()
        return next(bot["last_chat"] for bot in bots if bot["id"] == "kampagnen")

    assert last_chat(admin) is not None
    assert last_chat(mia) is None


def test_shared_bot_can_be_used_but_not_changed(admin: Caller, mia: Caller) -> None:
    admin("PUT", "/people/bots/kampagnen", json={"person_ids": [mia.id]})
    goal = {"title": "Messe", "desired_outcome": "Stand steht", "next_step": "Budget"}
    assert mia("POST", "/agents/kampagnen/goals", json=goal).status_code == 201
    assert mia("PUT", "/push/agents/kampagnen", json={"on": False}).status_code == 204
    assert admin("GET", "/push/agents/kampagnen").json() == {"on": True}
    for method, path, body in [
        ("PATCH", "", {"name": "Meiner"}),
        ("DELETE", "", None),
        ("PUT", "/instructions", {"content": "neu"}),
        ("PUT", "/model", {"provider": "opencode", "model": "x"}),
        ("POST", "/memory/reset", None),
        ("POST", "/tools/notion/connect", {"ui_origin": "http://localhost:3000"}),
        ("POST", "/tools/notion/connect", {"ui_origin": "https://buero.beispiel.ts.net:8443"}),
    ]:
        assert mia(method, f"/agents/kampagnen{path}", json=body).status_code == 403, path


def test_shared_bot_knows_who_it_talks_to_and_hides_other_bots(
    admin: Caller, mia: Caller, model: ScriptedModel
) -> None:
    admin("PUT", "/people/bots/kampagnen", json={"person_ids": [mia.id]})
    for person, name, sees_team in [(admin, "Alex", True), (mia, "Mia", False)]:
        chat = person.new_chat("kampagnen")
        person("POST", f"/chats/{chat}/messages", json={"content": "Hallo"})
        prompt = str(model.prompts[-1][0].content)
        assert name in prompt
        assert ("Visuals-Agent" in prompt) is sees_team
        # Täglich laufen lassen darf den Bot nur sein Besitzer.
        assert ("Wiederkehrendes anbieten" in prompt) is sees_team


# --- Was nur der Admin darf ---


def test_members_use_the_shared_knowledge_but_only_the_admin_changes_it(mia: Caller) -> None:
    assert mia("GET", "/knowledge/rules").status_code == 200
    assert mia("PUT", "/knowledge/rules", json={"content": "x"}).status_code == 403
    assert mia("PATCH", "/knowledge/brand", json={"brief": "x"}).status_code == 403
    assert mia("GET", "/knowledge/flags").status_code == 403
    assert mia("PUT", "/providers/anthropic/key", json={"key": "x"}).status_code == 403
    choice = {"provider": "anthropic", "model": "x"}
    assert mia("PUT", "/setup/model", json=choice).status_code == 403
    assert mia("GET", "/people").status_code == 403
    assert mia("POST", "/people", json={"name": "Eva"}).status_code == 403
    assert mia("PUT", "/people/bots/kampagnen", json={"person_ids": [mia.id]}).status_code == 403


def test_admin_sees_name_and_owner_of_every_bot(admin: Caller, mia: Caller) -> None:
    bot = mia.new_bot()
    listed = {item["id"]: item for item in admin("GET", "/people/bots").json()}
    assert (listed[bot]["name"], listed[bot]["owner"]) == ("Texter", "Mia")
    assert listed["kampagnen"]["owner"] == "Alex"


def test_private_chats_do_not_reach_the_shared_knowledge(admin: Caller, mia: Caller) -> None:
    chat = mia.new_chat(mia.new_bot())
    own = admin.new_chat("kampagnen")
    assert admin.client.app.state.curator.private_chats() == {chat}
    assert own not in admin.client.app.state.curator.private_chats()


def test_member_chat_of_a_daily_run_stays_out_of_the_shared_knowledge(
    admin: Caller, mia: Caller
) -> None:
    app = admin.client.app
    routine = app.state.store.list_routines(mia.new_bot())[0]
    chat = app.state.routines.routine_chat(routine).id
    assert mia("PATCH", f"/chats/{chat}", json={"title": "Umbenannt"}).status_code == 200
    assert app.state.curator.private_chats() == {chat}


def test_bots_of_a_locked_person_rest_but_stay_usable_for_others(
    admin: Caller, mia: Caller, ben: Caller
) -> None:
    bot = mia.new_bot()
    admin("PUT", f"/people/bots/{bot}", json={"person_ids": [ben.id]})
    app = admin.client.app
    runner = app.state.routines
    runner.now = lambda: datetime.now(UTC) + timedelta(days=1)
    for item in app.state.store.list_routines():
        app.state.store.update_routine(item.id, time="00:00")

    def bots_that_ran() -> set[str]:
        return {item.agent_id for item in admin.client.portal.call(runner.tick)}

    admin("DELETE", f"/people/{mia.id}")
    ran = bots_that_ran()
    assert "kampagnen" in ran
    assert bot not in ran
    chat = ben.new_chat(bot)
    answer = ben("POST", f"/chats/{chat}/messages", json={"content": "Hallo"})
    assert "Fertig." in answer.text

    admin("POST", f"/people/{mia.id}/code")
    assert bots_that_ran() == {bot}


def test_only_the_admin_sets_up_the_teams_slack_app(admin: Caller, mia: Caller) -> None:
    client = {"client_id": "111.222", "client_secret": "geheim"}
    assert mia("PUT", "/tools/slack/client", json=client).status_code == 403
    assert admin("PUT", "/tools/slack/client", json=client).status_code == 204


def test_everyone_finishes_only_their_own_setup(admin: Caller, mia: Caller) -> None:
    assert mia("PUT", "/setup/finished").status_code == 204
    assert mia("GET", "/setup").json()["finished"] is True
    assert admin("GET", "/setup").json()["finished"] is False


# --- Die Workspaces der anderen ---


def test_everyone_sees_who_has_which_bot_but_not_their_chats(
    admin: Caller, mia: Caller, ben: Caller
) -> None:
    private, shared = mia.new_bot(), mia.new_bot()
    admin("PUT", f"/people/bots/{shared}", json={"person_ids": [ben.id]})
    mia.new_chat(shared)

    own, host, colleague = ben("GET", "/workspaces").json()

    assert (own["name"], own["own"], own["bots"]) == ("Ben", True, [])
    assert (host["name"], host["own"]) == ("Alex", False)
    assert colleague["name"] == "Mia"
    assert {bot["id"]: bot["usable"] for bot in colleague["bots"]} == {private: False, shared: True}
    assert not {"last_chat", "model", "skills"} & colleague["bots"][0].keys()


def test_a_locked_person_has_no_workspace_to_visit(admin: Caller, mia: Caller, ben: Caller) -> None:
    admin("DELETE", f"/people/{mia.id}")
    assert [item["name"] for item in ben("GET", "/workspaces").json()] == ["Ben", "Alex"]


def test_everyone_may_see_the_picture_of_a_bot_but_not_change_it(mia: Caller, ben: Caller) -> None:
    bot = mia.new_bot()
    picture = {"media_type": "image/png", "data": "iVBORw0KGgo="}
    assert mia("POST", f"/agents/{bot}/avatar", json=picture).status_code == 200
    assert ben("GET", f"/agents/{bot}/avatar").status_code == 200
    assert ben("POST", f"/agents/{bot}/avatar", json=picture).status_code == 404
    assert ben("GET", f"/agents/{bot}/chats").status_code == 404
