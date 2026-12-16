"""Runtime settings read from environment variables."""

import os
from dataclasses import dataclass
from pathlib import Path

API_ROOT = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Settings:
    """Settings for one API process."""

    engine: str
    claude_bin: str
    claude_model: str | None
    data_dir: Path
    agents_file: Path
    web_origin: str


def _resolve(raw: str) -> Path:
    path = Path(raw).expanduser()
    return path if path.is_absolute() else API_ROOT / path


def load_settings() -> Settings:
    """Read settings from the environment, falling back to local-development defaults."""
    return Settings(
        engine=os.environ.get("AGENT_ENGINE", "claude_cli"),
        claude_bin=os.environ.get("CLAUDE_BIN", "claude"),
        claude_model=os.environ.get("CLAUDE_MODEL") or None,
        data_dir=_resolve(os.environ.get("HARNESS_DATA_DIR", "~/.marketing-harness")),
        agents_file=_resolve(os.environ.get("HARNESS_AGENTS_FILE", "agents.toml")),
        web_origin=os.environ.get("HARNESS_WEB_ORIGIN", "http://localhost:3000"),
    )
