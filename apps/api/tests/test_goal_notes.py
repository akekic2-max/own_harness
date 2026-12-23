"""Project knowledge lives in the goal's notes, never in the bot's general memory."""

import os
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.config import Settings
from harness_api.dreaming import missing
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from harness_api.profiles import load_profiles
from harness_api.routines import DREAMING_KIND, DREAMING_PROMPT
from harness_api.standard_instructions import (
    PREVIOUS_SECTIONS,
    STANDARD_SECTIONS,
    with_standard_sections,
)
from harness_api.store import Routine
from harness_api.workspace import prepare_workspace
from tests.conftest import ScriptedModel, scripted

GOALS = "/api/agents/kampagnen/goals"
NOTE = "- Höchstens eine Seite – Grund: wenig Lesezeit (Nutzer, 2026-12-23, Chat)"


@pytest.fixture
def model() -> ScriptedModel:
    return scripted()


@pytest.fixture
def client(settings: Settings, model: ScriptedModel) -> Any:
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine)) as test_client:
        yield test_client


def add_goal_with_note(client: TestClient, tmp_path: Path) -> Path:
    """Create a goal and append a note the way a bot does."""
    body = {"title": "Newsletter", "desired_outcome": "Erschienen.", "next_step": "Entwerfen."}
    slug = client.post(GOALS, json=body).json()["slug"]
    path = tmp_path / "agents" / "kampagnen" / "memories" / "user" / "goals" / f"{slug}.md"
    path.write_text(f"{path.read_text(encoding='utf-8')}\n## Notes\n{NOTE}\n", encoding="utf-8")
    return path


def dream(client: TestClient) -> Routine:
    app: Any = client.app
    routines = app.state.routines
    routine = next(
        item for item in routines.store.list_routines("kampagnen") if item.kind == DREAMING_KIND
    )
    assert client.portal is not None
    return client.portal.call(routines.run_routine, routine)


def test_notes_are_shown_and_survive_an_edit(client: TestClient, tmp_path: Path) -> None:
    path = add_goal_with_note(client, tmp_path)
    assert client.get("/api/goals").json()[0]["notes"] == NOTE

    client.patch(f"{GOALS}/newsletter", json={"status": "paused"})

    assert client.get("/api/goals").json()[0]["notes"] == NOTE
    assert path.read_text(encoding="utf-8").endswith(f"## Notes\n{NOTE}\n")


def test_dreaming_runs_for_new_project_notes_only(
    client: TestClient, tmp_path: Path, model: ScriptedModel
) -> None:
    path = add_goal_with_note(client, tmp_path)
    assert dream(client).last_status == "ok"
    assert len(model.prompts) == 1

    assert dream(client).last_status == "skipped"
    assert len(model.prompts) == 1

    later = datetime.now(UTC).timestamp() + 60
    os.utime(path, (later, later))
    assert dream(client).last_status == "ok"


def test_dreaming_sorts_existing_memory_once_after_the_task_changed(
    client: TestClient, model: ScriptedModel
) -> None:
    app: Any = client.app
    store = app.state.store
    routine = next(item for item in store.list_routines("kampagnen") if item.kind == DREAMING_KIND)
    store.update_routine(routine.id, prompt="Früherer Auftrag")

    assert dream(client).last_status == "ok"
    assert DREAMING_PROMPT in str(model.prompts[0][-1].content)
    assert dream(client).last_status == "skipped"


def test_existing_bot_gets_the_new_rules(settings: Settings, tmp_path: Path) -> None:
    profile = load_profiles(settings.team_file, settings.templates_dir)["kampagnen"]
    workspace = prepare_workspace(tmp_path, profile)
    path = workspace / "instructions.md"
    old = "\n\n".join(["# Mein Bot", *(f"{head}\n\n{body}" for head, body in PREVIOUS_SECTIONS)])
    path.write_text(old + "\n", encoding="utf-8")

    prepare_workspace(tmp_path, profile)

    text = path.read_text(encoding="utf-8")
    assert text.startswith("# Mein Bot\n")
    assert all(text.count(body) == 1 for _, body in STANDARD_SECTIONS[:2])
    assert all(body not in text for _, body in PREVIOUS_SECTIONS)


