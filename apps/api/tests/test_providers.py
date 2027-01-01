"""OpenCode provider: public model list, API-key state, cache and stored model choices."""

import json
from collections.abc import Mapping
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.config import Settings
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from harness_api.providers import Providers, parse_models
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
            "capabilities": {
                "tools": {"supported": True},
                "reasoning": {
                    "supported": True,
                    "effort": ["low", "high", "max"],
                    "default": {"type": "effort", "value": "high"},
                },
            },
        },
        {
            "id": "mimo-v2",
            "name": "MiMo V2",
            "type": "chat",
            "capabilities": {
                "tools": {"supported": True},
                "reasoning": {"supported": True, "default": {"type": "budget", "value": 5}},
            },
        },
        {
            "id": "reasoning-off",
            "name": "Ohne Denken",
            "type": "chat",
            "capabilities": {
                "tools": {"supported": True},
                "reasoning": {"supported": False, "effort": ["low"]},
            },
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


def mock_transport(
    seen: list[httpx.Request], payload: Mapping[str, object] = MODELS
) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json=payload)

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

    assert [item["key"] for item in data] == [
        "opencode",
        "anthropic",
        "openai",
        "gemini",
        "chatgpt",
        "claude-code",
    ]
    provider = data[0]
    assert provider["key"] == "opencode"
    assert provider["label"] == "OpenCode"
    assert provider["status"] == "login"
    assert provider["models"] == [
        {
            "id": "deepseek-v4.1-flash",
            "label": "DeepSeek V4.1 Flash",
            "efforts": ["low", "high", "max"],
            "default_effort": "high",
        },
        {"id": "mimo-v2", "label": "MiMo V2", "efforts": [], "default_effort": None},
        {"id": "reasoning-off", "label": "Ohne Denken", "efforts": [], "default_effort": None},
        {"id": "plain-chat", "label": "plain-chat", "efforts": [], "default_effort": None},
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

    def factory(model_id: str, thread_id: str, effort: str | None) -> ScriptedModel:
        seen_models.append(model_id)
        return scripted("Antwort")

    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=factory)
    with TestClient(create_app(settings, engine)) as client:
        agents = client.get("/api/agents").json()
        kampagnen = next(agent for agent in agents if agent["id"] == "kampagnen")
        assert kampagnen["model"] == {"provider": "opencode", "model": "", "effort": None}
        chat = client.post("/api/agents/kampagnen/chats").json()
        response = client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Hallo"})
        assert "Antwort" in response.text
    assert seen_models == ["test-default-model"]


def test_per_agent_model_choice_overrides_default(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, agent_model="test-default-model")
    seen_models: list[str] = []

    def factory(model_id: str, thread_id: str, effort: str | None) -> ScriptedModel:
        seen_models.append(model_id)
        return scripted("Antwort")

    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=factory)
    with TestClient(create_app(settings, engine)) as client:
        chosen = client.put(
            "/api/agents/kampagnen/model", json={"provider": "opencode", "model": "kimi-k3"}
        )
        assert chosen.json() == {"provider": "opencode", "model": "kimi-k3", "effort": None}
        bad = client.put("/api/agents/kampagnen/model", json={"provider": "claude"})
        assert bad.status_code == 422
        chat = client.post("/api/agents/kampagnen/chats").json()
        client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Hallo"})
    assert seen_models == ["kimi-k3"]


def test_parse_models_reads_reasoning_efforts_default_and_unsupported() -> None:
    payload = {
        "data": [
            {
                "id": "effortful",
                "capabilities": {
                    "reasoning": {
                        "supported": True,
                        "effort": ["none", "high", "max"],
                        "default": {"type": "effort", "value": "max"},
                    }
                },
            },
            {
                "id": "no-effort-list",
                "capabilities": {"reasoning": {"supported": True}},
            },
            {
                "id": "unsupported",
                "capabilities": {"reasoning": {"supported": False, "effort": ["high"]}},
            },
        ]
    }
    models = parse_models(payload)
    assert [(m.id, m.efforts, m.default_effort) for m in models] == [
        ("effortful", ["none", "high", "max"], "max"),
        ("no-effort-list", [], None),
        ("unsupported", [], None),
    ]


