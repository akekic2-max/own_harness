"""Runtime settings read from environment variables."""

import os
from dataclasses import dataclass, field
from pathlib import Path

API_ROOT = Path(__file__).resolve().parent.parent

DEFAULT_BASE_URL = "https://opencode.ai/inference/go/openai/v1"
# Native chat-completions model on OpenCode Go with zero data retention; DeepSeek models need the
# non-default "Global" region in the OpenCode workspace, so they are not the default.
DEFAULT_AGENT_MODEL = "glm-5.3-flash"
# Model that asks follow-up questions and drafts AGENTS.md for new agents.
DEFAULT_BUILDER_MODEL = "deepseek-v4.1-flash"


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
    public_url: str
    builder_model: str = DEFAULT_BUILDER_MODEL


def _resolve(raw: str) -> Path:
    path = Path(raw).expanduser()
    return path if path.is_absolute() else API_ROOT / path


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
        public_url=env("HARNESS_PUBLIC_URL")
        or f"http://localhost:{env('HARNESS_PORT', '8000')}",
        builder_model=env("HARNESS_BUILDER_MODEL") or DEFAULT_BUILDER_MODEL,
    )
