"""Project knowledge lives in project buffers and goals, never in the bot's general memory."""

import re
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.config import Settings
from harness_api.dreaming import missing
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.library import mentioned_files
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
BUFFER_NOTE = "- 2026-12-23 | DM | Nutzer | Vorgabe | Versand immer dienstags | 9 Uhr"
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


def add_project_note(tmp_path: Path) -> Path:
    """Write a project buffer the way a bot does while working."""
    folder = tmp_path / "agents" / "kampagnen" / "memories" / "user" / "projects"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / "newsletter.md"
    path.write_text(f"# Projekt Newsletter\n\n{BUFFER_NOTE}\n", encoding="utf-8")
    return path


def test_open_project_notes_are_shown_at_the_goal(client: TestClient, tmp_path: Path) -> None:
    add_goal_with_note(client, tmp_path)
    assert client.get(GOALS).json()[0]["open_notes"] == ""

    add_project_note(tmp_path)

    assert client.get(GOALS).json()[0]["open_notes"] == "- Versand immer dienstags | 9 Uhr"


def test_dreaming_runs_until_the_project_buffer_is_empty(
    client: TestClient, tmp_path: Path, model: ScriptedModel
) -> None:
    add_goal_with_note(client, tmp_path)
    assert dream(client).last_status == "skipped"

    path = add_project_note(tmp_path)
    assert dream(client).last_status == "ok"
    assert "Versand immer dienstags" in str(model.prompts[0][0].content)

    path.write_text("# Projekt Newsletter\n\nZuletzt verdichtet: 2026-12-23\n", encoding="utf-8")
    assert dream(client).last_status == "skipped"


def test_project_note_lost_while_dreaming_is_archived(settings: Settings, tmp_path: Path) -> None:
    emptied = writes("/memories/user/projects/newsletter.md", "# Projekt Newsletter\n")
    model = scripted(emptied, "Fertig.", "Entfällt.")
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine)) as client:
        add_goal_with_note(client, tmp_path)
        buffer = add_project_note(tmp_path)
        assert dream(client).last_status == "ok"
    archived = (buffer.parents[1] / "archiv.md").read_text(encoding="utf-8")
    assert "Versand immer dienstags" in archived


def forget_dreaming_task(client: TestClient) -> None:
    """Put the bot in the state from before an update: dreaming has an older task."""
    app: Any = client.app
    store = app.state.store
    routine = next(item for item in store.list_routines("kampagnen") if item.kind == DREAMING_KIND)
    store.update_routine(routine.id, prompt="Früherer Auftrag")


def test_dreaming_sorts_existing_memory_once_after_the_task_changed(
    client: TestClient, model: ScriptedModel
) -> None:
    forget_dreaming_task(client)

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
        forget_dreaming_task(client)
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


def test_similar_words_do_not_hide_a_lost_entry() -> None:
    lost = "Newsletter erscheint immer dienstags"
    assert missing([lost], ["Newsletter erscheint Ende Februar"]) == [lost]
    assert missing(["Mag kurze Antworten ohne Emojis"], ["Antworten kurz, ohne Emojis"]) == []


def test_project_fact_left_in_the_memory_is_handed_back(settings: Settings, tmp_path: Path) -> None:
    note = RUBRICS.replace("Der Newsletter bekommt ", "")
    goal = (
        "---\nstatus: active\ncreated: 2026-12-01\nupdated: 2026-12-23\n---\n\n# Newsletter\n\n"
        f"## Desired outcome\nErschienen.\n\n## Notes\n{NOTE}\n{note}\n"
    )
    folder = dream_with(
        settings,
        tmp_path,
        "Rubriken gelten dauerhaft und bleiben.",
        writes("/memories/user/goals/newsletter.md", goal),
        writes("/memories/user/AGENTS.md", MEMORY_HEADER),
        "Verschoben.",
    )
    assert "Rubriken" not in (folder / "AGENTS.md").read_text(encoding="utf-8")
    assert "Rubriken" in (folder / "goals" / "newsletter.md").read_text(encoding="utf-8")
    assert not (folder / "archiv.md").exists()


