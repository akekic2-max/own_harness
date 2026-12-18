"""Per-agent folders: each team member's agent gets its own copy of its template."""

import shutil
from dataclasses import dataclass
from pathlib import Path

import yaml

from harness_api.knowledge import ensure_knowledge, migrate_legacy_memory
from harness_api.profiles import AgentProfile, read_agent_json

MEMORY_HEADER = "# Gelernt\n"
LEGACY_MEMORY_HEADING = "## Gedächtnis"
_LEGACY_INSTRUCTION_PREFIXES = ("Hier hältst du", "Ergänze diesen Abschnitt")


@dataclass(frozen=True)
class SkillInfo:
    """Name, description and path of one skill."""

    name: str
    description: str
    path: str


@dataclass(frozen=True)
class SubagentInfo:
    """A subagent defined in `subagents/<name>/`."""

    name: str
    description: str
    instructions: str
    tools: list[str]
    model: str | None


def memory_path(workspace: Path) -> Path:
    """Return the agent's learned-memory file inside its workspace."""
    return workspace / "memories" / "gelernt.md"


def ensure_memory(workspace: Path) -> Path:
    """Create the learned-memory file with its header when it is missing."""
    path = memory_path(workspace)
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        path.write_text(MEMORY_HEADER, encoding="utf-8", newline="\n")
    return path


def prepare_workspace(data_dir: Path, profile: AgentProfile) -> Path:
    """Copy the template into the agent's folder on first use and return the folder.

    Existing files are kept, so what the agent learned survives. Legacy workspaces
    whose AGENTS.md still holds a `## Gedächtnis` section are migrated into the
    old memory file and then into the owner's user memory; any remaining legacy
    `memories/gelernt.md` is moved there once as well. A custom agent's workspace
    already exists from creation and is never overwritten.
    """
    workspace = data_dir / "agents" / profile.id
    if not workspace.exists() and not profile.custom:
        shutil.copytree(profile.template.path, workspace)
    if not workspace.exists():
        msg = f"Workspace of custom agent is missing: {workspace}"
        raise FileNotFoundError(msg)
    migrate_instructions_memory(workspace)
    migrate_legacy_memory(data_dir, profile.owner, workspace)
    ensure_knowledge(data_dir, profile.owner)
    return workspace


def migrate_instructions_memory(workspace: Path) -> None:
    """Move a legacy `## Gedächtnis` section from AGENTS.md into `memories/gelernt.md`."""
    instructions = workspace / "AGENTS.md"
    if not instructions.is_file():
        return
    lines = instructions.read_text(encoding="utf-8").splitlines()
    start = next(
        (i for i, line in enumerate(lines) if line.strip() == LEGACY_MEMORY_HEADING), None
    )
    if start is None:
        return
    end = next(
        (i for i in range(start + 1, len(lines)) if lines[i].startswith("## ")), len(lines)
    )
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
        skills.append(
            SkillInfo(
                name=str(meta.get("name", path.parent.name)),
                description=" ".join(str(meta.get("description", "")).split()),
                path="/" + path.relative_to(workspace).as_posix(),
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
                instructions=(folder / "AGENTS.md").read_text(encoding="utf-8"),
                tools=list(config.get("tools", [])),
                model=config.get("model_id"),
            )
        )
    return subagents


def _frontmatter(path: Path) -> dict[str, object]:
    text = path.read_text(encoding="utf-8")
    if not text.startswith("---"):
        return {}
    block = text.split("---", 2)[1]
    data = yaml.safe_load(block)
    return data if isinstance(data, dict) else {}
