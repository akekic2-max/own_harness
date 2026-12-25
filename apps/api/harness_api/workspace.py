"""Per-agent folders: each team member's agent gets its own copy of its template."""

import re
import shutil
from dataclasses import dataclass
from pathlib import Path

import yaml

from harness_api.goals import migrate_goal_files
from harness_api.knowledge import ensure_bot_memory, ensure_knowledge, migrate_bot_memory
from harness_api.profiles import AgentProfile, read_agent_json
from harness_api.standard_instructions import (
    BUFFER_HEADING,
    GOALS_HEADING,
    KNOWLEDGE_HEADING,
    with_current_sections,
    with_section,
)

MEMORY_HEADER = "# Gelernt\n"
BUFFER_HEADER = "# Memory Buffer\n"
KNOWLEDGE_SECTION_MARKER = ".knowledge_section_added"
# Standard sections added once to existing bots, in this order (heading, marker file).
BACKFILLED_SECTIONS = (
    (KNOWLEDGE_HEADING, KNOWLEDGE_SECTION_MARKER),
    (BUFFER_HEADING, ".buffer_section_added"),
    (GOALS_HEADING, ".goals_section_added"),
)
STANDARD_SKILLS_DIR = Path(__file__).parent / "standard_skills"
# Steht in den Skills, die eine Person aus einem Chat gespeichert hat. Nur diese darf sie löschen.
OWN_SKILL = {"source": "chat"}
LEGACY_MEMORY_HEADING = "## Gedächtnis"
_LEGACY_INSTRUCTION_PREFIXES = ("Hier hältst du", "Ergänze diesen Abschnitt")


@dataclass(frozen=True)
class SkillInfo:
    """What one `SKILL.md` says about itself; `own` skills were saved by the person."""

    name: str
    title: str
    description: str
    path: str
    own: bool


@dataclass(frozen=True)
class SubagentInfo:
    """A subagent defined in `subagents/<name>/`."""

    name: str
    description: str
    instructions: str
    tools: list[str]
    model: str | None


def memory_path(workspace: Path) -> Path:
    """Return the legacy learned-memory file inside a workspace."""
    return workspace / "memories" / "gelernt.md"


def ensure_memory(workspace: Path) -> Path:
    """Create the legacy learned-memory file with its header when it is missing."""
    path = memory_path(workspace)
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        path.write_text(MEMORY_HEADER, encoding="utf-8", newline="\n")
    return path


def prepare_workspace(data_dir: Path, profile: AgentProfile) -> Path:
    """Copy the template into the agent's folder on first use and return the folder.

    Existing files are kept, so what the agent learned survives. Legacy workspaces
    are migrated: `AGENTS.md` role files become `instructions.md` (also for each
    subagent), a `## Gedächtnis` section moves into `memories/gelernt.md`, and a
    missing bot memory is seeded once from the owner's legacy user memory and any
    remaining `memories/gelernt.md`. A custom agent's workspace already exists from
    creation and is never overwritten.
    """
    workspace = data_dir / "agents" / profile.id
    if not workspace.exists() and not profile.custom:
        shutil.copytree(profile.template.path, workspace)
        # A fresh workspace is a new bot: start with an empty memory, never the legacy one.
        ensure_bot_memory(workspace, profile.name)
    if not workspace.exists():
        msg = f"Workspace of custom agent is missing: {workspace}"
        raise FileNotFoundError(msg)
    migrate_instructions_files(workspace)
    migrate_instructions_memory(workspace)
    migrate_bot_memory(data_dir, workspace, profile.owner, profile.name)
    migrate_goal_files(workspace)
    install_standard_skills(workspace)
    ensure_buffer(workspace)
    ensure_knowledge_section(workspace)
    refresh_standard_sections(workspace)
    ensure_knowledge(data_dir)
    return workspace


def install_standard_skills(workspace: Path) -> None:
    """Copy or refresh the centrally maintained skills (e.g. dreaming) into `skills/`."""
    for source in sorted(STANDARD_SKILLS_DIR.glob("*/SKILL.md")):
        target = workspace / "skills" / source.parent.name / "SKILL.md"
        content = source.read_text(encoding="utf-8")
        if target.is_file() and target.read_text(encoding="utf-8") == content:
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8", newline="\n")


def ensure_knowledge_section(workspace: Path) -> None:
    """Add the `## Unternehmenswissen` section to a bot's instructions.md exactly once.

    A marker file remembers that it was added, so a person who later removes or rewrites
    the section keeps their version.
    """
    for heading, marker_name in BACKFILLED_SECTIONS:
        _backfill_section(workspace, heading, marker_name)


