"""The OpenCode provider shown in the settings: API-key state and model list.

Models come from OpenCode's public, keyless model list (OpenAI-compatible API). The list is
cached in memory for a minute and reloaded on demand ("Erneut prüfen").
"""

import time
from dataclasses import asdict, dataclass, field

import httpx

from harness_api.config import Settings
from harness_api.i18n import Language, tr

PROVIDER_KEY = "opencode"
USER_AGENT = "marketing-harness/0.1"
CACHE_SECONDS = 60.0
TIMEOUT_SECONDS = 15.0
KEY_HINT = "OPENCODE_API_KEY in apps/api/.env eintragen."
NETWORK_HINT = "Die Modellliste konnte nicht geladen werden. Bitte später erneut prüfen."


@dataclass(frozen=True)
class Model:
    """One chat model the provider offers, including supported reasoning efforts."""

    id: str
    label: str
    efforts: list[str] = field(default_factory=list)
    default_effort: str | None = None


@dataclass
class ProviderInfo:
    """What the settings page shows about the provider."""

    key: str
    label: str
    description: str
    status: str = "login"  # ready | login
    hint: str = ""
    models: list[Model] = field(default_factory=list)

    def public(self, language: Language | str = "de") -> dict[str, object]:
        """Return the JSON shape for the frontend in the requested UI language."""
        data = asdict(self)
        data["description"] = tr(self.description, language)
        data["hint"] = tr(self.hint, language)
        return data


class Providers:
    """Report the OpenCode provider's key state and its models, cached for a minute."""

    def __init__(
        self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        """Create the provider source.

        Args:
            settings: Supplies the API key state and the OpenCode base URL.
            transport: Optional httpx transport; tests pass a mock transport.

        """
        self.settings = settings
        self.transport = transport
        self._cache: tuple[float, list[ProviderInfo]] | None = None

    async def check_all(self, refresh: bool = False) -> list[ProviderInfo]:
        """Return the provider with its current state, reloading the list if due."""
        if self._cache and not refresh and time.monotonic() - self._cache[0] < CACHE_SECONDS:
            return self._cache[1]
        result = [await self._opencode()]
        self._cache = (time.monotonic(), result)
        return result

    async def _opencode(self) -> ProviderInfo:
        has_key = bool(self.settings.api_key)
        info = ProviderInfo(
            key=PROVIDER_KEY,
            label="OpenCode",
            description="Modelle über die OpenCode-API mit deinem API-Schlüssel",
            status="ready" if has_key else "login",
            hint="" if has_key else KEY_HINT,
        )
        try:
            info.models = await fetch_models(self.settings.base_url, self.transport)
        except (httpx.HTTPError, ValueError):
            info.hint = " ".join(part for part in (info.hint, NETWORK_HINT) if part)
        return info


async def fetch_models(
    base_url: str, transport: httpx.AsyncBaseTransport | None = None
) -> list[Model]:
    """Load the chat models from OpenCode's public `GET {base_url}/models` endpoint."""
    url = f"{base_url.rstrip('/')}/models"
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    async with httpx.AsyncClient(
        timeout=TIMEOUT_SECONDS, headers=headers, transport=transport
    ) as client:
        response = await client.get(url)
    response.raise_for_status()
    return parse_models(response.json())


def parse_models(payload: object) -> list[Model]:
    """Pick the chat models that support tools from an OpenCode `/models` response.

    Entries without a `type` or tool-support field are kept, so a missing field does not
    hide a usable chat model.
    """
    if not isinstance(payload, dict):
        return []
    entries = payload.get("data")
    if not isinstance(entries, list):
        return []
    models: list[Model] = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        model_id = entry.get("id")
        if not isinstance(model_id, str) or not model_id:
            continue
        if "type" in entry and entry["type"] != "chat":
            continue
        capabilities = entry.get("capabilities")
        tools = capabilities.get("tools") if isinstance(capabilities, dict) else None
        if isinstance(tools, dict) and "supported" in tools and tools["supported"] is not True:
            continue
        label = entry.get("name")
        efforts, default_effort = reasoning_options(capabilities)
        models.append(
            Model(
                model_id,
                label if isinstance(label, str) and label else model_id,
                efforts,
                default_effort,
            )
        )
    return models


def reasoning_options(capabilities: object) -> tuple[list[str], str | None]:
    """Return the efforts and default effort a model's reasoning capability advertises."""
    if not isinstance(capabilities, dict):
        return [], None
    reasoning = capabilities.get("reasoning")
    if not isinstance(reasoning, dict) or reasoning.get("supported") is False:
        return [], None
    raw = reasoning.get("effort")
    efforts = (
        [item for item in raw if isinstance(item, str) and item] if isinstance(raw, list) else []
    )
    default = reasoning.get("default")
    default_effort = None
    if isinstance(default, dict) and default.get("type") == "effort":
        value = default.get("value")
        if isinstance(value, str) and value:
            default_effort = value
    return efforts, default_effort
