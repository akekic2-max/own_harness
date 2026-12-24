"""Runtime settings read from environment variables."""

import os
import re
from dataclasses import dataclass, field
from pathlib import Path

API_ROOT = Path(__file__).resolve().parent.parent

DEFAULT_BASE_URL = "https://opencode.ai/inference/go/openai/v1"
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
# Adresse der Oberfläche in der Desktop-Anwendung (apps/desktop/src/main.js).
DESKTOP_ORIGIN = "http://localhost:47820"
_TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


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
    builder_model: str = DEFAULT_BUILDER_MODEL
    dreaming_time: str = DEFAULT_DREAMING_TIME
    curator_time: str = DEFAULT_CURATOR_TIME
    heartbeat_time: str = DEFAULT_HEARTBEAT_TIME
    routine_interval: float = DEFAULT_ROUTINE_INTERVAL
    routines_enabled: bool = True


def _resolve(raw: str) -> Path:
    path = Path(raw).expanduser()
    return path if path.is_absolute() else API_ROOT / path


def _dreaming_time(raw: str | None) -> str:
    """Return a valid HH:MM dreaming time from the environment, or the default."""
    value = (raw or "").strip()
    return value if _TIME_RE.fullmatch(value) else DEFAULT_DREAMING_TIME


def _curator_time(raw: str | None) -> str:
    """Return a valid HH:MM curator time from the environment, or the default."""
    value = (raw or "").strip()
    return value if _TIME_RE.fullmatch(value) else DEFAULT_CURATOR_TIME


def _heartbeat_time(raw: str | None) -> str:
    """Return a valid HH:MM heartbeat time from the environment, or the default."""
    value = (raw or "").strip()
    return value if _TIME_RE.fullmatch(value) else DEFAULT_HEARTBEAT_TIME


def _routine_interval(raw: str | None) -> float:
    """Return a positive routine interval in seconds from the environment, or the default."""
    try:
        value = float(raw) if raw else DEFAULT_ROUTINE_INTERVAL
    except ValueError:
        return DEFAULT_ROUTINE_INTERVAL
    return value if value > 0 else DEFAULT_ROUTINE_INTERVAL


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
        builder_model=env("HARNESS_BUILDER_MODEL") or DEFAULT_BUILDER_MODEL,
        dreaming_time=_dreaming_time(env("HARNESS_DREAMING_TIME")),
        curator_time=_curator_time(env("HARNESS_CURATOR_TIME")),
        heartbeat_time=_heartbeat_time(env("HARNESS_HEARTBEAT_TIME")),
        routine_interval=_routine_interval(env("HARNESS_ROUTINE_INTERVAL")),
        routines_enabled=_routines_enabled(env("HARNESS_ROUTINES")),
    )
