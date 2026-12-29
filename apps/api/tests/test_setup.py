"""Onboarding: check a provider key, try a model and use it for every bot."""

import stat
from pathlib import Path

import httpx
from fastapi.testclient import TestClient
from langchain_anthropic import ChatAnthropic
from langchain_google_genai import ChatGoogleGenerativeAI

from harness_api.chat_models import chat_model
from harness_api.main import create_app
from harness_api.model_access import ModelRef
from harness_api.providers import Providers
from tests.conftest import make_settings, scripted

GO = "https://opencode.ai/inference/go/openai/v1/models"
CONSOLE = "https://opencode.ai/inference/openai/v1/models"
OPENCODE_MODELS = {"data": [{"id": "glm-5.3-flash", "type": "chat"}]}


# Antwortet wie die echten Anbieter; die Fehlerformen stammen aus echten Anfragen mit falschem
# Schlüssel.
def provider_api(request: httpx.Request) -> httpx.Response:
    url = str(request.url)
    if url.startswith("https://api.anthropic.com/v1/models"):
        if request.headers["x-api-key"] != "sk-ant-gut":
            return httpx.Response(401, json={"error": {"type": "authentication_error"}})
        return httpx.Response(
            200, json={"data": [{"id": "claude-sonnet-5-6", "display_name": "Claude Sonnet 5.6"}]}
        )
    if url.startswith("https://generativelanguage.googleapis.com/v1beta/models"):
        if request.headers["x-goog-api-key"] != "AIza-gut":
            detail = {"reason": "API_KEY_INVALID"}
            return httpx.Response(400, json={"error": {"code": 400, "details": [detail]}})
        text = ["generateContent", "countTokens"]
        names = {
            "models/gemini-flash-latest": text,
            "models/gemini-3-pro-image": text,
            "models/gemini-embedding-001": ["embedContent"],
            "models/gemma-3": text,
        }
        entries = [{"name": n, "supportedGenerationMethods": m} for n, m in names.items()]
        return httpx.Response(200, json={"models": entries})
    key = request.headers.get("authorization")
    if key is None or (url, key) == (CONSOLE, "Bearer console-key"):
        return httpx.Response(200, json=OPENCODE_MODELS)
    return httpx.Response(401, json={"error": {"type": "authentication_error"}})


def make_client(tmp_path: Path, setup_model=None) -> TestClient:
    settings = make_settings(tmp_path, routines_enabled=False)
    providers = Providers(settings, transport=httpx.MockTransport(provider_api))
    model = setup_model or (lambda *_: scripted("OK"))
    return TestClient(create_app(settings, providers=providers, setup_model=model))


def test_wrong_keys_are_rejected_and_not_saved(tmp_path: Path) -> None:
    with make_client(tmp_path) as client:
        for provider in ("opencode", "anthropic", "gemini"):
            response = client.put(f"/api/providers/{provider}/key", json={"key": "falsch"})
            assert response.status_code == 422
            assert "abgelehnt" in response.json()["detail"]
    assert not (tmp_path / "providers.json").exists()


def test_good_key_unlocks_models_and_stays_private(tmp_path: Path) -> None:
    with make_client(tmp_path) as client:
        response = client.put("/api/providers/anthropic/key", json={"key": "sk-ant-gut"})
        listed = client.get("/api/providers")
    assert response.json()["status"] == "ready"
    assert [model["id"] for model in response.json()["models"]] == ["claude-sonnet-5-6"]
    assert "sk-ant-gut" not in response.text + listed.text
    assert stat.S_IMODE((tmp_path / "providers.json").stat().st_mode) == 0o600


def test_gemini_offers_only_chat_models(tmp_path: Path) -> None:
    with make_client(tmp_path) as client:
        response = client.put("/api/providers/gemini/key", json={"key": "AIza-gut"})
    assert [model["id"] for model in response.json()["models"]] == ["gemini-flash-latest"]


def test_opencode_key_finds_its_own_address(tmp_path: Path) -> None:
    with make_client(tmp_path) as client:
        client.put("/api/providers/opencode/key", json={"key": "console-key"})
    model = chat_model(make_settings(tmp_path), ModelRef("opencode", "glm-5.3-flash"), "s")
    assert str(model.openai_api_base) == CONSOLE.removesuffix("/models")


def test_chosen_model_becomes_the_default_of_every_bot(tmp_path: Path) -> None:
    choice = {"provider": "anthropic", "model": "claude-sonnet-5-6"}
    with make_client(tmp_path) as client:
        assert client.get("/api/setup").json()["ready"] is False
        client.put("/api/providers/anthropic/key", json={"key": "sk-ant-gut"})
        assert client.put("/api/setup/model", json=choice).status_code == 204
        assert client.get("/api/setup").json()["ready"] is True
        models = [agent["model"]["provider"] for agent in client.get("/api/agents").json()]
    assert set(models) == {"anthropic"}


def test_model_that_does_not_answer_is_not_saved(tmp_path: Path) -> None:
    def broken(*_: object) -> None:
        raise RuntimeError("credit balance is too low")

    choice = {"provider": "anthropic", "model": "claude-sonnet-5-6"}
    with make_client(tmp_path, setup_model=broken) as client:
        client.put("/api/providers/anthropic/key", json={"key": "sk-ant-gut"})
        response = client.put("/api/setup/model", json=choice)
        assert client.get("/api/setup").json()["ready"] is False
    assert response.status_code == 422
    assert "credit balance is too low" in response.json()["detail"]


def test_each_provider_builds_its_own_model(tmp_path: Path) -> None:
    with make_client(tmp_path) as client:
        client.put("/api/providers/anthropic/key", json={"key": "sk-ant-gut"})
        client.put("/api/providers/gemini/key", json={"key": "AIza-gut"})
    settings = make_settings(tmp_path)
    assert isinstance(chat_model(settings, ModelRef("anthropic", "x"), "s"), ChatAnthropic)
    assert isinstance(chat_model(settings, ModelRef("gemini", "x"), "s"), ChatGoogleGenerativeAI)


def test_finished_setup_is_remembered_after_a_restart(tmp_path: Path) -> None:
    with make_client(tmp_path) as client:
        assert client.get("/api/setup").json()["finished"] is False
        assert client.put("/api/setup/finished").status_code == 204
        client.put("/api/setup/finished")
    with make_client(tmp_path) as client:
        assert client.get("/api/setup").json()["finished"] is True