def test_customised_rules_are_kept(settings: Settings, tmp_path: Path) -> None:
    profile = load_profiles(settings.team_file, settings.templates_dir)["kampagnen"]
    path = prepare_workspace(tmp_path, profile) / "instructions.md"
    own = with_standard_sections("# Bot\n\n## Ziele\n\nEigene Regel.\n")
    path.write_text(own, encoding="utf-8")

    prepare_workspace(tmp_path, profile)

    assert path.read_text(encoding="utf-8") == own


RUBRICS = "- Der Newsletter bekommt drei feste Rubriken – Grund: Wiedererkennung (Nutzer, 2026-12-10, Chat)"  # noqa: E501
MEMORY_HEADER = "# Gedächtnis von Kampagnen-Agent\n"


def writes(path: str, content: str) -> AIMessage:
    call = {"name": "write_file", "args": {"file_path": path, "content": content}, "id": "call"}
    return AIMessage(content="", tool_calls=[call])


def dream_with(settings: Settings, tmp_path: Path, *replies: str | AIMessage) -> Path:
    """Dream on a memory holding a project entry and return the bot's memory folder."""
    model = scripted(*replies)
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine)) as client:
        add_goal_with_note(client, tmp_path)
        folder = tmp_path / "agents" / "kampagnen" / "memories" / "user"
        memory = f"{MEMORY_HEADER}\n## Entscheidungen\n{RUBRICS}\n"
        (folder / "AGENTS.md").write_text(memory, encoding="utf-8")
        assert dream(client).last_status == "ok"
    asked = "\n".join(str(prompt[-1].content) for prompt in model.prompts)
    assert "Der Newsletter bekommt drei feste Rubriken" in asked
    return folder


def test_forgotten_entry_is_handed_back_to_the_bot(settings: Settings, tmp_path: Path) -> None:
    folder = dream_with(
        settings,
        tmp_path,
        writes("/memories/user/AGENTS.md", MEMORY_HEADER),
        "Fertig.",
        writes(
            "/memories/user/buffer.md",
            "# Memory Buffer\n\n- Newsletter bekommt drei feste Rubriken\n",
        ),
        "Nachgetragen.",
    )
    assert "Rubriken" in (folder / "buffer.md").read_text(encoding="utf-8")
    assert not (folder / "archiv.md").exists()


def test_dropped_entry_stays_readable_in_the_archive(settings: Settings, tmp_path: Path) -> None:
    folder = dream_with(
        settings,
        tmp_path,
        writes("/memories/user/AGENTS.md", MEMORY_HEADER),
        "Fertig.",
        "Entfällt.",
    )
    assert RUBRICS in (folder / "archiv.md").read_text(encoding="utf-8")


def test_reworded_entry_counts_as_kept_but_a_different_one_does_not() -> None:
    before = [
        "Der Newsletter bekommt drei feste Rubriken – Grund: Wiedererkennung (Nutzer, 2026-12-10)",
        "2026-12-23 | DM | Nutzer | Projekt Messestand | Farbe des Messestands: Blau.",
    ]
    after = [
        "Newsletter: drei feste Rubriken zur Wiedererkennung (Nutzer, 2026-12-10)",
        "Newsletter erscheint immer dienstags (Nutzer, 2026-12-23, DM)",
    ]
    assert missing(before, after) == [before[1]]


def test_glued_header_keeps_status_and_creation_date(client: TestClient, tmp_path: Path) -> None:
    path = add_goal_with_note(client, tmp_path)
    text = path.read_text(encoding="utf-8")
    header_end = text.index("---\n", 4)
    path.write_text(
        "---\nstatus: paused\ncreated: 2026-11-01\nupdated: 2026-12-20" + text[header_end:],
        encoding="utf-8",
    )

    goal = client.get("/api/goals").json()[0]

    assert (goal["status"], goal["created"], goal["updated"]) == (
        "paused",
        "2026-11-01",
        "2026-12-20",
    )
    assert "\nupdated: 2026-12-20\n---\n" in path.read_text(encoding="utf-8")
