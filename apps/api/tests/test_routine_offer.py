"""The bot offers daily work; only the owner's yes on the card sets it up."""

import asyncio
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.config import Settings
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from harness_api.routine_offer import OFFER_TOOL_NAME
from tests.conftest import ScriptedModel, scripted
from tests.test_approvals import asks, cards, decide, events, new_chat, send, text

OFFER = {
    "rhythmus": "taeglich",
    "name": "Bericht zu ofinto",
    "beschreibung": "Du bekommst einen Bericht zu den Anzeigen von ofinto.",
    "auftrag": "Suche neue Anzeigen von ofinto und fasse sie zusammen.",
    "uhrzeiten": ["16:00", "08:00"],
}


@pytest.fixture
def model() -> ScriptedModel:
    return scripted()


@pytest.fixture
def app(settings: Settings, model: ScriptedModel) -> FastAPI:
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    return create_app(settings, engine)


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app) as test_client:
        yield test_client


def offers(**changes: Any) -> AIMessage:
    request = {"name": OFFER_TOOL_NAME, "args": {**OFFER, **changes}, "id": "o1"}
    return asks(request, text="Soll ich?")


def own_routines(client: TestClient) -> list[dict[str, Any]]:
    routines = client.get("/api/agents/kampagnen/routines").json()
    return [routine for routine in routines if routine["kind"] == "custom"]


def system_prompt(model: ScriptedModel) -> str:
    return str(model.prompts[-1][0].content)


def test_yes_sets_up_one_run_per_time_in_a_shared_chat(
    client: TestClient, model: ScriptedModel
) -> None:
    model.replies = iter([offers(), AIMessage(content="Mache ich."), AIMessage(content="Ja?")])
    chat = new_chat(client)
    (card,) = cards(send(client, chat))
    assert card["tool"] == OFFER_TOOL_NAME
    assert own_routines(client) == []

    assert text(events(decide(client, chat, card, "approved"))) == "Mache ich."
    morning, afternoon = own_routines(client)
    assert (morning["time"], afternoon["time"]) == ("08:00", "16:00")
    assert morning["prompt"] == OFFER["auftrag"]
    assert morning["enabled"]
    assert morning["chat_id"] == afternoon["chat_id"]
    titles = {c["id"]: c["title"] for c in client.get("/api/agents/kampagnen/chats").json()}
    assert titles[morning["chat_id"]] == "Routine: Bericht zu ofinto"

    # Der Bot weiß danach in jedem Chat, dass es schon läuft.
    send(client, new_chat(client))
    assert "- Bericht zu ofinto (08:00), täglich 08:00 Uhr" in system_prompt(model)


def test_no_sets_up_nothing_and_is_remembered_in_other_chats(
    client: TestClient, model: ScriptedModel
) -> None:
    model.replies = iter([offers(), AIMessage(content="Alles klar."), AIMessage(content="Ja?")])
    chat = new_chat(client)
    (card,) = cards(send(client, chat))
    decide(client, chat, card, "rejected")
    assert own_routines(client) == []
    send(client, new_chat(client))
    assert "schon angeboten" in system_prompt(model)
    assert f"{OFFER['beschreibung']} Antwort: Nein" in system_prompt(model)


def test_every_answer_is_known_in_other_chats(client: TestClient, model: ScriptedModel) -> None:
    model.replies = iter(
        [offers(), AIMessage(content="Gut."), offers(name="Tipp"), *[AIMessage(content="Ja?")] * 3]
    )
    chat = new_chat(client)
    send(client, chat)
    send(client, chat, "Nein danke")
    (card,) = cards(send(client, chat))
    decide(client, chat, card, "approved")
    send(client, new_chat(client))
    prompt = system_prompt(model)
    assert f"- Bericht zu ofinto (16:00, 08:00): {OFFER['beschreibung']} Antwort: kein Ja" in prompt
    assert f"- Tipp (16:00, 08:00): {OFFER['beschreibung']} Antwort: Ja" in prompt
    assert "- Tipp (08:00), täglich 08:00 Uhr" in prompt

    # Gelöscht heißt beendet: Nur noch das Angebot ist bekannt.
    for routine in own_routines(client):
        client.delete(f"/api/agents/kampagnen/routines/{routine['id']}")
    send(client, new_chat(client))
    prompt = system_prompt(model)
    assert "schon eingerichtet" not in prompt
    assert "- Tipp (16:00, 08:00)" in prompt


def test_offer_always_needs_its_own_yes(client: TestClient, model: ScriptedModel) -> None:
    model.replies = iter([offers(), AIMessage(content="Dann um neun.")])
    chat = new_chat(client)
    (card,) = cards(send(client, chat))
    assert decide(client, chat, card, "always").status_code == 422
    assert decide(client, chat, card, "edited", args={"name": "x"}).status_code == 422
    decide(client, chat, card, "responded", message="Lieber um neun")
    assert "Lieber um neun" in str(model.prompts[-1][-1].content)
    assert own_routines(client) == []


@pytest.mark.parametrize("times", [["8 Uhr"], [], ["24:00"]])
def test_unusable_times_go_back_to_the_bot_without_a_card(
    client: TestClient, model: ScriptedModel, times: list[str]
) -> None:
    model.replies = iter([offers(uhrzeiten=times), AIMessage(content="Moment.")])
    stream = send(client, new_chat(client))
    assert cards(stream) == []
    assert text(stream).endswith("Moment.")
    assert "uhrzeiten" in str(model.prompts[-1][-1].content)
    assert own_routines(client) == []


def test_weekly_or_single_wishes_never_become_daily(
    client: TestClient, model: ScriptedModel
) -> None:
    model.replies = iter([offers(rhythmus="woechentlich"), AIMessage(content="Das geht nicht.")])
    stream = send(client, new_chat(client))
    assert cards(stream) == []
    assert "Nur Tägliches ist möglich" in str(model.prompts[-1][-1].content)
    assert own_routines(client) == []


def test_daily_run_offers_nothing(app: FastAPI, client: TestClient, model: ScriptedModel) -> None:
    model.replies = iter([AIMessage(content="Bericht")])
    store = app.state.store
    routine = store.create_routine(
        "kampagnen", name="Bericht", kind="custom", prompt="Los", time="08:00"
    )
    asyncio.run(app.state.routines.run_routine(routine))
    assert "Wiederkehrendes anbieten" not in system_prompt(model)
