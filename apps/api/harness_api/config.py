"""Runtime settings read from environment variables."""

import os
from dataclasses import dataclass
from pathlib import Path

API_ROOT = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Settings:
    """Settings for one API process."""

    engine: str
    agent_model: str
    claude_bin: str
    claude_model: str | None
    codex_bin: str
    opencode_bin: str
    data_dir: Path
    team_file: Path
    templates_dir: Path
    catalog_file: Path
    web_origin: str
    public_url: str


def _resolve(raw: str) -> Path:
    path = Path(raw).expanduser()
    return path if path.is_absolute() else API_ROOT / path


def load_settings() -> Settings:
    """Read settings from the environment, falling back to local-development defaults."""
    env = os.environ.get
    return Settings(
        engine=env("AGENT_ENGINE", "claude_cli"),
        agent_model=env("AGENT_MODEL", "anthropic:claude-sonnet-5-5"),
        claude_bin=env("CLAUDE_BIN", "claude"),
        claude_model=env("CLAUDE_MODEL") or None,
        codex_bin=env("CODEX_BIN", "codex"),
        opencode_bin=env("OPENCODE_BIN", "opencode"),
        data_dir=_resolve(env("HARNESS_DATA_DIR", "~/.marketing-harness")),
        team_file=_resolve(env("HARNESS_TEAM_FILE", "team.toml")),
        templates_dir=_resolve(env("HARNESS_TEMPLATES_DIR", "agents")),
        catalog_file=_resolve(env("HARNESS_CATALOG_FILE", "mcp_catalog.json")),
        web_origin=env("HARNESS_WEB_ORIGIN", "http://localhost:3000"),
        public_url=env("HARNESS_PUBLIC_URL") or f"http://localhost:{env('HARNESS_PORT', '8000')}",
    )
