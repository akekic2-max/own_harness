"""Every bot has the current dreaming skill."""

from pathlib import Path

from harness_api.config import Settings
from harness_api.profiles import load_profiles
from harness_api.workspace import STANDARD_SKILLS_DIR, list_skills, prepare_workspace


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