def test_model_effort_valid_invalid_and_clear(tmp_path: Path, model: ScriptedModel) -> None:
    settings = make_settings(tmp_path)
    provider_source = Providers(settings, transport=mock_transport([]))
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    path = "/api/agents/kampagnen/model"
    with TestClient(create_app(settings, engine, providers=provider_source)) as client:
        body = {"provider": "opencode", "model": "deepseek-v4.1-flash"}
        ok = client.put(path, json={**body, "effort": "high"})
        assert ok.status_code == 200
        assert ok.json() == {**body, "effort": "high"}
        assert client.get("/api/agents").json()[0]["model"]["effort"] == "high"

        invalid = client.put(path, json={**body, "effort": "medium"})
        assert invalid.status_code == 422
        assert client.get("/api/agents").json()[0]["model"]["effort"] == "high"

        too_long = client.put(path, json={**body, "effort": "x" * 21})
        assert too_long.status_code == 422

        cleared = client.put(path, json={**body, "effort": None})
        assert cleared.status_code == 200
        assert cleared.json() == {**body, "effort": None}
        assert client.get("/api/agents").json()[0]["model"]["effort"] is None


def test_model_effort_falls_back_to_known_set_without_live_list(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, json={"error": "down"})

    provider_source = Providers(settings, transport=httpx.MockTransport(handler))
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: scripted())
    path = "/api/agents/kampagnen/model"
    with TestClient(create_app(settings, engine, providers=provider_source)) as client:
        ok = client.put(path, json={"provider": "opencode", "model": "kimi-k3", "effort": "max"})
        assert ok.status_code == 200
        assert ok.json()["effort"] == "max"
        bad = client.put(
            path, json={"provider": "opencode", "model": "kimi-k3", "effort": "extreme"}
        )
        assert bad.status_code == 422


def test_model_effort_resets_or_keeps_on_model_change(tmp_path: Path, model: ScriptedModel) -> None:
    payload = {
        "data": [
            {
                "id": "alpha",
                "capabilities": {
                    "tools": {"supported": True},
                    "reasoning": {"supported": True, "effort": ["low", "high"]},
                },
            },
            {
                "id": "beta",
                "capabilities": {
                    "tools": {"supported": True},
                    "reasoning": {"supported": True, "effort": ["low"]},
                },
            },
            {
                "id": "gamma",
                "capabilities": {
                    "tools": {"supported": True},
                    "reasoning": {"supported": True, "effort": ["low", "high"]},
                },
            },
        ]
    }
    settings = make_settings(tmp_path)
    provider_source = Providers(settings, transport=mock_transport([], payload))
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    path = "/api/agents/kampagnen/model"
    with TestClient(create_app(settings, engine, providers=provider_source)) as client:
        first = client.put(
            path, json={"provider": "opencode", "model": "alpha", "effort": "high"}
        )
        assert first.json()["effort"] == "high"

        reset = client.put(path, json={"provider": "opencode", "model": "beta"})
        assert reset.status_code == 200
        assert reset.json() == {"provider": "opencode", "model": "beta", "effort": None}
        assert client.get("/api/agents").json()[0]["model"]["effort"] is None

        client.put(path, json={"provider": "opencode", "model": "alpha", "effort": "high"})
        kept = client.put(path, json={"provider": "opencode", "model": "gamma"})
        assert kept.status_code == 200
        assert kept.json() == {"provider": "opencode", "model": "gamma", "effort": "high"}


def test_stored_effort_reaches_engine(tmp_path: Path, model: ScriptedModel) -> None:
    settings = make_settings(tmp_path)
    calls: list[tuple[str, str, str | None]] = []

    def factory(model_id: str, thread_id: str, effort: str | None) -> ScriptedModel:
        calls.append((model_id, thread_id, effort))
        return model

    provider_source = Providers(settings, transport=mock_transport([]))
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=factory)
    with TestClient(create_app(settings, engine, providers=provider_source)) as client:
        client.put(
            "/api/agents/kampagnen/model",
            json={"provider": "opencode", "model": "deepseek-v4.1-flash", "effort": "max"},
        )
        chat = client.post("/api/agents/kampagnen/chats").json()
        response = client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Hallo"})
        assert "Fertig." in response.text
    assert calls and calls[0][0] == "deepseek-v4.1-flash"
    assert calls[0][2] == "max"
