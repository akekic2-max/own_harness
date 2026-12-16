"""Agent profiles (one per team member) and the role templates they are built from."""

import tomllib
from dataclasses import dataclass
from pathlib import Path

TEMPLATES_DIR = Path(__file__).parent / "templates"

BASE_PROMPT = """
Du arbeitest in der Marketing-Harness für {owner}. Antworte auf Deutsch, klar und knapp,
in Markdown. In deinem Arbeitsordner liegt die Datei CLAUDE.md mit deinen Notizen.
Wenn du etwas Wichtiges über die Arbeitsweise, Marke oder Vorlieben deines Menschen lernst,
ergänze es dort kurz, damit du es beim nächsten Mal weißt.
"""


@dataclass(frozen=True)
class Template:
    """A role an agent can take, such as campaigns or competitor analysis."""

    key: str
    label: str
    tagline: str
    color: str
    suggestions: tuple[str, ...]
    role: str


@dataclass(frozen=True)
class AgentProfile:
    """One team member's agent."""

    id: str
    name: str
    owner: str
    template: Template

    def system_prompt(self) -> str:
        """Return the role prompt that is appended to the engine's default system prompt."""
        return BASE_PROMPT.format(owner=self.owner).strip() + "\n\n" + self.template.role.strip()


def load_template(key: str) -> Template:
    """Load a role template by its file name."""
    path = TEMPLATES_DIR / f"{key}.toml"
    if not path.is_file():
        msg = f"Unknown agent template: {key}"
        raise ValueError(msg)
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    return Template(
        key=key,
        label=data["label"],
        tagline=data["tagline"],
        color=data["color"],
        suggestions=tuple(data["suggestions"]),
        role=data["role"],
    )


def load_profiles(path: Path) -> dict[str, AgentProfile]:
    """Load all agent profiles from a TOML file, keyed by agent id."""
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    profiles: dict[str, AgentProfile] = {}
    for entry in data.get("agents", []):
        if entry["id"] in profiles:
            msg = f"Duplicate agent id: {entry['id']}"
            raise ValueError(msg)
        profiles[entry["id"]] = AgentProfile(
            id=entry["id"],
            name=entry["name"],
            owner=entry["owner"],
            template=load_template(entry["template"]),
        )
    return profiles
