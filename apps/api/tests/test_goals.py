import os
from collections.abc import Iterator
from datetime import datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver

import harness_api.goals as goals_module
from harness_api.config import Settings
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.goals import (
    goal_paths,
    goals_dir,
    list_goals,
    migrate_goal_files,
    render_goal,
    update_goal,
    write_goal,
)
from harness_api.knowledge import user_memory_path
from harness_api.main import create_app
from harness_api.profiles import default_owner, load_profiles
from harness_api.workspace import prepare_workspace
from tests.conftest import make_settings, scripted

LEGACY_GOAL = (
    "# Newsletter-Rhythmus\n\n"
    "Status: active\n\n"
    "## Abschlusskriterium\nJeden Monat erscheint ein fertiger Newsletter.\n\n"
    "## Aktueller Stand\nErste Ausgabe geplant.\n\n"
    "## Nächster Schritt\nRedaktionsplan mit der Person abstimmen.\n"
)

NEWSLETTER_GOAL = (
    "---\n"
    "status: active\n"
    "created: 2026-11-18\n"
    "updated: 2026-11-18\n"
    "---\n\n"
    "# Newsletter-Rhythmus\n\n"
    "## Desired outcome\nJeden Monat erscheint ein fertiger Newsletter.\n\n"
    "## Current state\nErste Ausgabe geplant.\n\n"
    "## Next step\nRedaktionsplan mit der Person abstimmen.\n"
)


