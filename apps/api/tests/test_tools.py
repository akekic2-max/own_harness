import asyncio
import json
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fastapi.testclient import TestClient
from langchain_core.tools import BaseTool
from langgraph.checkpoint.memory import InMemorySaver

from harness_api import oauth, tools
from harness_api.config import Settings
from harness_api.engine import deep_agents as deep_agents_module
from harness_api.engine.base import EngineEvent, McpServer, TurnRequest
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from tests.conftest import ScriptedModel, scripted

UI = {"ui_origin": "http://localhost:3000"}
METADATA = {
    "issuer": "https://auth.example.com",
    "authorization_endpoint": "https://auth.example.com/authorize",
    "token_endpoint": "https://auth.example.com/token",
    "registration_endpoint": "https://auth.example.com/register",
}


class RecordingEngine(DeepAgentsEngine):
    """Deep Agents engine that records every TurnRequest it is asked to run."""

    def __init__(self, settings: Settings, model: ScriptedModel) -> None:
        super().__init__(settings, InMemorySaver(), model_factory=lambda *_: model)
        self.requests: list[TurnRequest] = []

    async def run(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        self.requests.append(request)
        async for event in super().run(request):
            yield event


@pytest.fixture
def fake_oauth(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    registrations: list[str] = []

    async def discover(url: str) -> dict:
        return METADATA

    async def register_client(metadata: dict, redirect_uri: str) -> dict:
        registrations.append(redirect_uri)
        return {"client_id": "client-1"}

    async def exchange_code(login: oauth.PendingLogin, code: str, redirect_uri: str) -> dict:
        assert code == "the-code"
        return {"access_token": "access-1", "refresh_token": "refresh-1", "expires_in": 3600}

    monkeypatch.setattr(oauth, "discover", discover)
    monkeypatch.setattr(oauth, "register_client", register_client)
    monkeypatch.setattr(oauth, "exchange_code", exchange_code)
    return registrations


@pytest.fixture
def engine(settings: Settings) -> RecordingEngine:
    return RecordingEngine(settings, scripted())


@pytest.fixture
def client(settings: Settings, engine: RecordingEngine) -> Iterator[TestClient]:
    with TestClient(create_app(settings, engine)) as test_client:
        yield test_client


def login(client: TestClient, agent: str, key: str) -> None:
    started = client.post(f"/api/agents/{agent}/tools/{key}/connect", json=UI).json()
    assert started["status"] == "login"
    query = parse_qs(urlsplit(started["url"]).query)
    assert query["code_challenge_method"] == ["S256"]
    assert query["client_id"] == ["client-1"]
    assert query["redirect_uri"] == ["http://localhost:3000/api/oauth/callback"]
    finish(client, started["state"])


def finish(client: TestClient, state: str) -> None:
    done = client.post("/api/oauth/complete", json={"state": state, "code": "the-code"})
    assert done.status_code == 204


def test_catalog_lists_remote_apps(client: TestClient) -> None:
    apps = client.get("/api/tools").json()
    notion = next(a for a in apps if a["key"] == "notion")
    assert notion["domain"] == "notion.so"


def test_login_connects_app_per_agent_and_reaches_deep_agent(
    client: TestClient,
    engine: RecordingEngine,
    fake_oauth: list[str],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def no_mcp_tools(servers: dict[str, McpServer]) -> list[BaseTool]:
        return []

    monkeypatch.setattr(deep_agents_module, "load_mcp_tools", no_mcp_tools)
    login(client, "kampagnen", "notion")
    login(client, "kampagnen", "canva")
    assert len(fake_oauth) == 1  # client registered once per authorization server
    assert [t["name"] for t in client.get("/api/agents/kampagnen/tools").json()] == [
        "Notion",
        "Canva",
    ]
    assert client.get("/api/agents/visuals/tools").json() == []

    chat = client.post("/api/agents/kampagnen/chats").json()
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "hi"})
    request = engine.requests[-1]
    assert {key: server.name for key, server in request.mcp_servers.items()} == {
        "notion": "Notion",
        "canva": "Canva",
    }
    assert request.mcp_servers["notion"].config == {
        "url": "https://mcp.notion.com/mcp",
        "headers": {"Authorization": "Bearer access-1"},
    }
    workspace = tmp_path / "agents" / "kampagnen"
    assert not list(workspace.rglob("*mcp*.json"))
    assert all(
        "access-1" not in path.read_text(encoding="utf-8", errors="ignore")
        for path in workspace.rglob("*")
        if path.is_file()
    )
    assert not (tmp_path / "private").exists()

    client.delete("/api/agents/kampagnen/tools/notion")
    assert [t["key"] for t in client.get("/api/agents/kampagnen/tools").json()] == ["canva"]


def test_callback_with_unknown_state_fails(client: TestClient) -> None:
    failed = client.post("/api/oauth/complete", json={"state": "nope", "code": "x"})
    assert failed.status_code == 422


def test_app_login_only_returns_to_the_own_device(client: TestClient) -> None:
    response = client.post(
        "/api/agents/kampagnen/tools/notion/connect",
        json={"ui_origin": "https://fremde-seite.example"},
    )
    assert response.status_code == 422


def test_connect_by_url_redirects_to_login(
    client: TestClient, fake_oauth: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    async def needs_login(url: str) -> bool:
        return True

    monkeypatch.setattr(oauth, "needs_login", needs_login)
    started = client.post(
        "/api/agents/visuals/tools/url", json={**UI, "url": "https://mcp.example.com/mcp"}
    ).json()
    assert started["status"] == "login"
    assert started["url"].startswith("https://auth.example.com/authorize?")
    query = parse_qs(urlsplit(started["url"]).query)
    finish(client, query["state"][0])
    assert client.get("/api/agents/visuals/tools").json() == [
        {"key": "custom_mcp_example_com", "name": "Example", "allowed": []}
    ]


def test_url_of_catalog_app_uses_catalog_entry(
    client: TestClient, fake_oauth: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    async def needs_login(url: str) -> bool:
        return False

    monkeypatch.setattr(oauth, "needs_login", needs_login)
    response = client.post(
        "/api/agents/visuals/tools/url", json={**UI, "url": "https://mcp.notion.com/mcp/"}
    )
    assert response.json() == {"status": "connected", "key": "notion"}


def test_well_known_inserts_path() -> None:
    assert oauth._well_known("https://airtable.com/oauth2/v1", "oauth-authorization-server") == [
        "https://airtable.com/.well-known/oauth-authorization-server/oauth2/v1",
        "https://airtable.com/.well-known/oauth-authorization-server",
    ]


def test_deep_agents_labels_mcp_tools() -> None:
    from langchain_core.messages import AIMessage

    from harness_api.engine.deep_agents import ACTIVITY_LABELS, events_from_chunk, mcp_labels

    labels = {**ACTIVITY_LABELS, **mcp_labels({"notion": McpServer("Notion", {})})}
    chunk = AIMessage(content="", tool_calls=[{"name": "notion_search", "args": {}, "id": "1"}])
    assert events_from_chunk(chunk, {}, labels)[0].text == "Nutzt Notion"


def test_declared_icons_prefers_largest_and_resolves_urls() -> None:
    html = """<head>
      <link rel="stylesheet" href="/a.css">
      <link rel="icon" href="/favicon-16.png" sizes="16x16">
      <link href='https://cdn.example.com/touch.png' rel='apple-touch-icon' sizes='180x180'>
      <link rel="shortcut icon" href="img/fav.svg">
    </head>"""
    assert tools.declared_icons(html, "https://www.example.com/") == [
        "https://cdn.example.com/touch.png",
        "https://www.example.com/favicon-16.png",
        "https://www.example.com/img/fav.svg",
    ]


MEMBER_SCOPES = ["app_configurations:read", "app_configurations:write", "managed_apps:install"]
SLACK_CLIENT = {"client_id": "111.222", "client_secret": "geheim"}


def slack(client: TestClient) -> dict:
    return next(app for app in client.get("/api/tools").json() if app["key"] == "slack")


def test_slack_link_creates_an_app_with_the_scopes_the_login_asks_for(
    client: TestClient, fake_oauth: list[str]
) -> None:
    page = parse_qs(urlsplit(slack(client)["app_page"]).query)
    manifest = json.loads(page["manifest_json"][0])
    assert manifest["settings"]["is_mcp_enabled"] is True
    client.put("/api/tools/slack/client", json=SLACK_CLIENT)

    started = client.post("/api/agents/kampagnen/tools/slack/connect", json=UI).json()

    query = parse_qs(urlsplit(started["url"]).query)
    allowed = manifest["oauth_config"]["scopes"]["user"]
    # Apps anlegen darf die App nur, wenn ein Bot als Mitglied dazukommt, nicht beim Verbinden.
    assert allowed == [*query["scope"][0].split(), *MEMBER_SCOPES]


def test_slack_logs_in_with_the_teams_own_app(client: TestClient, fake_oauth: list[str]) -> None:
    connect = "/api/agents/kampagnen/tools/slack/connect"
    assert slack(client)["app_saved"] is False
    missing = client.post(connect, json=UI)
    assert missing.status_code == 422
    assert missing.json()["detail"] == "Der Admin muss Slack zuerst einrichten."

    assert client.put("/api/tools/slack/client", json=SLACK_CLIENT).status_code == 204
    assert slack(client)["app_saved"] is True
    assert "geheim" not in client.get("/api/tools").text

    # Die eigene App gilt für jede Rückadresse auf dem Gerät.
    for origin in ("http://localhost:3000", "http://127.0.0.1:3001"):
        started = client.post(connect, json={"ui_origin": origin}).json()
        query = parse_qs(urlsplit(started["url"]).query)
        assert query["client_id"] == ["111.222"]
        assert "geheim" not in started["url"]
        finish(client, started["state"])
    assert fake_oauth == []  # nothing was registered automatically
    assert [app["key"] for app in client.get("/api/agents/kampagnen/tools").json()] == ["slack"]


def test_slack_address_always_starts_the_login(client: TestClient, fake_oauth: list[str]) -> None:
    client.put("/api/tools/slack/client", json=SLACK_CLIENT)
    body = {**UI, "url": "https://mcp.slack.com/mcp/"}
    started = client.post("/api/agents/kampagnen/tools/url", json=body).json()
    assert started["status"] == "login"
    query = parse_qs(urlsplit(started["url"]).query)
    assert query["resource"] == ["https://mcp.slack.com/mcp"]


def test_only_apps_without_registration_take_an_own_client(client: TestClient) -> None:
    assert client.put("/api/tools/notion/client", json=SLACK_CLIENT).status_code == 404


def test_login_error_with_status_200_is_reported(monkeypatch: pytest.MonkeyPatch) -> None:
    async def post(*_: object, **__: object) -> httpx.Response:
        return httpx.Response(200, json={"ok": False, "error": "bad_client_secret"})

    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    with pytest.raises(oauth.OAuthError, match="bad_client_secret"):
        asyncio.run(oauth._token_request("https://slack.com/token", SLACK_CLIENT, {}))
