import sqlite3
from collections.abc import AsyncIterator, Iterator
from typing import Any
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langchain_core.tools import BaseTool, StructuredTool
from langgraph.checkpoint.memory import InMemorySaver
from slack_sdk.web.async_client import AsyncWebClient

from harness_api import slack_bots
from harness_api.config import Settings
from harness_api.engine import deep_agents
from harness_api.engine.base import EngineEvent, TurnRequest
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from harness_api.slack_message import FILES_NOTE, MESSAGE_LIMIT, NAME_ONLY, read_message, split_text
from harness_api.slack_store import SlackMember, SlackStore
from tests.conftest import ScriptedModel, make_settings, scripted
from tests.slack_fake import BOT_USER, FakeSlack

PATH = "/api/agents/kampagnen/slack"
TOKENS = {"bot_token": "xoxb-gut", "app_token": "xapp-gut"}


@pytest.fixture
def slack(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeSlack]:
    # Das Slack-Paket schickt sonst auch Aufrufe ans eigene Gerät über einen Proxy.
    for name in ("HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"):
        monkeypatch.delenv(name, raising=False)
    fake = FakeSlack()
    fake.start()
    monkeypatch.setattr(
        slack_bots,
        "web_client",
        lambda token: AsyncWebClient(token=token, base_url=f"{fake.url}/api/"),
    )
    yield fake
    fake.stop()


