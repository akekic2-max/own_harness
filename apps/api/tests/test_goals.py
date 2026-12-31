from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver

import harness_api.goals as goals_module
from harness_api.config import Settings
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.knowledge import user_memory_path
from harness_api.main import create_app
from harness_api.profiles import default_owner
from tests.conftest import scripted

# What the API adds to a goal the bot has not worked on yet.
NO_ACTIVITY = {
    "open_notes": "",
    "last_update": None,
    "waiting": False,
    "result_files": [],
    "working": False,
    "run_error": None,
}


def plain(goal: dict[str, object]) -> dict[str, object]:
    """Return a goal without its bots and rights, which `test_company_goals` covers."""
    added = {"agent_id", "agent_name", "results", "started", "proposed_by", "measure", "team"}
    return {
        key: value for key, value in goal.items() if key not in added and not key.startswith("may_")
    }


@pytest.fixture
def fixed_today(monkeypatch: pytest.MonkeyPatch) -> str:
    monkeypatch.setattr(goals_module, "today", lambda: "2026-11-23")
    return "2026-11-23"


@pytest.fixture
def client(settings: Settings) -> Iterator[TestClient]:
    model = scripted()
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine)) as test_client:
        yield test_client


def test_goals_of_a_new_agent_get_files_and_are_listed(
    client: TestClient, tmp_path: Path, fixed_today: str
) -> None:
    payload = {
        "name": "Newsletter-Agent",
        "tagline": "Schreibt monatliche Newsletter",
        "color": "#2563eb",
        "instructions": "# Newsletter-Agent\n\nDu schreibst Newsletter.\n",
    }
    goals = [
        {
            "title": "Monatsnewsletter",
            "desired_outcome": "Jeden Monat erscheint ein Newsletter.",
            "next_step": "Rhythmus klären.",
        },
        {
            "title": "Monatsnewsletter",
            "desired_outcome": "Zweites Ziel.",
            "next_step": "Zweiter Schritt.",
        },
    ]

    agent_id = client.post("/api/agents", json=payload).json()["id"]
    for goal in goals:
        assert client.post(f"/api/agents/{agent_id}/goals", json=goal).status_code == 201

    first = tmp_path / "ziele" / "monatsnewsletter" / "ziel.md"
    second = tmp_path / "ziele" / "monatsnewsletter-2" / "ziel.md"
    assert first.read_text(encoding="utf-8") == (
        "---\n"
        "status: active\n"
        "created: 2026-11-23\n"
        "updated: 2026-11-23\n"
        "---\n\n"
        "# Monatsnewsletter\n\n"
        "## Desired outcome\nJeden Monat erscheint ein Newsletter.\n\n"
        "## Current state\nNoch nicht begonnen.\n\n"
        "## Next step\nRhythmus klären.\n"
    )
    assert second.is_file()

    listed = client.get(f"/api/agents/{agent_id}/goals")
    assert listed.status_code == 200
    assert [plain(goal) for goal in listed.json()] == [
        {
            "slug": "monatsnewsletter",
            "title": "Monatsnewsletter",
            "status": "active",
            "created": "2026-11-23",
            "updated": "2026-11-23",
            "desired_outcome": "Jeden Monat erscheint ein Newsletter.",
            "current_state": "Noch nicht begonnen.",
            "next_step": "Rhythmus klären.",
            "notes": "",
            **NO_ACTIVITY,
        },
        {
            "slug": "monatsnewsletter-2",
            "title": "Monatsnewsletter",
            "status": "active",
            "created": "2026-11-23",
            "updated": "2026-11-23",
            "desired_outcome": "Zweites Ziel.",
            "current_state": "Noch nicht begonnen.",
            "next_step": "Zweiter Schritt.",
            "notes": "",
            **NO_ACTIVITY,
        },
    ]
    assert client.get("/api/agents/kampagnen/goals").json() == []
    assert client.get("/api/agents/nope/goals").status_code == 404


