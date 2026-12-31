"""The ChatGPT plan: sign-in, renewal and the form in which OpenAI accepts requests."""

import asyncio
import json
import stat
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, parse_qsl, urlsplit

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
from langchain_core.tools import tool

from harness_api.chat_models import chat_model
from harness_api.chatgpt_login import REFUSED, SIGN_IN_AGAIN, ChatGPTLogin
from harness_api.engine.deep_agents import describe_error
from harness_api.main import create_app
from harness_api.model_access import ModelAccess, ModelRef
from harness_api.openai_models import USAGE_LIMIT
from harness_api.plans import NOT_FOR_TEAMS, PlanError
from harness_api.providers import Providers
from tests.conftest import make_settings, scripted

ISSUER = "https://auth.openai.com"
PLAN_SCOPES = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct"
MODELS = [
    {"slug": "gpt-6.2-sol", "display_name": "GPT-6.2 Sol", "visibility": "list"},
    {"slug": "intern", "display_name": "Intern", "visibility": "hide"},
]


class FakeOpenAI:
    """Verhält sich wie die Anmeldung von OpenAI laut deren Anleitung."""

    def __init__(self) -> None:
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.scope = PLAN_SCOPES
        self.nonce = ""
        self.lifetime = 3600
        self.refusal: str | None = None
        self.on_tokens: Callable[[], object] = lambda: None
        self.forms: list[dict[str, str]] = []
        self.transport = httpx.MockTransport(self.handle)

    def handle(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/.well-known/openid-configuration":
            urls = {"jwks_uri": f"{ISSUER}/keys", "revocation_endpoint": f"{ISSUER}/revoke"}
            return httpx.Response(200, json=urls)
        if path == "/keys":
            public = jwt.algorithms.ECAlgorithm.to_jwk(self.key.public_key(), as_dict=True)
            return httpx.Response(200, json={"keys": [{**public, "kid": "1", "alg": "ES256"}]})
        if path == "/v1/models":
            valid = request.headers["authorization"].startswith("Bearer zugang-")
            return httpx.Response(200 if valid else 401, json={"models": MODELS})
        self.forms.append(dict(parse_qsl(request.content.decode())))
        if path == "/revoke":
            return httpx.Response(200)
        if self.refusal:
            return httpx.Response(400, json={"error": self.refusal})
        if path.endswith("/oauth/token"):
            self.on_tokens()
        return httpx.Response(200, json=self.tokens())

    def tokens(self) -> dict[str, Any]:
        claims = {
            "iss": ISSUER,
            "aud": "oaiapp_1",
            "sub": "person",
            "nonce": self.nonce,
            "exp": time.time() + 600,
        }
        number = len(self.forms)
        return {
            "access_token": f"zugang-{number}",
            "refresh_token": f"erneuern-{number}",
            "id_token": jwt.encode(claims, self.key, "ES256", {"kid": "1"}),
            "expires_in": self.lifetime,
            "scope": self.scope,
        }


@pytest.fixture
def openai() -> FakeOpenAI:
    return FakeOpenAI()


@pytest.fixture
def login(tmp_path: Path, openai: FakeOpenAI) -> ChatGPTLogin:
    return ChatGPTLogin(make_settings(tmp_path), openai.transport)


def query_of(url: str) -> dict[str, str]:
    return {name: values[0] for name, values in parse_qs(urlsplit(url).query).items()}


def sign_in(login: ChatGPTLogin, openai: FakeOpenAI) -> dict[str, str]:
    started = login.start(3000)
    query = query_of(started["url"])
    openai.nonce = query["nonce"]
    login.finish(started["state"], "code", "oaiapp_1")
    return query


def test_first_sign_in_registers_and_keeps_the_tokens_private(
    login: ChatGPTLogin, openai: FakeOpenAI
) -> None:
    query = sign_in(login, openai)
    assert query["client_id"] == "dynamic_agent_client"
    assert query["redirect_uri"] == "http://127.0.0.1:3000/auth/callback"
    assert query["scope"] == PLAN_SCOPES
    assert openai.forms[0]["client_id"] == "oaiapp_1"
    assert openai.forms[0]["redirect_uri"] == query["redirect_uri"]
    assert login.access_token() == "zugang-1"
    assert stat.S_IMODE(login.path.stat().st_mode) == 0o600


def test_later_sign_in_reuses_the_registration(login: ChatGPTLogin, openai: FakeOpenAI) -> None:
    first, second = sign_in(login, openai), sign_in(login, openai)
    assert second["client_id"] == "oaiapp_1"
    assert "id_token_hint" in second
    assert second["ext_agent_host_id"] == first["ext_agent_host_id"]


def test_expiring_token_is_renewed_once(login: ChatGPTLogin, openai: FakeOpenAI) -> None:
    openai.lifetime = 60
    sign_in(login, openai)
    openai.lifetime = 3600
    assert login.access_token() == "zugang-2"
    assert login.access_token() == "zugang-2"
    assert openai.forms[1]["refresh_token"] == "erneuern-1"
    assert json.loads(login.path.read_text())["refresh_token"] == "erneuern-2"


def test_ended_login_asks_to_sign_in_again(login: ChatGPTLogin, openai: FakeOpenAI) -> None:
    openai.lifetime = 60
    sign_in(login, openai)
    openai.refusal = "invalid_grant"
    with pytest.raises(PlanError) as failure:
        login.access_token()
    assert describe_error(failure.value) == SIGN_IN_AGAIN
    assert login.exists()


# Ein Ausfall bei OpenAI darf niemanden abmelden.
def test_outage_keeps_the_login(login: ChatGPTLogin, openai: FakeOpenAI) -> None:
    openai.lifetime = 60
    sign_in(login, openai)
    openai.refusal = "server_error"
    with pytest.raises(httpx.HTTPStatusError):
        login.access_token()
    openai.refusal = None
    assert login.access_token().startswith("zugang-")


@pytest.mark.parametrize("problem", ["scope", "nonce", "state", "client"])
def test_unfitting_answers_are_not_saved(
    login: ChatGPTLogin, openai: FakeOpenAI, problem: str
) -> None:
    started = login.start(3000)
    openai.nonce = "" if problem == "nonce" else query_of(started["url"])["nonce"]
    openai.scope = "openid" if problem == "scope" else PLAN_SCOPES
    state = "fremd" if problem == "state" else started["state"]
    with pytest.raises(PlanError):
        login.finish(state, "code", "oaiapp_2" if problem == "client" else "oaiapp_1")
    assert not login.exists()


def test_sign_out_ends_the_login_at_openai_too(login: ChatGPTLogin, openai: FakeOpenAI) -> None:
    sign_in(login, openai)
    assert login.sign_out()
    assert openai.forms[-1]["token"] == "erneuern-1"
    assert not login.exists()


def make_client(tmp_path: Path, openai: FakeOpenAI, **settings: Any) -> TestClient:
    values = make_settings(tmp_path, routines_enabled=False, **settings)
    providers = Providers(values, transport=openai.transport)
    providers.chatgpt.transport = openai.transport
    return TestClient(
        create_app(values, providers=providers, setup_model=lambda *_: scripted("OK"))
    )


def test_setup_works_with_nothing_but_the_plan(tmp_path: Path, openai: FakeOpenAI) -> None:
    choice = {"provider": "chatgpt", "model": "gpt-6.2-sol"}
    with make_client(tmp_path, openai) as client:
        started = client.post("/api/providers/chatgpt/login", json={"port": 3000}).json()
        openai.nonce = query_of(started["url"])["nonce"]
        answer = {"state": started["state"], "code": "code", "client_id": "oaiapp_1"}
        info = client.post("/api/providers/chatgpt/login/complete", json=answer).json()
        assert (info["status"], [model["id"] for model in info["models"]]) == (
            "ready",
            ["gpt-6.2-sol"],
        )
        assert client.put("/api/setup/model", json=choice).status_code == 204
        assert client.get("/api/setup").json()["ready"] is True
        chosen = [info["key"] for info in client.get("/api/providers").json() if info["chosen"]]
    assert chosen == ["chatgpt"]


# OpenAI erlaubt einen eigenen Server, den nur diese Person nutzt. Eine Einladung beendet das.
def test_own_server_offers_the_plan_until_someone_is_invited(
    tmp_path: Path, openai: FakeOpenAI
) -> None:
    def offered(client: TestClient) -> bool:
        listed = client.get("/api/providers?refresh=true").json()
        return "chatgpt" in [info["key"] for info in listed]

    settings = make_settings(tmp_path, access_code="geheim")
    with make_client(tmp_path, openai, access_code="geheim") as client:
        client.headers["Authorization"] = "Bearer geheim"
        assert offered(client)
        chat_model(settings, ModelRef("chatgpt", "x"), "s")
        person = client.post("/api/people", json={"name": "Dana"}).json()
        assert not offered(client)
        started = client.post("/api/providers/chatgpt/login", json={"port": 3000})
        saved = client.put("/api/setup/model", json={"provider": "chatgpt", "model": "x"})
        assert (started.status_code, saved.status_code) == (422, 422)
        with pytest.raises(PlanError):
            chat_model(settings, ModelRef("chatgpt", "x"), "s")
        with pytest.raises(PlanError):
            chat_model(settings, ModelRef("claude-code", "x"), "s")
    assert person["code"]


# Die Einladung kommt, während die Anmeldung schon bei OpenAI geprüft wird.
def test_invitation_during_the_sign_in_is_explained(tmp_path: Path, openai: FakeOpenAI) -> None:
    with make_client(tmp_path, openai, access_code="geheim") as client:
        client.headers["Authorization"] = "Bearer geheim"
        started = client.post("/api/providers/chatgpt/login", json={"port": 3000}).json()
        openai.nonce = query_of(started["url"])["nonce"]
        openai.on_tokens = lambda: client.post("/api/people", json={"name": "Dana"})
        answer = {"state": started["state"], "code": "code", "client_id": "oaiapp_1"}
        finished = client.post("/api/providers/chatgpt/login/complete", json=answer)
    assert (finished.status_code, finished.json()["detail"]) == (422, NOT_FOR_TEAMS)


# OpenAI lehnt System-Nachrichten und Werkzeuge ohne Gruppe hier ab.
def test_requests_have_the_form_the_plan_accepts(tmp_path: Path) -> None:
    @tool
    def suche(frage: str) -> str:
        """Sucht."""
        return frage

    model = chat_model(make_settings(tmp_path), ModelRef("chatgpt", "gpt-6.2-sol"), "s")
    call = {"name": "suche", "args": {"frage": "Tisch"}, "id": "1"}
    payload = model.bind_tools([suche])._get_request_payload(
        [
            SystemMessage("Regeln"),
            HumanMessage("Hallo"),
            AIMessage("", tool_calls=[call]),
            ToolMessage("499 Euro", tool_call_id="1"),
        ],
        tools=model.bind_tools([suche]).kwargs["tools"],
    )
    assert (payload["store"], payload["stream"]) == (False, True)
    assert [item.get("role") for item in payload["input"]][:2] == ["developer", "user"]
    [group] = payload["tools"]
    assert (group["type"], [item["name"] for item in group["tools"]]) == ("namespace", ["suche"])
    [earlier] = [item for item in payload["input"] if item.get("type") == "function_call"]
    assert earlier["namespace"] == group["name"]


# Das verschlüsselte Nachdenken des einen Kontos kann das andere nicht lesen.
def test_a_chat_can_move_from_the_plan_to_an_api_key(tmp_path: Path) -> None:
    def thought(text: str) -> dict[str, Any]:
        return {"type": "reasoning", "summary": [], "encrypted_content": text}

    def call(identifier: str) -> dict[str, Any]:
        names = {"namespace": "harness", "name": "suche", "arguments": "{}"}
        return {"type": "function_call", "id": "fc_1", "call_id": identifier, **names}

    ModelAccess(make_settings(tmp_path)).save_key("openai", "schluessel")
    model = chat_model(make_settings(tmp_path), ModelRef("openai", "gpt-6.2-sol"), "s")
    payload = model._get_request_payload(
        [
            HumanMessage("Erste Frage"),
            AIMessage([thought("alt"), call("1")]),
            ToolMessage("499 Euro", tool_call_id="1"),
            HumanMessage("Zweite Frage"),
            AIMessage([thought("neu"), call("2")]),
            ToolMessage("599 Euro", tool_call_id="2"),
        ]
    )
    kept = [item["encrypted_content"] for item in payload["input"] if item["type"] == "reasoning"]
    assert kept == ["neu"]
    assert not any({"id", "namespace"} & item.keys() for item in payload["input"])


# Ältere Modelle lehnen die Frage nach dem verschlüsselten Nachdenken ab.
@pytest.mark.parametrize(
    ("name", "asks"), [("gpt-6.2-sol", True), ("gpt-4.1", False), ("gpt-5-chat-latest", False)]
)
def test_only_thinking_models_are_asked_for_their_thoughts(
    tmp_path: Path, name: str, *, asks: bool
) -> None:
    ModelAccess(make_settings(tmp_path)).save_key("openai", "schluessel")
    model = chat_model(make_settings(tmp_path), ModelRef("openai", name), "s")
    assert ("include" in model._get_request_payload([HumanMessage("Hallo")])) is asks


def test_refused_account_is_explained(tmp_path: Path, openai: FakeOpenAI) -> None:
    settings = make_settings(tmp_path)
    providers = Providers(settings, httpx.MockTransport(lambda _: httpx.Response(403, json={})))
    providers.chatgpt.transport = openai.transport
    sign_in(providers.chatgpt, openai)
    infos = {info.key: info for info in asyncio.run(providers.check_all())}
    assert (infos["chatgpt"].status, infos["chatgpt"].hint) == ("sign_in", REFUSED)


def test_login_ended_at_openai_is_not_called_a_missing_key() -> None:
    error = RuntimeError("Error code: 401 - unauthorized")
    assert describe_error(error, "de", "chatgpt") == SIGN_IN_AGAIN


def test_reached_limit_is_explained() -> None:
    error = RuntimeError("Error code: 429 - subscription_sharing_usage_limit_exceeded")
    assert describe_error(error) == USAGE_LIMIT
