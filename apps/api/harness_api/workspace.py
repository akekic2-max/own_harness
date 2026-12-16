"""Per-agent folders: each team member's agent gets its own copy of its template."""

import shutil
from dataclasses import dataclass
from pathlib import Path

import yaml

from harness_api.profiles import AgentProfile, read_agent_json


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


def prepare_workspace(data_dir: Path, profile: AgentProfile) -> Path:
    """Copy the template into the agent's folder on first use and return the folder.

    Existing files are kept, so what the agent learned in its AGENTS.md survives.
    """
    workspace = data_dir / "agents" / profile.id
    if not workspace.exists():
        shutil.copytree(profile.template.path, workspace)
    return workspace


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
