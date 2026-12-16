"""The AI providers a person can pick in the settings, with their sign-in state and models.

Each provider is driven through its own official CLI. Sign-in happens in that CLI; the
harness only checks whether it is signed in and which models it offers.
"""

import json
import re
import time
from dataclasses import asdict, dataclass, field

from harness_api.config import Settings
from harness_api.engine.cli import resolve_command, run_quick

CACHE_SECONDS = 60.0
# Aliases from https://code.claude.com/docs/en/model-config; the CLI resolves them itself.
CLAUDE_MODELS = [("opus", "Opus"), ("sonnet", "Sonnet"), ("haiku", "Haiku"), ("fable", "Fable")]
OPENCODE_PROVIDER = "opencode-go"
ANSI = re.compile(r"\x1b\[[0-9;]*m")


@dataclass(frozen=True)
class Model:
    """One model a provider offers."""

    id: str
    label: str


@dataclass
class ProviderInfo:
    """What the settings page shows about one provider."""

    key: str
    label: str
    description: str
    status: str = "missing"  # ready | login | missing
    hint: str = ""
    models: list[Model] = field(default_factory=list)

    def public(self) -> dict[str, object]:
        """Return the JSON shape for the frontend."""
        return asdict(self)


@dataclass(frozen=True)
class ProviderSpec:
    """Static description of a provider."""

    key: str
    label: str
    description: str
    install_hint: str
    login_hint: str


SPECS = {
    "claude": ProviderSpec(
        "claude",
        "Claude",
        "Über dein Claude-Abo mit der Claude-Code-CLI",
        "Claude Code installieren: https://code.claude.com",
        "Im Terminal `claude` starten und mit /login anmelden.",
    ),
    "codex": ProviderSpec(
        "codex",
        "ChatGPT",
        "Über dein ChatGPT-Abo mit der Codex-CLI",
        "Codex installieren: `npm install -g @openai/codex`",
        "Im Terminal `codex login` ausführen und mit ChatGPT anmelden.",
    ),
    "opencode": ProviderSpec(
        "opencode",
        "OpenCode Go",
        "Offene Modelle über dein OpenCode-Go-Abo",
        "OpenCode installieren: `npm install -g opencode-ai`",
        "Im Terminal `opencode auth login` ausführen und OpenCode Go verbinden.",
    ),
}


class Providers:
    """Check the providers' CLIs, caching the results for a minute."""

    def __init__(self, settings: Settings) -> None:
        """Remember which executables to call."""
        self.binaries = {
            "claude": settings.claude_bin,
            "codex": settings.codex_bin,
            "opencode": settings.opencode_bin,
        }
        self._cache: tuple[float, list[ProviderInfo]] | None = None

    async def check_all(self, refresh: bool = False) -> list[ProviderInfo]:
        """Return all providers with their current state."""
        if self._cache and not refresh and time.monotonic() - self._cache[0] < CACHE_SECONDS:
            return self._cache[1]
        result = [await self._check(spec) for spec in SPECS.values()]
        self._cache = (time.monotonic(), result)
        return result

    async def default_model(self, key: str) -> str | None:
        """Return the model used when the person picked "Standard".

        Claude's CLI picks a sensible default itself. Codex and OpenCode would fall back to
        whatever the person's own config names, which may not be in their plan, so the first
        model the CLI lists is used instead.
        """
        if key not in ("codex", "opencode"):
            return None
        for info in await self.check_all():
            if info.key == key and info.models:
                return info.models[0].id
        return None

    async def _check(self, spec: ProviderSpec) -> ProviderInfo:
        info = ProviderInfo(spec.key, spec.label, spec.description)
        command = resolve_command(self.binaries[spec.key])
        if command is None:
            info.hint = spec.install_hint
            return info
        checks = {"claude": _claude, "codex": _codex, "opencode": _opencode}
        signed_in, info.models = await checks[spec.key](command)
        info.status = "ready" if signed_in else "login"
        info.hint = "" if signed_in else spec.login_hint
        return info


async def _claude(command: list[str]) -> tuple[bool, list[Model]]:
    code, out = await run_quick([*command, "auth", "status"])
    try:
        signed_in = bool(json.loads(out).get("loggedIn"))
    except (json.JSONDecodeError, AttributeError):
        signed_in = code == 0
    return signed_in, [Model(model_id, label) for model_id, label in CLAUDE_MODELS]


async def _codex(command: list[str]) -> tuple[bool, list[Model]]:
    code, _ = await run_quick([*command, "login", "status"])
    _, out = await run_quick([*command, "debug", "models"])
    return code == 0, codex_models(out)


def codex_models(raw: str) -> list[Model]:
    """Parse `codex debug models` into the models shown in Codex's own picker."""
    try:
        entries = json.loads(raw[raw.index("{") :]).get("models", [])
    except (ValueError, AttributeError):
        return []
    listed = [m for m in entries if m.get("visibility") == "list" and m.get("slug")]
    listed.sort(key=lambda m: m.get("priority", 999))
    return [Model(m["slug"], m.get("display_name") or m["slug"]) for m in listed]


async def _opencode(command: list[str]) -> tuple[bool, list[Model]]:
    _, out = await run_quick([*command, "models", OPENCODE_PROVIDER], timeout=40.0)
    models = opencode_models(out)
    return bool(models), models


def opencode_models(raw: str) -> list[Model]:
    """Parse `opencode models opencode-go` (one `provider/model` per line)."""
    prefix = f"{OPENCODE_PROVIDER}/"
    lines = (ANSI.sub("", line).strip() for line in raw.splitlines())
    return [Model(line, line.removeprefix(prefix)) for line in lines if line.startswith(prefix)]
