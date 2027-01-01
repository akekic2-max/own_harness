"""Custom agents stored under the data directory alongside the team.toml agents.

Each custom agent is one record in `<data_dir>/custom_agents.json`; its workspace
`<data_dir>/agents/<id>/` is created at creation time with `instructions.md`,
`agent.json`, an empty `skills/` folder, the bot memory and any requested goals.
"""

import json
import re
import secrets
import shutil
import unicodedata
from collections.abc import Iterator, Mapping
from dataclasses import asdict, dataclass, replace
from datetime import UTC, datetime
from pathlib import Path

from harness_api.knowledge import ensure_bot_memory
from harness_api.people import UNNAMED, People
from harness_api.profiles import AgentProfile, Template, load_profiles
from harness_api.workspace import prepare_workspace

CUSTOM_AGENTS_FILE = "custom_agents.json"
DELETED_TEAM_AGENTS_FILE = "deleted_team_agents.json"
CUSTOM_TEMPLATE_KEY = "custom"
FALLBACK_COLOR = "#525252"


@dataclass(frozen=True)
class CustomAgent:
    """One user-created agent as persisted in custom_agents.json."""

    id: str
    name: str
    owner: str
    label: str
    tagline: str
    color: str
    created_at: str
    tagline_en: str = ""


def _slug(value: str, fallback: str) -> str:
    """Turn arbitrary text into a lowercase ASCII slug with a fallback."""
    normalized = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "-", normalized.lower()).strip("-")
    return slug[:40].strip("-") or fallback


def custom_label(name: str) -> str:
    """Return a short sidebar label: the name without a trailing "Agent"."""
    label = re.sub(r"[\s\-]*agent$", "", name, flags=re.IGNORECASE).strip(" -")
    return label or name


def load_custom_agents(data_dir: Path) -> list[CustomAgent]:
    """Read the custom agents file; a missing or unreadable file is an empty list."""
    path = data_dir / CUSTOM_AGENTS_FILE
    if not path.is_file():
        return []
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    if not isinstance(raw, list):
        return []
    agents: list[CustomAgent] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        try:
            agent_id = str(item["id"])
            name = str(item["name"])
            owner = str(item["owner"])
            tagline = str(item.get("tagline", ""))
            color = str(item.get("color", FALLBACK_COLOR))
            created_at = str(item.get("created_at", ""))
        except KeyError:
            continue
        agents.append(
            CustomAgent(
                id=agent_id,
                name=name,
                owner=owner,
                label=str(item.get("label") or custom_label(name)),
                tagline=tagline,
                color=color,
                created_at=created_at,
                tagline_en=str(item.get("tagline_en") or ""),
            )
        )
    return agents


# Bis Ende 2026 fragte die Einrichtung auf dem eigenen Gerät nicht nach dem Namen. Wer dort schon
# eigene Bots hat, soll seinen Namen behalten. Er steht noch bei diesen Bots.
def earlier_owner(data_dir: Path, people: People) -> str | None:
    """Return the name the admin's own bots were created under, if there is one."""
    names = (
        agent.owner for agent in load_custom_agents(data_dir) if people.bot_owner(agent.id).is_host
    )
    return next((name for name in names if name not in ("", UNNAMED)), None)


def save_custom_agents(data_dir: Path, agents: list[CustomAgent]) -> None:
    """Write the custom agents file."""
    path = data_dir / CUSTOM_AGENTS_FILE
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps([asdict(agent) for agent in agents], ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )


def custom_profile(agent: CustomAgent, data_dir: Path) -> AgentProfile:
    """Build the profile of a custom agent from its stored record."""
    workspace = data_dir / "agents" / agent.id
    ui: dict[str, object] = {
        "label": agent.label,
        "tagline": agent.tagline,
        "color": agent.color,
    }
    if agent.tagline_en:
        ui["en"] = {
            "label": agent.label,
            "tagline": agent.tagline_en,
        }
    config: dict[str, object] = {
        "name": agent.name,
        "description": agent.tagline,
        "tools": [],
        "ui": ui,
    }
    template = Template(key=CUSTOM_TEMPLATE_KEY, path=workspace, config=config)
    return AgentProfile(
        id=agent.id, name=agent.name, owner=agent.owner, template=template, custom=True
    )


