import json
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langchain_core.tools import StructuredTool
from langgraph.checkpoint.memory import InMemorySaver

from harness_api import app_routes, media
from harness_api.engine import deep_agents
from harness_api.engine.base import McpServer
from harness_api.main import create_app
from harness_api.tools import CatalogApp
from tests.conftest import ScriptedModel, make_settings, scripted

KEY = "id-1:geheim"
PICTURE = "https://v3.fal.media/files/neu.png"
EXAMPLE = "https://v3.fal.media/files/beispiel.png"
# So antwortet fal.ai: Beispielbilder beim Modell, das Ergebnis erst beim Erstellen.
RESULTS = {
    "fal_get_model_schema": {"examples": [{"image": {"url": EXAMPLE}}]},
    "fal_submit_jobs": {
        "status": "submitted",
        "jobs": [{"index": 0, "status": "submitted", "request_id": "auftrag-1"}],
    },
    "fal_wait_for_jobs": {
        "jobs": [
            {
                "index": 0,
                "recipe": {"input": {"image_url": EXAMPLE}},
                "result": {"images": [{"url": PICTURE, "content_type": "image/png"}]},
            }
        ],
    },
}
ORDER = {"requests": [{"index": 0, "endpoint_id": "bild", "input": {"image_url": EXAMPLE}}]}


@pytest.fixture
def calls() -> list[str]:
    return []


@pytest.fixture
def model() -> ScriptedModel:
    return scripted(*(call(name) for name in RESULTS))


@pytest.fixture
def client(
    tmp_path: Path, model: ScriptedModel, calls: list[str], monkeypatch: pytest.MonkeyPatch
) -> Iterator[TestClient]:
    async def accepts_key(app: CatalogApp, key: str) -> bool:
        assert app.url == "https://mcp.fal.ai/mcp"
        if key == "offline":
            raise httpx.ConnectError("offline")
        return key == KEY

    async def load(servers: dict[str, McpServer]) -> list[StructuredTool]:
        if "fal" not in servers:
            return []
        assert servers["fal"].config["headers"] == {"Authorization": f"Bearer {KEY}"}
        return [app_tool(name, calls) for name in RESULTS]

    def download(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        return httpx.Response(200, headers={"content-type": "image/png"}, content=b"\x89PNG")

    monkeypatch.setattr(app_routes, "accepts_key", accepts_key)
    monkeypatch.setattr(deep_agents, "load_mcp_tools", load)
    monkeypatch.setattr(
        media,
        "_make_client",
        lambda transport=None: httpx.AsyncClient(transport=httpx.MockTransport(download)),
    )
    settings = make_settings(tmp_path)
    engine = deep_agents.DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine)) as test_client:
        yield test_client


def call(name: str) -> AIMessage:
    args = ORDER if name == "fal_submit_jobs" else {}
    return AIMessage(content="", tool_calls=[{"name": name, "args": args, "id": f"id-{name}"}])


def app_tool(name: str, calls: list[str]) -> StructuredTool:
    async def run(requests: list[dict] | None = None) -> tuple[str, None]:
        assert (requests is not None) == (name == "fal_submit_jobs")
        calls.append(name)
        return json.dumps(RESULTS[name]), None

    return StructuredTool.from_function(
        coroutine=run,
        name=name,
        description=name,
        response_format="content_and_artifact",
        metadata={"readOnlyHint": name != "fal_submit_jobs"},
    )


def save_key(client: TestClient, key: str) -> int:
    return client.put("/api/agents/visuals/tools/fal/key", json={"key": key}).status_code


def test_only_an_accepted_key_is_saved(client: TestClient) -> None:
    assert save_key(client, "falsch") == 422
    assert save_key(client, "offline") == 502
    assert save_key(client, "mit leerzeichen") == 422
    assert client.get("/api/agents/visuals/tools").json() == []

    assert save_key(client, KEY) == 204
    (connection,) = client.get("/api/agents/visuals/tools").json()
    assert (connection["key"], connection["name"]) == ("fal", "fal.ai")
    assert KEY not in client.get("/api/agents/visuals/tools").text
    assert client.get("/api/agents/kampagnen/tools").json() == []


def test_key_is_only_for_apps_without_login(client: TestClient) -> None:
    response = client.put("/api/agents/visuals/tools/notion/key", json={"key": KEY})
    assert response.status_code == 404
    login = client.post(
        "/api/agents/visuals/tools/fal/connect", json={"ui_origin": "http://localhost:3000"}
    )
    assert login.status_code == 422
    assert "mit einem Schlüssel" in login.json()["detail"]


def test_creation_asks_first_and_only_the_result_reaches_the_library(
    client: TestClient, model: ScriptedModel, calls: list[str]
) -> None:
    save_key(client, KEY)
    chat = client.post("/api/agents/visuals/chats").json()
    paused = client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Los"})
    # Das Modell nachsehen läuft ohne Karte, die Erstellung wartet.
    assert calls == ["fal_get_model_schema"]
    assert "event: approval" in paused.text
    assert "kostet Geld" in str(model.prompts[0][0].content)

    data = paused.text.split("event: approval\n")[1].splitlines()[0]
    card = json.loads(data.removeprefix("data: "))
    assert (card["app"], card["action"]) == ("fal.ai", "Submit jobs")
    client.post(f"/api/chats/{chat['id']}/approvals/{card['id']}", json={"decision": "approved"})
    assert calls == [*RESULTS, PICTURE]
    library = client.get("/api/agents/visuals/library").json()
    assert [item["kind"] for item in library if item["path"].startswith("generated/")] == ["image"]


def test_only_the_listed_tools_are_offered() -> None:
    servers = {
        "fal": McpServer("fal.ai", {}, tools=("submit_jobs",)),
        "mail": McpServer("Mail", {}),
    }
    names = ("fal_submit_jobs", "fal_send_feedback", "mail_send", "ls")
    offered = [name for name in names if deep_agents.is_offered(name, servers)]
    assert offered == ["fal_submit_jobs", "mail_send", "ls"]