def test_goal_api_creates_patches_and_lists_goals(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(goals_module, "today", lambda: "2026-11-23")
    created = client.post(
        "/api/agents/kampagnen/goals",
        json={
            "title": "Reichweite steigern",
            "desired_outcome": "Die Öffnungsrate steigt um zehn Prozent.",
            "next_step": "Aktuelle Öffnungsraten auswerten.",
            "current_state": "Baseline gemessen.",
        },
    )

    assert created.status_code == 201
    assert created.json() == {
        "slug": "reichweite-steigern",
        "title": "Reichweite steigern",
        "status": "active",
        "created": "2026-11-23",
        "updated": "2026-11-23",
        "desired_outcome": "Die Öffnungsrate steigt um zehn Prozent.",
        "current_state": "Baseline gemessen.",
        "next_step": "Aktuelle Öffnungsraten auswerten.",
        "notes": "",
    }
    path = tmp_path / "ziele" / "reichweite-steigern" / "ziel.md"
    assert path.read_text(encoding="utf-8") == (
        "---\n"
        "status: active\n"
        "created: 2026-11-23\n"
        "updated: 2026-11-23\n"
        "---\n\n"
        "# Reichweite steigern\n\n"
        "## Desired outcome\nDie Öffnungsrate steigt um zehn Prozent.\n\n"
        "## Current state\nBaseline gemessen.\n\n"
        "## Next step\nAktuelle Öffnungsraten auswerten.\n"
    )

    monkeypatch.setattr(goals_module, "today", lambda: "2026-11-24")
    patched = client.patch(
        "/api/goals/reichweite-steigern",
        json={
            "status": "paused",
            "current_state": "Wartet auf Datenexport.",
            "next_step": "Daten exportieren.",
        },
    )

    assert patched.status_code == 200
    expected = {
        "slug": "reichweite-steigern",
        "title": "Reichweite steigern",
        "status": "paused",
        "created": "2026-11-23",
        "updated": "2026-11-24",
        "desired_outcome": "Die Öffnungsrate steigt um zehn Prozent.",
        "current_state": "Wartet auf Datenexport.",
        "next_step": "Daten exportieren.",
        "notes": "",
    }
    assert plain(patched.json()) == {**expected, **NO_ACTIVITY}
    assert path.read_text(encoding="utf-8") == (
        "---\n"
        "status: paused\n"
        "created: 2026-11-23\n"
        "updated: 2026-11-24\n"
        "---\n\n"
        "# Reichweite steigern\n\n"
        "## Desired outcome\nDie Öffnungsrate steigt um zehn Prozent.\n\n"
        "## Current state\nWartet auf Datenexport.\n\n"
        "## Next step\nDaten exportieren.\n"
    )
    listed = client.get("/api/agents/kampagnen/goals")
    assert listed.status_code == 200
    assert [plain(goal) for goal in listed.json()] == [{**expected, **NO_ACTIVITY}]

    default_state = client.post(
        "/api/agents/kampagnen/goals",
        json={
            "title": "Zweites Ziel",
            "desired_outcome": "Etwas ist erreicht.",
            "next_step": "Erster Schritt.",
        },
    )
    assert default_state.status_code == 201
    assert default_state.json()["current_state"] == "Noch nicht begonnen."


def test_goal_api_returns_404_for_unknown_agent_goal_and_bad_slug(
    client: TestClient,
) -> None:
    body = {
        "title": "Gültiges Ziel",
        "desired_outcome": "Etwas ist erreicht.",
        "next_step": "Erster Schritt.",
    }
    assert client.post("/api/agents/nope/goals", json=body).status_code == 404
    assert client.patch("/api/goals/ziel", json={"status": "paused"}).status_code == 404
    assert client.patch("/api/goals/unbekannt", json={"status": "paused"}).status_code == 404
    assert client.patch("/api/goals/..%2Fx", json={"status": "paused"}).status_code == 404
    assert client.patch("/api/goals/..%2F..%2Fx", json={"title": "X"}).status_code == 404
    assert client.get("/api/agents/kampagnen/goals").json() == []


def test_goal_api_validates_post_and_patch_bodies(client: TestClient) -> None:
    valid = {
        "title": "Gültiges Ziel",
        "desired_outcome": "Etwas ist erreicht.",
        "next_step": "Erster Schritt.",
    }
    bad_post_bodies = [
        {**valid, "title": ""},
        {**valid, "title": "x" * 121},
        {**valid, "title": "   "},
        {**valid, "desired_outcome": ""},
        {**valid, "desired_outcome": "x" * 1001},
        {**valid, "next_step": ""},
        {**valid, "next_step": "x" * 501},
        {**valid, "current_state": "x" * 1001},
        {"title": "T", "desired_outcome": "x"},
        {"title": "T", "next_step": "y"},
    ]
    for body in bad_post_bodies:
        assert client.post("/api/agents/kampagnen/goals", json=body).status_code == 422, body

    created = client.post("/api/agents/kampagnen/goals", json=valid)
    assert created.status_code == 201
    slug = created.json()["slug"]
    bad_patch_bodies = [
        {"status": "irgendwann"},
        {"title": ""},
        {"title": "   "},
        {"title": "x" * 121},
        {"desired_outcome": ""},
        {"desired_outcome": "x" * 1001},
        {"next_step": ""},
        {"next_step": "x" * 501},
        {"current_state": "x" * 1001},
    ]
    for body in bad_patch_bodies:
        response = client.patch(f"/api/goals/{slug}", json=body)
        assert response.status_code == 422, body
    (stored,) = client.get("/api/agents/kampagnen/goals").json()
    assert plain(stored) == {**created.json(), **NO_ACTIVITY}


def test_new_agent_does_not_inherit_legacy_owner_memory(
    client: TestClient, settings: Settings
) -> None:
    owner = default_owner(settings.team_file)
    legacy = user_memory_path(settings.data_dir, owner)
    legacy.parent.mkdir(parents=True, exist_ok=True)
    legacy.write_text(f"# Gelernt über {owner}\n\n- Alte gemeinsame Notiz\n", encoding="utf-8")
    payload = {
        "name": "Frischer Agent",
        "tagline": "Neu",
        "color": "#2563eb",
        "instructions": "# Frischer Agent\n",
    }

    agent_id = client.post("/api/agents", json=payload).json()["id"]

    memory = client.get(f"/api/agents/{agent_id}/memory").json()["content"]
    assert "Alte gemeinsame Notiz" not in memory
    assert memory.startswith("# Gedächtnis von Frischer Agent")
