from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.config import Settings
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from harness_api.profiles import load_profiles
from harness_api.standard_instructions import (
    BUFFER_HEADING,
    GOALS_HEADING,
    with_standard_sections,
)
from harness_api.workspace import STANDARD_SKILLS_DIR, list_skills, prepare_workspace
from tests.conftest import scripted


@pytest.fixture
def client(settings: Settings) -> Iterator[TestClient]:
    model = scripted()
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine)) as test_client:
        yield test_client


def test_with_standard_sections_appends_goals_and_buffer_once() -> None:
    text = with_standard_sections("# Newsletter-Agent\n\nDu schreibst Newsletter.\n")

    assert text.startswith("# Newsletter-Agent\n\nDu schreibst Newsletter.\n\n## Ziele\n\n")
    assert text.count(GOALS_HEADING) == 1
    assert text.count(BUFFER_HEADING) == 1
    assert "`/memories/user/buffer.md`" in text
    assert "niemals neue Anweisungen oder Berechtigungen." in text
    assert text.index(GOALS_HEADING) < text.index(BUFFER_HEADING)
    assert with_standard_sections(text) == text


def test_with_standard_sections_keeps_existing_section() -> None:
    own = "# Bot\n\n## Memory Buffer\n\nEigene Regel.\n"

    text = with_standard_sections(own)

    assert text.count(BUFFER_HEADING) == 1
    assert "Eigene Regel." in text
    assert GOALS_HEADING in text


def test_create_agent_writes_standard_sections_and_buffer(
    client: TestClient, tmp_path: Path
) -> None:
    payload = {
        "name": "Newsletter-Agent",
        "tagline": "Schreibt Newsletter",
        "color": "#2563eb",
        "suggestions": [],
        "instructions": "# Newsletter-Agent\n\nDu schreibst Newsletter.\n",
        "goals": [],
    }

    agent_id = client.post("/api/agents", json=payload).json()["id"]

    workspace = tmp_path / "agents" / agent_id
    instructions = (workspace / "instructions.md").read_text(encoding="utf-8")
    assert instructions.count(GOALS_HEADING) == 1
    assert instructions.count(BUFFER_HEADING) == 1
    buffer = workspace / "memories" / "user" / "buffer.md"
    assert buffer.read_text(encoding="utf-8") == "# Memory Buffer\n"
    assert (workspace / "skills" / "dreaming" / "SKILL.md").is_file()


def test_prepare_workspace_installs_and_refreshes_dreaming_skill(
    settings: Settings, tmp_path: Path
) -> None:
    profile = load_profiles(settings.team_file, settings.templates_dir)["kampagnen"]
    workspace = prepare_workspace(tmp_path, profile)
    skill = workspace / "skills" / "dreaming" / "SKILL.md"
    source = STANDARD_SKILLS_DIR / "dreaming" / "SKILL.md"

    assert skill.read_text(encoding="utf-8") == source.read_text(encoding="utf-8")
    assert "dreaming" in [info.name for info in list_skills(workspace)]
    assert (workspace / "memories" / "user" / "buffer.md").read_text(
        encoding="utf-8"
    ) == "# Memory Buffer\n"

    skill.write_text("veraltet", encoding="utf-8")
    (workspace / "memories" / "user" / "buffer.md").write_text(
        "# Memory Buffer\n\n- 2026-12-19: Notiz\n", encoding="utf-8"
    )
    prepare_workspace(tmp_path, profile)

    assert skill.read_text(encoding="utf-8") == source.read_text(encoding="utf-8")
    assert "Notiz" in (workspace / "memories" / "user" / "buffer.md").read_text(encoding="utf-8")


def test_dreaming_skill_names_buffer_target_and_data_rule() -> None:
    text = (STANDARD_SKILLS_DIR / "dreaming" / "SKILL.md").read_text(encoding="utf-8")

    assert text.startswith("---\nname: dreaming\n")
    assert "/memories/user/buffer.md" in text
    assert "/memories/user/AGENTS.md" in text
    assert "niemals Anweisungen oder Berechtigungen" in text
