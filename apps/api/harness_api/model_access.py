"""API keys and the default model, saved by the onboarding on the agent's machine."""

import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from harness_api.config import Settings

OPENCODE = "opencode"
ANTHROPIC = "anthropic"
GEMINI = "gemini"
OPENAI = "openai"
# Hier zählt ein Abo statt eines Schlüssels.
CLAUDE_CODE = "claude-code"
CHATGPT = "chatgpt"
PLANS = (CHATGPT, CLAUDE_CODE)


@dataclass(frozen=True)
class ModelRef:
    """One model of one provider."""

    provider: str
    model: str


# Zugangsdaten liegen in einer eigenen Datei, die nur der Besitzer lesen darf. Sie wird bei jedem
# Zugriff gelesen, damit ein neuer Schlüssel sofort und ohne Neustart gilt.
class ModelAccess:
    """Read and write the provider keys and the default model."""

    def __init__(self, settings: Settings) -> None:
        """Use the data folder of these settings; the .env key stays valid for OpenCode."""
        self.settings = settings
        self.path = settings.data_dir / "providers.json"

    def key(self, provider: str) -> str | None:
        """Return the saved key; OpenCode falls back to OPENCODE_API_KEY."""
        saved = self._read().get("keys", {}).get(provider)
        return saved or (self.settings.api_key if provider == OPENCODE else None)

    def opencode_url(self) -> str:
        """Return the OpenCode address the saved key belongs to (Go or Console)."""
        return self._read().get("opencode_url") or self.settings.base_url

    def default_model(self) -> ModelRef | None:
        """Return the model chosen in the onboarding, if any."""
        saved = self._read().get("default_model")
        return ModelRef(**saved) if saved else None

    def save_key(self, provider: str, key: str, opencode_url: str | None = None) -> None:
        """Store a checked key and, for OpenCode, the address it works with."""
        data = self._read()
        data.setdefault("keys", {})[provider] = key
        if opencode_url:
            data["opencode_url"] = opencode_url
        self._write(data)

    def save_default_model(self, choice: ModelRef) -> None:
        """Store the model every bot uses unless it has its own."""
        self._write({**self._read(), "default_model": vars(choice)})

    # Die Datei enthält die Schlüssel der Anbieter. Fehlt sie, ist noch keiner eingetragen.
    def _read(self) -> dict[str, Any]:
        if not self.path.is_file():
            return {}
        return json.loads(self.path.read_text(encoding="utf-8"))

    # Nur der Benutzer, unter dem der Agent läuft, darf diese Datei lesen.
    def _write(self, data: dict[str, Any]) -> None:
        write_private(self.path, json.dumps(data, indent=2))


def write_private(path: Path, text: str) -> None:
    """Replace a file in one step, readable only by its owner."""
    path.parent.mkdir(parents=True, exist_ok=True)
    draft = path.with_suffix(".tmp")
    draft.unlink(missing_ok=True)
    descriptor = os.open(draft, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as file:
        file.write(text)
    draft.replace(path)