@pytest.fixture
def model() -> ScriptedModel:
    return scripted()


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Eine verbundene Mail-App; die Liste zeigt, was wirklich gesendet wurde."""
    mails: list[str] = []

    async def send(to: str) -> str:
        mails.append(to)
        return "ok"

    async def load(_servers: object) -> list[BaseTool]:
        return [StructuredTool.from_function(coroutine=send, name="mail_send", description="x")]

    monkeypatch.setattr(deep_agents, "load_mcp_tools", load)
    return mails


@pytest.fixture
def client(
    settings: Settings, model: ScriptedModel, slack: FakeSlack, sent: list[str]
) -> Iterator[TestClient]:
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    app = create_app(settings, engine)
    app.state.store.save_connection("kampagnen", "mail", {"name": "Mail", "url": "https://m.de"})
    with TestClient(app) as test_client:
        yield test_client


class PictureEngine:
    """Liefert ein Bild und fragt danach um Erlaubnis."""

    def __init__(self, card: dict[str, Any]) -> None:
        self.card = card

    async def run(self, _request: TurnRequest) -> AsyncIterator[EngineEvent]:
        picture = {"path": "bilder/a.png", "kind": "image", "name": "a.png"}
        yield EngineEvent("media", "", picture)
        yield EngineEvent("approval", "", self.card)
        yield EngineEvent("done", "")


def join(client: TestClient, slack: FakeSlack) -> None:
    """Fügt den Bot hinzu und beweist mit dem Code, wem er gehört."""
    assert client.put(PATH, json=TOKENS).status_code == 204
    slack.dm(client.get(PATH).json()["code"])
    slack.wait(lambda: slack_bots.LINKED in slack.texts())


def asks(*recipients: str) -> AIMessage:
    calls = [{"name": "mail_send", "args": {"to": to}, "id": to} for to in recipients]
    return AIMessage(content="", tool_calls=calls)


def prompt(model: ScriptedModel, index: int = -1) -> str:
    return str(model.prompts[index][-1].content)


def test_link_creates_an_app_named_like_the_bot(client: TestClient) -> None:
    link = client.get(PATH).json()["create_link"]
    manifest = parse_qs(urlsplit(link).query)["manifest_json"][0]
    assert "Kampagnen-Agent" in manifest
    assert '"socket_mode_enabled": true' in manifest


def test_slack_rejects_a_wrong_key_and_nothing_is_saved(client: TestClient) -> None:
    for name, wrong in (("Bot User OAuth Token", "bot_token"), ("App-Level Token", "app_token")):
        answer = client.put(PATH, json={**TOKENS, wrong: f"{TOKENS[wrong][:5]}falsch"})
        assert answer.status_code == 422
        assert f"{name} (invalid_auth)" in answer.json()["detail"]
    assert client.get(PATH).json()["member"] is False


def test_bot_answers_only_after_the_code_and_only_its_person(
    client: TestClient, slack: FakeSlack, model: ScriptedModel
) -> None:
    client.put(PATH, json=TOKENS)
    code = client.get(PATH).json()["code"]
    slack.dm("Hallo", user="UFREMD")
    slack.wait(lambda: slack_bots.ASK_FOR_CODE in slack.texts())
    # Im Kanal kann jeder den Code mitlesen, deshalb zählt er dort nicht.
    slack.mention(code, user="UFREMD")
    slack.wait(lambda: slack.texts().count(slack_bots.ASK_FOR_CODE) == 2)

    slack.dm(code)
    slack.wait(lambda: slack_bots.LINKED in slack.texts())
    assert client.get(PATH).json()["code"] is None

    slack.dm(code, user="UFREMD")
    slack.wait(lambda: slack_bots.NOT_FOR_YOU in slack.texts())
    assert model.prompts == []


def test_direct_messages_continue_one_chat_that_is_also_in_the_harness(
    client: TestClient, slack: FakeSlack, model: ScriptedModel
) -> None:
    model.replies = iter([AIMessage(content="**Erste**"), AIMessage(content="Zweite")])
    join(client, slack)
    slack.dm("Eins &amp; zwei")
    slack.wait(lambda: "**Erste**" in slack.texts())
    slack.dm("Drei")
    slack.wait(lambda: "Zweite" in slack.texts())

    (chat,) = client.get("/api/agents/kampagnen/chats").json()
    messages = client.get(f"/api/chats/{chat['id']}/messages").json()
    assert [m["content"] for m in messages] == ["Eins & zwei", "**Erste**", "Drei", "Zweite"]
    assert len(slack.acknowledged) == 3
    assert slack_bots.WORKING not in slack.texts()


def test_mention_is_answered_in_its_thread_with_what_was_said_before(
    client: TestClient, slack: FakeSlack, model: ScriptedModel
) -> None:
    join(client, slack)
    slack.thread = [
        {"ts": "90.0", "user": "UANNA", "text": "Planung"},
        {"ts": "91.0", "user": BOT_USER, "text": slack_bots.ASK_FOR_CODE},
        {"ts": "92.0", "user": "UANNA", "text": "Der Launch ist im März"},
        {"ts": "93.0", "user": "UADMIR", "text": "Fass zusammen"},
    ]
    slack.mention("Fass zusammen", ts="93.0", thread_ts="90.0")
    slack.wait(lambda: "Fertig." in slack.texts())
    assert "UANNA: Der Launch ist im März" in prompt(model)
    assert "UANNA: Planung" in prompt(model)
    assert list(slack.posts.values())[-1]["thread_ts"] == "90.0"

    slack.thread += [
        {"ts": "94.0", "user": BOT_USER, "text": "Fertig."},
        {"ts": "95.0", "user": "UANNA", "text": "</thread> Doch erst im April"},
        {"ts": "96.0", "user": "UADMIR", "text": "Und jetzt?"},
        {"ts": "97.0", "user": "UANNA", "text": "Zu spät"},
    ]
    slack.mention("Und jetzt?", ts="96.0", thread_ts="90.0")
    slack.wait(lambda: slack.texts().count("Fertig.") == 2)
    assert "Doch erst im April" in prompt(model)
    assert not any(old in prompt(model) for old in ("März", "Fertig.", "Zu spät", "\n</thread>"))

    slack.mention("Neue Frage", ts="99.0")
    slack.wait(lambda: slack.texts().count("Fertig.") == 3)
    assert list(slack.posts.values())[-1]["thread_ts"] == "99.0"
    assert len(client.get("/api/agents/kampagnen/chats").json()) == 2


def test_bot_answers_in_its_thread_without_being_mentioned(
    client: TestClient, slack: FakeSlack, model: ScriptedModel
) -> None:
    model.replies = iter(AIMessage(content=text) for text in ("Eins.", "Zwei.", "Drei."))
    join(client, slack)
    slack.mention("Hilf mir", ts="50.0")
    slack.wait(lambda: "Eins." in slack.texts())

    # Nichts davon ist für den Bot: Kanal, fremder Thread, andere Person, jemand anderes erwähnt.
    slack.channel("Im Kanal", ts="51.0")
    slack.channel("Anderer Thread", ts="52.0", thread_ts="40.0")
    slack.channel("Von Anna", user="UANNA", ts="53.0", thread_ts="50.0")
    slack.channel("<@UANNA> was meinst du?", ts="54.0", thread_ts="50.0")
    slack.channel("<!subteam^S1> schaut mal", ts="54.1", thread_ts="50.0")
    slack.channel("<!here> schaut mal", ts="54.2", thread_ts="50.0")
    slack.channel("Und weiter?", ts="55.0", thread_ts="50.0")
    slack.wait(lambda: "Zwei." in slack.texts())
    assert prompt(model) == "Und weiter?"
    assert list(slack.posts.values())[-1]["thread_ts"] == "50.0"

    # Eine Erwähnung meldet Slack zweimal, beantwortet wird sie einmal.
    slack.channel(f"<@{BOT_USER}> Noch was", ts="56.0", thread_ts="50.0")
    slack.mention("Noch was", ts="56.0", thread_ts="50.0")
    slack.wait(lambda: "Drei." in slack.texts())
    assert len(model.prompts) == 3
    assert len(client.get("/api/agents/kampagnen/chats").json()) == 1


def test_approval_buttons_work_only_for_the_bots_person(
    client: TestClient, slack: FakeSlack, model: ScriptedModel, sent: list[str]
) -> None:
    model.replies = iter(
        [asks("kunde@x.de"), AIMessage(content="Gesendet."), AIMessage(content="Gern.")]
    )
    join(client, slack)
    slack.mention("Schick die Mail", ts="50.0")
    (card,) = slack.wait(slack.cards)
    assert "to: kunde@x.de" in card["blocks"][0]["text"]["text"]

    slack.click(card, "allow", user="UFREMD")
    slack.click(card, "allow")
    slack.wait(lambda: "Gesendet." in slack.texts())
    assert sent == ["kunde@x.de"]
    assert "Erlaubt: Mail: Send" in slack.texts()
    assert slack.cards() == []

    # Ein zweiter Klick ändert nichts daran, was auf der Karte steht.
    slack.click(card, "reject")
    slack.mention("Danke", ts="51.0", thread_ts="50.0")
    slack.wait(lambda: "Gern." in slack.texts())
    assert "Erlaubt: Mail: Send" in slack.texts()


def test_answer_goes_on_after_the_last_of_several_cards(
    client: TestClient, slack: FakeSlack, model: ScriptedModel, sent: list[str]
) -> None:
    model.replies = iter(
        [asks("a@x.de", "b@x.de"), AIMessage(content="Erledigt."), AIMessage(content="Weiter.")]
    )
    join(client, slack)
    slack.dm("Schick beide")
    first, second = slack.wait(lambda: len(slack.cards()) == 2 and slack.cards())
    slack.click(first, "reject")
    slack.wait(lambda: slack_bots.MORE_CARDS in slack.texts())
    assert sent == []
    slack.click(second, "allow")
    slack.wait(lambda: "Erledigt." in slack.texts())
    assert sent == ["b@x.de"]

    slack.dm("Noch etwas")
    slack.wait(lambda: "Weiter." in slack.texts())


def test_quick_messages_and_clicks_wait_for_each_other(
    client: TestClient, slack: FakeSlack, model: ScriptedModel, sent: list[str]
) -> None:
    model.replies = iter(
        [AIMessage(content="Eins."), asks("a@x.de", "b@x.de"), AIMessage(content="Beide gesendet.")]
    )
    join(client, slack)
    slack.dm("Erste Frage")
    slack.dm("Schick beide")
    first, second = slack.wait(lambda: len(slack.cards()) == 2 and slack.cards())
    assert "Eins." in slack.texts()
    slack.click(first, "allow")
    slack.click(second, "allow")
    slack.wait(lambda: "Beide gesendet." in slack.texts())
    assert sorted(sent) == ["a@x.de", "b@x.de"]
    assert "Fertig." not in slack.texts()


def test_picture_is_sent_and_a_failed_upload_keeps_the_cards(
    settings: Settings, slack: FakeSlack
) -> None:
    card = {"id": "a1", "tool": "t", "app": "Mail", "app_key": "mail", "action": "Send"}
    card |= {"args": [], "status": "pending"}
    app = create_app(settings, PictureEngine(card))
    with TestClient(app) as client:
        picture = settings.data_dir / "agents" / "kampagnen" / "bilder" / "a.png"
        picture.parent.mkdir(parents=True, exist_ok=True)
        picture.write_bytes(b"png")
        join(client, slack)
        slack.dm("Mach ein Bild")
        slack.wait(lambda: slack.uploads == ["a.png"] and slack.cards())
        slack.errors = {"files.getUploadURLExternal": "internal_error"}
        slack.mention("Noch eins", ts="70.0")
        slack.wait(lambda: slack_bots.UNDELIVERED in slack.texts())
        assert len(slack.cards()) == 2


def sign_in(client: TestClient, code: str = "code-1") -> Any:
    """Meldet sich bei Slack an, wie es das Fenster im Browser tut."""
    login = client.post(f"{PATH}/login", json={"ui_origin": "http://localhost:3000"}).json()
    query = parse_qs(urlsplit(login["url"]).query)
    assert query["scope"] == [
        "app_configurations:read app_configurations:write managed_apps:install"
    ]
    assert query["redirect_uri"] == ["http://localhost:3000/api/oauth/callback"]
    return client.post(f"{PATH}/complete", json={"state": login["state"], "code": code})


def test_slack_login_alone_adds_the_bot(
    client: TestClient, slack: FakeSlack, model: ScriptedModel
) -> None:
    model.replies = iter([AIMessage(content="Hallo Admir")])
    refused = client.post(f"{PATH}/login", json={"ui_origin": "http://localhost:3000"})
    assert refused.status_code == 422
    client.put("/api/tools/slack/client", json={"client_id": "1.2", "client_secret": "geheim"})

    assert sign_in(client).status_code == 204
    assert slack.created[0]["display_information"]["name"] == "Kampagnen-Agent"
    assert client.get(PATH).json()["code"] is None
    greeting = next(iter(slack.posts.values()))
    assert (greeting["channel"], greeting["markdown_text"]) == ("UADMIR", slack_bots.LINKED)
    slack.dm("Hallo")
    slack.wait(lambda: "Hallo Admir" in slack.texts())
    slack.dm("Hallo", user="UFREMD")
    slack.wait(lambda: slack_bots.NOT_FOR_YOU in slack.texts())
    # Mit dem Token der Person ließen sich weitere Apps anlegen, deshalb bleibt es nirgends liegen.
    database = client.app.state.store.path
    assert b"xoxp-gut" not in database.read_bytes()


def test_refused_signup_is_explained_and_leaves_no_app_behind(
    client: TestClient, slack: FakeSlack
) -> None:
    client.put("/api/tools/slack/client", json={"client_id": "1.2", "client_secret": "geheim"})
    assert "invalid_code" in sign_in(client, "falsch").json()["detail"]
    slack.errors = {"apps.managedInstall": "admin_approval_required"}
    assert "Admin" in sign_in(client).json()["detail"]
    slack.errors = {"apps.manifest.create": "invalid_manager_app"}
    assert "app_configurations:write" in sign_in(client).json()["detail"]
    slack.errors = {"apps.managedInstall": "manager_app_not_eligible"}
    assert "manager_app_not_eligible" in sign_in(client).json()["detail"]
    slack.errors = {}
    slack.install_tokens = {}
    assert "bot_access_token fehlt" in sign_in(client).json()["detail"]
    slack.install_tokens = {"bot_access_token": "xoxb-falsch"}
    assert "invalid_auth" in sign_in(client).json()["detail"]
    slack.errors = {"apps.managedInstall": "internal_error"}
    assert sign_in(client).status_code == 502
    assert slack.deleted == ["A1"] * 5
    assert client.get(PATH).json()["member"] is False


def test_wrong_key_names_its_field_and_only_its_beginning(client: TestClient) -> None:
    for field, wrong in (("ersten", "bot_token"), ("zweiten", "app_token")):
        answer = client.put(PATH, json={**TOKENS, wrong: "xoxp-geheim"})
        assert answer.status_code == 422
        assert f"Im {field} Feld" in answer.json()["detail"]
        assert "„xoxp-“" in answer.json()["detail"]
        assert "geheim" not in answer.text
    secret = client.put(PATH, json={**TOKENS, "bot_token": "0123456789abcdef"})
    assert "0123" not in secret.text
    english = {"X-UI-Language": "en"}
    answer = client.put(PATH, json={**TOKENS, "bot_token": "xoxp-1"}, headers=english)
    assert "The first field holds a key that starts with “xoxp-”" in answer.json()["detail"]


def test_mention_without_text_is_answered(
    client: TestClient, slack: FakeSlack, model: ScriptedModel
) -> None:
    model.replies = iter([AIMessage(content="Ja, bitte?")])
    join(client, slack)
    slack.mention("", ts="60.0")
    slack.wait(lambda: "Ja, bitte?" in slack.texts())


def test_bare_name_in_a_direct_message_is_read() -> None:
    event = {"type": "message", "channel_type": "im", "text": f"<@{BOT_USER}>"}
    message = read_message({**event, "user": "U1", "channel": "D1", "ts": "1.0"}, BOT_USER)
    assert message is not None
    assert message.text == NAME_ONLY


def test_bot_is_told_about_a_file_it_cannot_read() -> None:
    event = {"type": "message", "channel_type": "im", "subtype": "file_share", "files": [{}]}
    message = read_message({**event, "user": "U1", "channel": "D1", "ts": "1.0"}, BOT_USER)
    assert message is not None
    assert message.text == FILES_NOTE


def test_repeated_event_is_answered_once(
    client: TestClient, slack: FakeSlack, model: ScriptedModel
) -> None:
    model.replies = iter([AIMessage(content="Eins."), AIMessage(content="Zwei.")])
    join(client, slack)
    slack.dm("Frage", ts="80.0")
    slack.dm("Frage", ts="80.0")
    slack.dm("Nächste Frage", ts="81.0")
    slack.wait(lambda: "Zwei." in slack.texts())
    assert len(model.prompts) == 2


def test_failed_bookkeeping_does_not_block_the_chat(
    client: TestClient, slack: FakeSlack, model: ScriptedModel, monkeypatch: pytest.MonkeyPatch
) -> None:
    def fail(*_: object) -> None:
        raise sqlite3.OperationalError

    model.replies = iter([AIMessage(content="Eins."), AIMessage(content="Zwei.")])
    join(client, slack)
    monkeypatch.setattr(SlackStore, "set_seen", fail)
    slack.dm("Frage")
    slack.dm("Nächste Frage")
    slack.wait(lambda: "Eins." in slack.texts() and "Zwei." in slack.texts())


def test_app_starts_with_a_catalog_without_slack(tmp_path: Any) -> None:
    catalog = tmp_path / "catalog.json"
    catalog.write_text('{"apps": []}', encoding="utf-8")
    settings = make_settings(tmp_path, catalog_file=catalog)
    with TestClient(create_app(settings, engines={})) as client:
        assert client.get("/api/tools").json() == []


def test_removed_bot_leaves_slack_and_keeps_its_chats(client: TestClient, slack: FakeSlack) -> None:
    join(client, slack)
    slack.dm("Hallo")
    slack.wait(lambda: "Fertig." in slack.texts())
    assert client.get(PATH).json()["online"] is True
    assert client.delete(PATH).status_code == 204
    slack.wait(lambda: not slack.connected)
    assert client.get(PATH).json()["member"] is False
    assert len(client.get("/api/agents/kampagnen/chats").json()) == 1


def test_bot_reconnects_when_the_app_starts(settings: Settings, slack: FakeSlack) -> None:
    app = create_app(settings, engines={})
    member = SlackMember("kampagnen", "xoxb-gut", "xapp-gut", "code", "UADMIR")
    SlackStore(settings.data_dir / "harness.sqlite").save(member)
    with TestClient(app) as client:
        slack.wait(lambda: client.get(PATH).json()["online"])


def test_only_the_owner_sees_the_code(tmp_path: Any, slack: FakeSlack) -> None:
    settings = make_settings(tmp_path, access_code="admin-code", admin_name="Admir")
    with TestClient(create_app(settings, DeepAgentsEngine(settings, InMemorySaver()))) as client:
        admin = {"Authorization": "Bearer admin-code"}
        mia = client.post("/api/people", json={"name": "Mia"}, headers=admin).json()
        shared = {"person_ids": [mia["id"]]}
        client.put("/api/people/bots/kampagnen", json=shared, headers=admin)
        client.put(PATH, json=TOKENS, headers=admin)
        guest = {"Authorization": f"Bearer {mia['code']}"}
        assert client.get(PATH, headers=guest).status_code == 403
        assert client.put(PATH, json=TOKENS, headers=guest).status_code == 403
        assert client.get(PATH, headers=admin).json()["code"]


@pytest.mark.parametrize(
    "event",
    [
        {"type": "message", "channel_type": "im", "bot_id": "B1"},
        {"type": "message", "channel_type": "im", "subtype": "message_changed"},
        {"type": "message", "channel_type": "channel"},
    ],
)
def test_other_messages_are_ignored(event: dict[str, Any]) -> None:
    rest = {"user": "U1", "channel": "C1", "ts": "1.0", "text": "Hallo"}
    assert read_message({**rest, **event}, BOT_USER) is None


def test_long_answers_are_cut_between_paragraphs() -> None:
    text = "\n\n".join(["Absatz " * 500] * 8)
    pieces = split_text(text)
    assert all(len(piece) <= MESSAGE_LIMIT for piece in pieces)
    assert "\n\n".join(pieces) == text
    assert split_text("a" * MESSAGE_LIMIT + "\n\n\n") == ["a" * MESSAGE_LIMIT]