def refresh_standard_sections(workspace: Path) -> None:
    """Bring unchanged standard sections in a bot's instructions.md up to date."""
    path = workspace / "instructions.md"
    if not path.is_file():
        return
    current = path.read_text(encoding="utf-8")
    updated = with_current_sections(current)
    if updated != current:
        path.write_text(updated, encoding="utf-8", newline="\n")


def _backfill_section(workspace: Path, heading: str, marker_name: str) -> None:
    """Append one standard section to instructions.md once, remembered by a marker file."""
    path = workspace / "instructions.md"
    marker = workspace / marker_name
    if marker.exists() or not path.is_file():
        return
    current = path.read_text(encoding="utf-8")
    updated = with_section(current, heading)
    if updated.rstrip() != current.rstrip():
        path.write_text(updated, encoding="utf-8", newline="\n")
    marker.write_text("1\n", encoding="utf-8")


def buffer_path(workspace: Path) -> Path:
    """Return the bot's running notes file that dreaming condenses."""
    return workspace / "memories" / "user" / "buffer.md"


def ensure_buffer(workspace: Path) -> Path:
    """Create the memory buffer with its header when it is missing."""
    path = buffer_path(workspace)
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(BUFFER_HEADER, encoding="utf-8", newline="\n")
    return path


def migrate_instructions_files(workspace: Path) -> None:
    """Rename legacy `AGENTS.md` role files to `instructions.md` for the bot and subagents."""
    _rename_instructions(workspace)
    subagents = workspace / "subagents"
    if subagents.is_dir():
        for folder in sorted(path for path in subagents.glob("*") if path.is_dir()):
            _rename_instructions(folder)


def _rename_instructions(folder: Path) -> None:
    """Rename `AGENTS.md` to `instructions.md` unless the target already exists."""
    legacy = folder / "AGENTS.md"
    target = folder / "instructions.md"
    if legacy.is_file() and not target.exists():
        legacy.rename(target)


def migrate_instructions_memory(workspace: Path) -> None:
    """Move a legacy `## Gedächtnis` section from instructions.md into `memories/gelernt.md`."""
    instructions = workspace / "instructions.md"
    if not instructions.is_file():
        return
    lines = instructions.read_text(encoding="utf-8").splitlines()
    start = next((i for i, line in enumerate(lines) if line.strip() == LEGACY_MEMORY_HEADING), None)
    if start is None:
        return
    end = next((i for i in range(start + 1, len(lines)) if lines[i].startswith("## ")), len(lines))
    learned = [
        line
        for line in lines[start + 1 : end]
        if line.strip() and not line.lstrip().startswith(_LEGACY_INSTRUCTION_PREFIXES)
    ]
    if learned:
        memory = ensure_memory(workspace)
        current = memory.read_text(encoding="utf-8")
        if current and not current.endswith("\n"):
            current += "\n"
        separator = "\n" if current.strip() and not current.endswith("\n\n") else ""
        memory.write_text(
            current + separator + "\n".join(learned) + "\n", encoding="utf-8", newline="\n"
        )
    remaining = lines[:start] + lines[end:]
    instructions.write_text(
        "\n".join(remaining).rstrip("\n") + "\n", encoding="utf-8", newline="\n"
    )


def list_skills(workspace: Path) -> list[SkillInfo]:
    """Read the frontmatter of every `skills/<name>/SKILL.md`."""
    skills = []
    for path in sorted(workspace.glob("skills/*/SKILL.md")):
        meta = _frontmatter(path)
        name = str(meta.get("name", path.parent.name))
        heading = re.search(r"^# (.+)$", path.read_text(encoding="utf-8"), flags=re.MULTILINE)
        skills.append(
            SkillInfo(
                name=name,
                title=heading.group(1).strip() if heading else name,
                description=" ".join(str(meta.get("description", "")).split()),
                path="/" + path.relative_to(workspace).as_posix(),
                own=meta.get("metadata") == OWN_SKILL,
            )
        )
    return skills


def list_subagents(workspace: Path) -> list[SubagentInfo]:
    """Read every `subagents/<name>/` folder."""
    subagents = []
    for folder in sorted(p for p in (workspace / "subagents").glob("*") if p.is_dir()):
        config = read_agent_json(folder)
        subagents.append(
            SubagentInfo(
                name=folder.name,
                description=config.get("description", ""),
                instructions=(folder / "instructions.md").read_text(encoding="utf-8"),
                tools=list(config.get("tools", [])),
                model=config.get("model_id"),
            )
        )
    return subagents


# Der Kopf einer SKILL.md zwischen den „---“-Zeilen, mit Name und Beschreibung.
def _frontmatter(path: Path) -> dict[str, object]:
    text = path.read_text(encoding="utf-8")
    if not text.startswith("---"):
        return {}
    block = text.split("---", 2)[1]
    data = yaml.safe_load(block)
    return data if isinstance(data, dict) else {}