def add_custom_agent(
    data_dir: Path,
    owner: str,
    *,
    name: str,
    tagline: str,
    color: str,
    instructions: str,
    tagline_en: str = "",
) -> AgentProfile:
    """Create a custom agent workspace and record, returning its profile."""
    custom = load_custom_agents(data_dir)
    taken = {agent.id for agent in custom}
    slug = _slug(name, "agent")
    agent_id = ""
    while not agent_id:
        candidate = f"{slug}-{secrets.token_hex(2)}"
        if candidate not in taken and not (data_dir / "agents" / candidate).exists():
            agent_id = candidate
    record = CustomAgent(
        id=agent_id,
        name=name,
        owner=owner,
        label=custom_label(name),
        tagline=tagline,
        color=color,
        created_at=datetime.now(UTC).isoformat(),
        tagline_en=tagline_en,
    )
    workspace = data_dir / "agents" / agent_id
    workspace.mkdir(parents=True, exist_ok=True)
    (workspace / "instructions.md").write_text(
        instructions.rstrip() + "\n", encoding="utf-8", newline="\n"
    )
    profile = custom_profile(record, data_dir)
    (workspace / "agent.json").write_text(
        json.dumps(profile.template.config, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    (workspace / "skills").mkdir(exist_ok=True)
    # A new bot starts with an empty memory, never the owner's legacy shared memory.
    ensure_bot_memory(workspace, name)
    save_custom_agents(data_dir, [*custom, record])
    prepare_workspace(data_dir, profile)
    return profile


# Die mitgelieferten Bots stehen in team.toml, und die kommt mit jedem Update neu. Deshalb merkt
# sich der Datenordner, welche davon gelöscht sind. Sonst wären sie nach dem Update wieder da.
def load_deleted_team_agents(data_dir: Path) -> set[str]:
    """Return the ids of the team.toml agents that were deleted."""
    path = data_dir / DELETED_TEAM_AGENTS_FILE
    return set(json.loads(path.read_text(encoding="utf-8"))) if path.is_file() else set()


def save_deleted_team_agents(data_dir: Path, agent_ids: set[str]) -> None:
    """Write the ids of the deleted team.toml agents."""
    path = data_dir / DELETED_TEAM_AGENTS_FILE
    path.write_text(json.dumps(sorted(agent_ids)) + "\n", encoding="utf-8", newline="\n")


def save_custom_agent_tagline(data_dir: Path, agent_id: str, *, tagline: str) -> bool:
    """Store a new tagline; return False when this is no custom agent.

    The English one is dropped, so that it gets translated from the new text again.
    """
    return _change_custom_agent(data_dir, agent_id, tagline=tagline, tagline_en="")


def save_custom_agent_ui_translation(data_dir: Path, agent_id: str, *, tagline_en: str) -> bool:
    """Store one custom agent's English tagline; return False when the agent is unknown."""
    return _change_custom_agent(data_dir, agent_id, tagline_en=tagline_en)


def _change_custom_agent(data_dir: Path, agent_id: str, **changes: str) -> bool:
    """Write these fields of one custom agent; return False when the agent is unknown."""
    custom = load_custom_agents(data_dir)
    updated: list[CustomAgent] = []
    found = False
    for agent in custom:
        if agent.id == agent_id:
            updated.append(replace(agent, **changes))
            found = True
        else:
            updated.append(agent)
    if not found:
        return False
    save_custom_agents(data_dir, updated)
    return True


class ProfileRegistry(Mapping[str, AgentProfile]):
    """Team profiles plus custom agents; call `reload` after creating one."""

    def __init__(self, team_file: Path, templates_dir: Path, data_dir: Path) -> None:
        """Load the team.toml agents that were not deleted, and the custom agents."""
        self.team_file = team_file
        self.templates_dir = templates_dir
        self.data_dir = data_dir
        self._profiles: dict[str, AgentProfile] = {}
        self.reload()

    def reload(self) -> None:
        """Re-read team.toml and custom_agents.json."""
        profiles = load_profiles(self.team_file, self.templates_dir)
        for agent_id in load_deleted_team_agents(self.data_dir):
            profiles.pop(agent_id, None)
        for agent in load_custom_agents(self.data_dir):
            profiles[agent.id] = custom_profile(agent, self.data_dir)
        self._profiles = profiles

    # Der Ordner geht zuletzt. Solange der Bot noch bekannt ist, legt ihn jeder Zugriff neu an.
    def remove(self, profile: AgentProfile) -> None:
        """Delete an agent's record and workspace, for custom and team.toml agents alike."""
        if profile.custom:
            custom = load_custom_agents(self.data_dir)
            save_custom_agents(self.data_dir, [item for item in custom if item.id != profile.id])
        else:
            deleted = load_deleted_team_agents(self.data_dir)
            save_deleted_team_agents(self.data_dir, deleted | {profile.id})
        self.reload()
        shutil.rmtree(self.data_dir / "agents" / profile.id, ignore_errors=True)

    def __getitem__(self, agent_id: str) -> AgentProfile:
        """Return the profile for one agent id."""
        return self._profiles[agent_id]

    def __iter__(self) -> Iterator[str]:
        """Iterate over all agent ids."""
        return iter(self._profiles)

    def __len__(self) -> int:
        """Return how many profiles are loaded."""
        return len(self._profiles)