# What the API adds to a goal the bot has not worked on yet.
NO_ACTIVITY = {
    "open_notes": "",
    "last_update": None,
    "waiting": False,
    "result_files": [],
    "working": False,
    "run_error": None,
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


def set_mtime(path: Path, iso_date: str) -> None:
    timestamp = datetime.fromisoformat(f"{iso_date}T12:00:00+00:00").timestamp()
    os.utime(path, (timestamp, timestamp))


def test_write_goal_renders_frontmatter_and_sections(tmp_path: Path, fixed_today: str) -> None:
    goal = write_goal(
        tmp_path,
        "Newsletter-Rhythmus",
        "Jeden Monat erscheint ein fertiger Newsletter.",
        "Redaktionsplan mit der Person abstimmen.",
    )

    assert goal.slug == "newsletter-rhythmus"
    assert goal.title == "Newsletter-Rhythmus"
    assert goal.status == "active"
    assert goal.created == fixed_today
    assert goal.updated == fixed_today
    assert goal.desired_outcome == "Jeden Monat erscheint ein fertiger Newsletter."
    assert goal.current_state == "Noch nicht begonnen."
    assert goal.next_step == "Redaktionsplan mit der Person abstimmen."
    path = goals_dir(tmp_path) / "newsletter-rhythmus.md"
    assert path.read_text(encoding="utf-8") == (
        "---\n"
        "status: active\n"
        "created: 2026-11-23\n"
        "updated: 2026-11-23\n"
        "---\n\n"
        "# Newsletter-Rhythmus\n\n"
        "## Desired outcome\nJeden Monat erscheint ein fertiger Newsletter.\n\n"
        "## Current state\nNoch nicht begonnen.\n\n"
        "## Next step\nRedaktionsplan mit der Person abstimmen.\n"
    )
    assert render_goal(goal) == path.read_text(encoding="utf-8")
    assert list_goals(tmp_path) == [goal]
    assert goal_paths(tmp_path) == ["/memories/user/goals/newsletter-rhythmus.md"]


def test_write_goal_accepts_initial_current_state(tmp_path: Path, fixed_today: str) -> None:
    goal = write_goal(
        tmp_path,
        "Reichweite steigern",
        "Die Öffnungsrate steigt um zehn Prozent.",
        "Aktuelle Öffnungsraten auswerten.",
        "Baseline gemessen.",
    )

    assert goal.current_state == "Baseline gemessen."
    assert list_goals(tmp_path) == [goal]
    assert "## Current state\nBaseline gemessen.\n" in (
        goals_dir(tmp_path) / "reichweite-steigern.md"
    ).read_text(encoding="utf-8")


def test_write_goal_slug_is_ascii_lowercase_and_unique(tmp_path: Path, fixed_today: str) -> None:
    first = write_goal(tmp_path, "Übersicht stärken!", "Erstes Kriterium.", "Erster Schritt.")
    second = write_goal(tmp_path, "Übersicht stärken!", "Zweites Kriterium.", "Zweiter Schritt.")
    third = write_goal(tmp_path, "Übersicht stärken!", "Drittes Kriterium.", "Dritter Schritt.")

    assert [first.slug, second.slug, third.slug] == [
        "ubersicht-starken",
        "ubersicht-starken-2",
        "ubersicht-starken-3",
    ]
    assert [goal.slug for goal in list_goals(tmp_path)] == [
        "ubersicht-starken",
        "ubersicht-starken-2",
        "ubersicht-starken-3",
    ]
    assert goal_paths(tmp_path) == [
        "/memories/user/goals/ubersicht-starken.md",
        "/memories/user/goals/ubersicht-starken-2.md",
        "/memories/user/goals/ubersicht-starken-3.md",
    ]
    assert list_goals(tmp_path)[1].desired_outcome == "Zweites Kriterium."


def test_list_goals_parses_frontmatter_and_tolerates_unknown_status(tmp_path: Path) -> None:
    folder = goals_dir(tmp_path)
    folder.mkdir(parents=True)
    legacy = folder / "altes-ziel.md"
    legacy.write_text("# Altes Ziel\n\nStatus: irgendwann\n", encoding="utf-8")
    set_mtime(legacy, "2026-11-20")
    missing_dates = folder / "ohne-datum.md"
    missing_dates.write_text(
        "---\nstatus: paused\n---\n\n# Ohne Datum\n\n## Desired outcome\nFertig.\n\n"
        "## Current state\nHalb.\n\n## Next step\nWeiter.\n",
        encoding="utf-8",
    )
    set_mtime(missing_dates, "2026-11-21")
    (folder / "vollstaendig.md").write_text(NEWSLETTER_GOAL, encoding="utf-8")

    goals = list_goals(tmp_path)

    assert [goal.slug for goal in goals] == ["altes-ziel", "ohne-datum", "vollstaendig"]
    old = goals[0]
    assert old.title == "Altes Ziel"
    assert old.status == "active"
    assert old.created == "2026-11-20"
    assert old.updated == "2026-11-20"
    assert old.desired_outcome == ""
    assert old.current_state == "Noch nicht begonnen."
    assert old.next_step == ""
    undated = goals[1]
    assert undated.title == "Ohne Datum"
    assert undated.status == "paused"
    assert undated.created == "2026-11-21"
    assert undated.updated == "2026-11-21"
    assert undated.desired_outcome == "Fertig."
    assert undated.current_state == "Halb."
    assert undated.next_step == "Weiter."
    complete = goals[2]
    assert complete.title == "Newsletter-Rhythmus"
    assert complete.status == "active"
    assert complete.created == "2026-11-18"
    assert complete.updated == "2026-11-18"
    assert complete.desired_outcome == "Jeden Monat erscheint ein fertiger Newsletter."
    assert complete.current_state == "Erste Ausgabe geplant."
    assert complete.next_step == "Redaktionsplan mit der Person abstimmen."


def test_migrate_leaves_a_file_alone_while_it_is_being_saved(tmp_path: Path) -> None:
    folder = goals_dir(tmp_path)
    folder.mkdir(parents=True)
    path = folder / "newsletter-rhythmus.md"
    path.touch()

    migrate_goal_files(tmp_path)

    assert path.read_text(encoding="utf-8") == ""


def test_migrate_goal_files_converts_legacy_format_idempotently(tmp_path: Path) -> None:
    folder = goals_dir(tmp_path)
    folder.mkdir(parents=True)
    path = folder / "newsletter-rhythmus.md"
    path.write_text(LEGACY_GOAL, encoding="utf-8")
    set_mtime(path, "2026-11-18")

    migrate_goal_files(tmp_path)

    assert path.read_text(encoding="utf-8") == NEWSLETTER_GOAL
    migrate_goal_files(tmp_path)
    assert path.read_text(encoding="utf-8") == NEWSLETTER_GOAL
    goals = list_goals(tmp_path)
    assert len(goals) == 1
    migrated = goals[0]
    assert migrated.slug == "newsletter-rhythmus"
    assert migrated.status == "active"
    assert migrated.created == "2026-11-18"
    assert migrated.updated == "2026-11-18"
    assert migrated.desired_outcome == "Jeden Monat erscheint ein fertiger Newsletter."
    assert migrated.current_state == "Erste Ausgabe geplant."
    assert migrated.next_step == "Redaktionsplan mit der Person abstimmen."


def test_prepare_workspace_migrates_legacy_goal_files(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    profile = load_profiles(settings.team_file, settings.templates_dir)["kampagnen"]
    workspace = prepare_workspace(settings.data_dir, profile)
    path = goals_dir(workspace) / "newsletter-rhythmus.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(LEGACY_GOAL, encoding="utf-8")
    set_mtime(path, "2026-11-18")

    prepare_workspace(settings.data_dir, profile)
    prepare_workspace(settings.data_dir, profile)

    assert path.read_text(encoding="utf-8") == NEWSLETTER_GOAL


def test_update_goal_changes_only_given_fields(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(goals_module, "today", lambda: "2026-11-23")
    goal = write_goal(
        tmp_path,
        "Newsletter-Rhythmus",
        "Jeden Monat erscheint ein fertiger Newsletter.",
        "Redaktionsplan abstimmen.",
        "Noch nicht begonnen.",
    )
    monkeypatch.setattr(goals_module, "today", lambda: "2026-11-24")

    updated = update_goal(tmp_path, goal.slug, status="paused", next_step="Plan fertigstellen.")

    assert updated is not None
    assert updated.slug == "newsletter-rhythmus"
    assert updated.title == goal.title
    assert updated.status == "paused"
    assert updated.created == "2026-11-23"
    assert updated.updated == "2026-11-24"
    assert updated.desired_outcome == goal.desired_outcome
    assert updated.current_state == goal.current_state
    assert updated.next_step == "Plan fertigstellen."
    assert list_goals(tmp_path) == [updated]
    text = (goals_dir(tmp_path) / "newsletter-rhythmus.md").read_text(encoding="utf-8")
    assert text.startswith("---\nstatus: paused\ncreated: 2026-11-23\nupdated: 2026-11-24\n---\n")

    monkeypatch.setattr(goals_module, "today", lambda: "2026-11-25")
    renamed = update_goal(
        tmp_path,
        goal.slug,
        title="Newsletter-Rhythmus monatlich",
        desired_outcome="Jeden Monat erscheint ein Newsletter mit klaren Abschlusskriterien.",
        current_state="Plan steht.",
    )
    assert renamed is not None
    assert renamed.title == "Newsletter-Rhythmus monatlich"
    assert renamed.desired_outcome == (
        "Jeden Monat erscheint ein Newsletter mit klaren Abschlusskriterien."
    )
    assert renamed.current_state == "Plan steht."
    assert renamed.status == "paused"
    assert renamed.created == "2026-11-23"
    assert renamed.updated == "2026-11-25"
    assert list_goals(tmp_path) == [renamed]


def test_update_goal_rejects_invalid_status_and_unknown_slug(
    tmp_path: Path, fixed_today: str
) -> None:
    goal = write_goal(
        tmp_path,
        "Newsletter-Rhythmus",
        "Jeden Monat erscheint ein fertiger Newsletter.",
        "Redaktionsplan abstimmen.",
    )
    path = goals_dir(tmp_path) / "newsletter-rhythmus.md"
    before = path.read_text(encoding="utf-8")

    with pytest.raises(ValueError):
        update_goal(tmp_path, goal.slug, status="irgendwann")
    assert path.read_text(encoding="utf-8") == before

    with pytest.raises(ValueError):
        update_goal(tmp_path, goal.slug, title="   ")
    assert path.read_text(encoding="utf-8") == before

    assert update_goal(tmp_path, "unbekannt", title="X") is None
    assert update_goal(tmp_path, "../x", title="X") is None
    assert update_goal(tmp_path, "../newsletter-rhythmus", title="X") is None
    assert update_goal(tmp_path, "Newsletter-Rhythmus", title="X") is None
    assert not (tmp_path / "memories" / "user" / "x.md").exists()
    assert path.read_text(encoding="utf-8") == before


def test_create_agent_with_goals_creates_files_and_lists_them(
    client: TestClient, tmp_path: Path, fixed_today: str
) -> None:
    payload = {
        "name": "Newsletter-Agent",
        "tagline": "Schreibt monatliche Newsletter",
        "color": "#2563eb",
        "suggestions": [],
        "instructions": "# Newsletter-Agent\n\nDu schreibst Newsletter.\n",
        "goals": [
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
        ],
    }

    response = client.post("/api/agents", json=payload)

    assert response.status_code == 201
    agent_id = response.json()["id"]
    workspace = tmp_path / "agents" / agent_id
    first = workspace / "memories" / "user" / "goals" / "monatsnewsletter.md"
    second = workspace / "memories" / "user" / "goals" / "monatsnewsletter-2.md"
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
    assert listed.json() == [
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
    path = (
        tmp_path / "agents" / "kampagnen" / "memories" / "user" / "goals" / "reichweite-steigern.md"
    )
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
        "/api/agents/kampagnen/goals/reichweite-steigern",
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
    assert patched.json() == expected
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
    assert listed.json() == [{**expected, **NO_ACTIVITY}]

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
    assert client.patch("/api/agents/nope/goals/ziel", json={"status": "paused"}).status_code == 404
    assert (
        client.patch("/api/agents/kampagnen/goals/unbekannt", json={"status": "paused"}).status_code
        == 404
    )
    assert (
        client.patch("/api/agents/kampagnen/goals/..%2Fx", json={"status": "paused"}).status_code
        == 404
    )
    assert (
        client.patch("/api/agents/kampagnen/goals/..%2F..%2Fx", json={"title": "X"}).status_code
        == 404
    )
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
        response = client.patch(f"/api/agents/kampagnen/goals/{slug}", json=body)
        assert response.status_code == 422, body
    assert client.get("/api/agents/kampagnen/goals").json() == [{**created.json(), **NO_ACTIVITY}]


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
        "suggestions": [],
        "instructions": "# Frischer Agent\n",
        "goals": [],
    }

    agent_id = client.post("/api/agents", json=payload).json()["id"]

    memory = client.get(f"/api/agents/{agent_id}/memory").json()["content"]
    assert "Alte gemeinsame Notiz" not in memory
    assert memory.startswith("# Gedächtnis von Frischer Agent")
