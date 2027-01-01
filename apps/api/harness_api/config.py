"""Runtime settings read from environment variables."""

import os
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit

from harness_api.berlin_time import parse_time

API_ROOT = Path(__file__).resolve().parent.parent

DEFAULT_BASE_URL = "https://opencode.ai/inference/go/openai/v1"
OPENAI_URL = "https://api.openai.com/v1"
OPENAI_AUTH_URL = "https://auth.openai.com"
OPENCODE_CONSOLE_URL = "https://opencode.ai/inference/openai/v1"
# Native chat-completions model on OpenCode Go with zero data retention; DeepSeek models need the
# non-default "Global" region in the OpenCode workspace, so they are not the default.
DEFAULT_AGENT_MODEL = "glm-5.3-flash"
# Model that asks follow-up questions and drafts AGENTS.md for new agents.
DEFAULT_BUILDER_MODEL = "deepseek-v4.1-flash"
DEFAULT_DREAMING_TIME = "03:00"
DEFAULT_CURATOR_TIME = "04:00"
DEFAULT_HEARTBEAT_TIME = "08:00"
DEFAULT_ROUTINE_INTERVAL = 30.0
# So oft darf ein Bot am Tag und je Ziel von selbst anfangen, zusätzlich zum täglichen Lauf.
DEFAULT_GOAL_RUNS_PER_DAY = 4


@dataclass(frozen=True)
class Settings:
    """Settings for one API process."""

    agent_model: str
    api_key: str | None = field(repr=False)
    base_url: str
    data_dir: Path
    team_file: Path
    templates_dir: Path
    catalog_file: Path
    web_origin: str
    access_code: str | None = field(default=None, repr=False)
    admin_name: str | None = None
    # Auf einem Server die Adresse für Handys, siehe phone.py.
    phone_url: str | None = None
    port: int = 8000
    builder_model: str = DEFAULT_BUILDER_MODEL
    dreaming_time: str = DEFAULT_DREAMING_TIME
    curator_time: str = DEFAULT_CURATOR_TIME
    heartbeat_time: str = DEFAULT_HEARTBEAT_TIME
    routine_interval: float = DEFAULT_ROUTINE_INTERVAL
    routines_enabled: bool = True
    goal_runs_per_day: int = DEFAULT_GOAL_RUNS_PER_DAY
    openai_url: str = OPENAI_URL
    openai_auth_url: str = OPENAI_AUTH_URL

    @property
    def web_port(self) -> int:
        """Return the port the interface uses on this device."""
        parts = urlsplit(self.web_origin)
        return parts.port or (443 if parts.scheme == "https" else 80)


# Pfade ohne Laufwerk oder „/“ am Anfang gelten ab dem Ordner apps/api, egal von wo man startet.
def _resolve(raw: str) -> Path:
    path = Path(raw).expanduser()
    return path if path.is_absolute() else API_ROOT / path


# Eine ungültige Uhrzeit soll den Start nicht verhindern, dann gilt der Standard.
def _time_or_default(raw: str | None, default: str) -> str:
    """Return a valid HH:MM time from the environment, or the default."""
    value = (raw or "").strip()
    return value if parse_time(value) else default


def _routine_interval(raw: str | None) -> float:
    """Return a positive routine interval in seconds from the environment, or the default."""
    try:
        value = float(raw) if raw else DEFAULT_ROUTINE_INTERVAL
    except ValueError:
        return DEFAULT_ROUTINE_INTERVAL
    return value if value > 0 else DEFAULT_ROUTINE_INTERVAL


def _goal_runs_per_day(raw: str | None) -> int:
    """Return how often a bot may start by itself per goal; 0 turns it off."""
    text = (raw or "").strip()
    return int(text) if text.isdecimal() else DEFAULT_GOAL_RUNS_PER_DAY


def _routines_enabled(raw: str | None) -> bool:
    """Return whether routines are enabled; `0`, `false`, `off` and `no` turn them off."""
    if not raw or not raw.strip():
        return True
    return raw.strip().lower() not in ("0", "false", "off", "no")


def load_settings() -> Settings:
    """Read settings from the environment, falling back to local-development defaults."""
    env = os.environ.get
    base_url = (env("OPENCODE_BASE_URL") or DEFAULT_BASE_URL).rstrip("/")
    return Settings(
        agent_model=env("AGENT_MODEL") or DEFAULT_AGENT_MODEL,
        api_key=env("OPENCODE_API_KEY") or None,
        base_url=base_url,
        data_dir=_resolve(env("HARNESS_DATA_DIR", "~/.marketing-harness")),
        team_file=_resolve(env("HARNESS_TEAM_FILE", "team.toml")),
        templates_dir=_resolve(env("HARNESS_TEMPLATES_DIR", "agents")),
        catalog_file=_resolve(env("HARNESS_CATALOG_FILE", "mcp_catalog.json")),
        web_origin=env("HARNESS_WEB_ORIGIN", "http://localhost:3000"),
        access_code=env("HARNESS_ACCESS_CODE") or None,
        admin_name=env("HARNESS_ADMIN_NAME") or None,
        phone_url=env("HARNESS_PHONE_URL") or None,
        port=int(env("HARNESS_PORT") or 8000),
        builder_model=env("HARNESS_BUILDER_MODEL") or DEFAULT_BUILDER_MODEL,
        dreaming_time=_time_or_default(env("HARNESS_DREAMING_TIME"), DEFAULT_DREAMING_TIME),
        curator_time=_time_or_default(env("HARNESS_CURATOR_TIME"), DEFAULT_CURATOR_TIME),
        heartbeat_time=_time_or_default(env("HARNESS_HEARTBEAT_TIME"), DEFAULT_HEARTBEAT_TIME),
        routine_interval=_routine_interval(env("HARNESS_ROUTINE_INTERVAL")),
        routines_enabled=_routines_enabled(env("HARNESS_ROUTINES")),
        goal_runs_per_day=_goal_runs_per_day(env("HARNESS_GOAL_RUNS_PER_DAY")),
        # Nur die Tests der Oberfläche ändern das, sie stellen OpenAI nach.
        openai_url=env("HARNESS_OPENAI_URL") or OPENAI_URL,
        openai_auth_url=env("HARNESS_OPENAI_AUTH_URL") or OPENAI_AUTH_URL,
    )