def test_project_buffer_is_emptied_even_if_the_bot_forgets(
    client: TestClient, tmp_path: Path
) -> None:
    path = add_goal_with_note(client, tmp_path)
    buffer = add_project_note(tmp_path)
    kept = "- Versand immer dienstags, 9 Uhr (Nutzer, 2026-12-23, DM)"
    path.write_text(f"{path.read_text(encoding='utf-8')}{kept}\n", encoding="utf-8")

    assert dream(client).last_status == "ok"

    text = buffer.read_text(encoding="utf-8")
    assert text.startswith("# Projekt Newsletter\n\nZuletzt verdichtet: ")
    assert "dienstags" not in text
    assert not (buffer.parents[1] / "archiv.md").exists()


def test_buffer_of_a_project_without_goal_stays(client: TestClient, tmp_path: Path) -> None:
    buffer = add_project_note(tmp_path)

    assert dream(client).last_status == "ok"

    assert BUFFER_NOTE in buffer.read_text(encoding="utf-8")


def test_goal_named_with_underscore_can_be_edited(client: TestClient, tmp_path: Path) -> None:
    path = add_goal_with_note(client, tmp_path)
    path.rename(path.with_name("messestand_mai.md"))

    assert client.patch(f"{GOALS}/messestand_mai", json={"status": "paused"}).status_code == 200


@pytest.mark.parametrize(
    "added", ["Versand jetzt immer mittwochs, 9 Uhr", "Versand nie dienstags, 9 Uhr"]
)
def test_note_added_while_dreaming_stays_but_a_rearranged_one_goes(
    settings: Settings, tmp_path: Path, added: str
) -> None:
    rearranged = "- Versand immer dienstags, 9 Uhr (Nutzer, 2026-12-23, DM)"
    new = f"- 2026-12-23 | Chat | Nutzer | Vorgabe | {added}"
    buffer_text = f"# Projekt Newsletter\n\n{rearranged}\n{new}\n"
    model = scripted(writes("/memories/user/projects/newsletter.md", buffer_text), "Fertig.", "Ok.")
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine)) as client:
        path = add_goal_with_note(client, tmp_path)
        path.write_text(f"{path.read_text(encoding='utf-8')}{rearranged}\n", encoding="utf-8")
        buffer = add_project_note(tmp_path)
        assert dream(client).last_status == "ok"
    text = buffer.read_text(encoding="utf-8")
    assert new in text
    assert "immer dienstags" not in text


def test_new_night_starts_fresh_and_the_control_knows_the_run(
    client: TestClient, tmp_path: Path, model: ScriptedModel
) -> None:
    add_goal_with_note(client, tmp_path)
    for _ in range(2):
        model.prompts.clear()
        add_project_note(tmp_path)
        assert dream(client).last_status == "ok"

        first, control = (
            [str(message.content) for message in prompt if message.type == "human"]
            for prompt in model.prompts
        )
        assert first == [DREAMING_PROMPT]
        assert control[0] == DREAMING_PROMPT
        assert control[1].startswith("Kontrolle nach dem Dreaming")


def test_own_and_repeated_sections_survive_an_edit(client: TestClient, tmp_path: Path) -> None:
    path = add_goal_with_note(client, tmp_path)
    extra = "\n## Budget\n5000 Euro\n\n## Notes\n- Zweite Notiz\n"
    path.write_text(path.read_text(encoding="utf-8") + extra, encoding="utf-8")

    for status in ("paused", "active"):
        client.patch(f"{GOALS}/newsletter", json={"status": status})

    notes = client.get(GOALS).json()[0]["notes"]
    assert notes == f"{NOTE}\n\n- Zweite Notiz\n\n### Budget\n5000 Euro"


def test_impossible_date_does_not_break_the_goals(client: TestClient, tmp_path: Path) -> None:
    path = add_goal_with_note(client, tmp_path)
    client.patch(f"{GOALS}/newsletter", json={"status": "paused"})
    text = path.read_text(encoding="utf-8")
    path.write_text(re.sub(r"updated: .*", "updated: 2026-02-30", text), encoding="utf-8")

    (goal,) = client.get(GOALS).json()
    assert goal["status"] == "paused"
    assert goal["updated"] != "2026-02-30"


def test_lost_note_with_only_short_words_is_noticed() -> None:
    assert missing(["CTA: Buy"], ["Versand dienstags"]) == ["CTA: Buy"]


def test_long_link_in_a_report_is_no_file(tmp_path: Path) -> None:
    assert mentioned_files(tmp_path, f"https://example.com/{'a' * 300}/bild.png") == []
