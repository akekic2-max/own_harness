"""Agent templates (Deep Agents folders) and the team members' agents built from them.

A template is a folder in the layout used by the Deep Agents examples:

    <template>/
      AGENTS.md              instructions and memory, always in the system prompt
      agent.json             description, tools, optional model and UI texts
      skills/<name>/SKILL.md workflows loaded on demand
      subagents/<name>/      AGENTS.md + agent.json per subagent
"""

import json
import tomllib
from dataclasses import dataclass
from pathlib import Path
from typing import Any

BASE_PROMPT = """
Du arbeitest in der Marketing-Harness für {owner}. Antworte auf Deutsch, klar und knapp, in
Markdown.
- /AGENTS.md beschreibt deine Rolle; sie ist fest und darf nicht geändert werden.
- /wissen/organization_memory.md enthält verbindliche Unternehmensregeln; sie sind fest und
  haben Vorrang.
- /wissen/dokumente/ ist das Unternehmenswissen. Suche bei Fachfragen zuerst mit grep oder glob
  dort und nenne die Quelle (Dateiname).
- Halte Gelerntes über {owner} kurz in /nutzer/user_memory.md fest (mit edit_file oder write_file).
"""


@dataclass(frozen=True)
class Template:
    """A role folder an agent is created from."""

    key: str
    path: Path
    config: dict[str, Any]

    @property
    def ui(self) -> dict[str, Any]:
        """Return the texts and color the frontend shows for this role."""
        return self.config.get("ui", {})


@dataclass(frozen=True)
class AgentProfile:
    """One team member's agent."""

    id: str
    name: str
    owner: str
    template: Template
    custom: bool = False

    def system_prompt(self) -> str:
        """Return the harness instructions added in front of the agent's own AGENTS.md."""
        return BASE_PROMPT.format(owner=self.owner).strip()


def default_owner(team_file: Path) -> str:
    """Return the owner of the first team.toml agent, used for new agents until there is a login."""
    data = tomllib.loads(team_file.read_text(encoding="utf-8"))
    agents = data.get("agents", [])
    if not agents:
        msg = f"No agents in team file: {team_file}"
        raise ValueError(msg)
    return str(agents[0]["owner"])


def read_agent_json(folder: Path) -> dict[str, Any]:
    """Read a folder's agent.json, or an empty config if it has none."""
    path = folder / "agent.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}


def load_template(templates_dir: Path, key: str) -> Template:
    """Load a template folder by name."""
    path = templates_dir / key
    if not (path / "AGENTS.md").is_file():
        msg = f"Unknown agent template (no AGENTS.md): {path}"
        raise ValueError(msg)
    return Template(key=key, path=path, config=read_agent_json(path))


def load_profiles(team_file: Path, templates_dir: Path) -> dict[str, AgentProfile]:
    """Load the team's agents, keyed by agent id."""
    data = tomllib.loads(team_file.read_text(encoding="utf-8"))
    profiles: dict[str, AgentProfile] = {}
    for entry in data.get("agents", []):
        if entry["id"] in profiles:
            msg = f"Duplicate agent id: {entry['id']}"
            raise ValueError(msg)
        profiles[entry["id"]] = AgentProfile(
            id=entry["id"],
            name=entry["name"],
            owner=entry["owner"],
            template=load_template(templates_dir, entry["template"]),
        )
    return profiles
