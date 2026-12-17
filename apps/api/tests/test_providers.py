"""OpenCode provider: public model list, API-key state, cache and stored model choices."""

import json
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.config import Settings
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from harness_api.providers import Providers
from harness_api.store import Store
from tests.conftest import ScriptedModel, make_settings, scripted

MODELS_URL = "https://opencode.ai/inference/go/openai/v1/models"
MODELS = {
    "object": "list",
    "data": [
        {
            "id": "deepseek-v4.1-flash",
            "name": "DeepSeek V4.1 Flash",
            "type": "chat",
            "capabilities": {"tools": {"supported": True}},
        },
        {
            "id": "no-tools",
            "name": "Ohne Tools",
            "type": "chat",
            "capabilities": {"tools": {"supported": False}},
        },
        {
            "id": "planner",
            "name": "Planner",
            "type": "decision",
            "capabilities": {"tools": {"supported": True}},
        },
        {"id": "embed", "name": "Embed", "type": "embedding"},
        {"id": "plain-chat", "type": "chat"},
    ],
}


def mock_transport(seen: list[httpx.Request]) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json=MODELS)

    return httpx.MockTransport(handler)


@pytest.fixture
def model() -> ScriptedModel:
    return scripted()


def test_providers_endpoint_lists_opencode_models_without_key(
    settings: Settings, model: ScriptedModel
) -> None:
    seen: list[httpx.Request] = []
    provider_source = Providers(settings, transport=mock_transport(seen))
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine, providers=provider_source)) as client:
        data = client.get("/api/providers").json()

    assert len(data) == 1
    provider = data[0]
    assert provider["key"] == "opencode"
    assert provider["label"] == "OpenCode"
    assert provider["status"] == "login"
    assert "OPENCODE_API_KEY" in provider["hint"]
    assert provider["models"] == [
        {"id": "deepseek-v4.1-flash", "label": "DeepSeek V4.1 Flash"},
        {"id": "plain-chat", "label": "plain-chat"},
    ]
    assert str(seen[0].url) == MODELS_URL
    assert seen[0].headers["user-agent"] == "marketing-harness/0.1"


def test_providers_endpoint_is_ready_with_key(tmp_path: Path, model: ScriptedModel) -> None:
    settings = make_settings(tmp_path, api_key="test-key")
    seen: list[httpx.Request] = []
    provider_source = Providers(settings, transport=mock_transport(seen))
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine, providers=provider_source)) as client:
        data = client.get("/api/providers").json()

    assert data[0]["status"] == "ready"
    assert data[0]["hint"] == ""
    assert data[0]["models"][0]["id"] == "deepseek-v4.1-flash"
    assert "test-key" not in json.dumps(data)


def test_provider_list_is_cached_until_refresh(settings: Settings, model: ScriptedModel) -> None:
    seen: list[httpx.Request] = []
    provider_source = Providers(settings, transport=mock_transport(seen))
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine, providers=provider_source)) as client:
        client.get("/api/providers")
        client.get("/api/providers")
        assert len(seen) == 1
        client.get("/api/providers", params={"refresh": "true"})
    assert len(seen) == 2


@pytest.mark.parametrize("failure", ["offline", "http-503"])
def test_provider_network_failure_returns_hint(
    tmp_path: Path, model: ScriptedModel, failure: str
) -> None:
    settings = make_settings(tmp_path, api_key="test-key")

    def handler(request: httpx.Request) -> httpx.Response:
        if failure == "offline":
            raise httpx.ConnectError("offline", request=request)
        return httpx.Response(503, json={"error": "down"})

    provider_source = Providers(settings, transport=httpx.MockTransport(handler))
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine, providers=provider_source)) as client:
        data = client.get("/api/providers").json()

    assert data[0]["key"] == "opencode"
    assert data[0]["status"] == "ready"
    assert data[0]["models"] == []
    assert "Modellliste" in data[0]["hint"]


def test_old_stored_provider_falls_back_to_opencode_and_default_model(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, agent_model="test-default-model", api_key="test-key")
    Store(settings.data_dir / "harness.sqlite").set_agent_model(
        "kampagnen", "claude", "claude-sonnet-5-5"
    )
    seen_models: list[str] = []

    def factory(model_id: str, session_id: str) -> ScriptedModel:
        seen_models.append(model_id)
        return scripted("Antwort")

    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=factory)
    with TestClient(create_app(settings, engine)) as client:
        agents = client.get("/api/agents").json()
        kampagnen = next(agent for agent in agents if agent["id"] == "kampagnen")
        assert kampagnen["model"] == {"provider": "opencode", "model": ""}
        chat = client.post("/api/agents/kampagnen/chats").json()
        response = client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Hallo"})
        assert "Antwort" in response.text
    assert seen_models == ["test-default-model"]


def test_per_agent_model_choice_overrides_default(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, agent_model="test-default-model")
    seen_models: list[str] = []

    def factory(model_id: str, session_id: str) -> ScriptedModel:
        seen_models.append(model_id)
        return scripted("Antwort")

    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=factory)
    with TestClient(create_app(settings, engine)) as client:
        chosen = client.put(
            "/api/agents/kampagnen/model", json={"provider": "opencode", "model": "kimi-k3"}
        )
        assert chosen.json() == {"provider": "opencode", "model": "kimi-k3"}
        bad = client.put("/api/agents/kampagnen/model", json={"provider": "claude"})
        assert bad.status_code == 422
        chat = client.post("/api/agents/kampagnen/chats").json()
        client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Hallo"})
    assert seen_models == ["kimi-k3"]
