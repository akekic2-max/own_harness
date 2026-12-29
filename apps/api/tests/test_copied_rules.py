"""The shared rules stand in one place; bots keep only what belongs to them."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.config import Settings
from harness_api.copied_rules import COPIED_SECTIONS, customised_rules
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from harness_api.profiles import load_profiles
from harness_api.workspace import STANDARD_SKILLS_DIR, list_skills, prepare_workspace
from tests.conftest import ScriptedModel, scripted

URL = "/api/agents/kampagnen/instructions"


@pytest.fixture
def model() -> ScriptedModel:
    return scripted()


@pytest.fixture
def client(settings: Settings, model: ScriptedModel) -> Iterator[TestClient]:
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine)) as test_client:
        yield test_client


def cleaned(settings: Settings, tmp_path: Path, instructions: str) -> str:
    """Return the instructions of an existing bot after the app prepared its folder again."""
    profile = load_profiles(settings.team_file, settings.templates_dir)["kampagnen"]
    path = prepare_workspace(tmp_path, profile) / "instructions.md"
    path.write_text(instructions, encoding="utf-8")
    prepare_workspace(tmp_path, profile)
    return path.read_text(encoding="utf-8")


@pytest.mark.parametrize(("heading", "body"), COPIED_SECTIONS)
def test_unchanged_copy_is_removed(
    settings: Settings, tmp_path: Path, heading: str, body: str
) -> None:
    text = f"# Bot\n\nMeine Rolle.\n\n{heading}\n\n{body}\n\n## Eigenes\n\nBleibt.\n"

    assert cleaned(settings, tmp_path, text) == "# Bot\n\nMeine Rolle.\n\n## Eigenes\n\nBleibt.\n"


def test_customised_section_is_kept(settings: Settings, tmp_path: Path) -> None:
    heading, body = COPIED_SECTIONS[0]
    text = f"# Bot\n\n{heading}\n\n{body}\n\nNur montags.\n"

    assert cleaned(settings, tmp_path, text) == text
    assert customised_rules(text) == ["Ziele"]


def test_other_instructions_stay_untouched(settings: Settings, tmp_path: Path) -> None:
    text = "# Bot\n\n```\n## Ziele im Beispiel\n```\n\n\n"

    assert cleaned(settings, tmp_path, text) == text
    assert customised_rules(text) == []


def test_bot_reads_every_rule_once(client: TestClient, model: ScriptedModel) -> None:
    chat = client.post("/api/agents/kampagnen/chats").json()
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Hallo"})

    prompt = "".join(part["text"] for part in model.prompts[0][0].content_blocks)
    assert client.get(URL).json()["base_rules"] in prompt
    assert prompt.count("nicht mit wissen_melden") == 1
    assert "Verbindliche Unternehmensregeln stehen in" not in prompt
    assert "Deine langfristigen Ziele stehen in" not in prompt


def test_window_shows_shared_rules_and_customised_sections(client: TestClient) -> None:
    before = client.get(URL).json()
    assert "Unternehmensregeln" in before["base_rules"]
    assert before["customised_rules"] == []

    saved = client.put(URL, json={"content": "# Bot\n\n## Memory Buffer\n\nEigene Regel.\n"}).json()
    assert saved["customised_rules"] == ["Memory Buffer"]
    assert client.get(URL).json() == saved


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
