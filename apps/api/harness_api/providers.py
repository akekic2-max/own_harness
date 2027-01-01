"""The model providers: key state, model lists and the check of a new key."""

import asyncio
import time
from dataclasses import asdict, dataclass, field
from typing import Any

import httpx

from harness_api.chat_models import RECOMMENDED, USER_AGENT
from harness_api.chatgpt_login import REFUSED, ChatGPTLogin
from harness_api.claude_login import (
    NO_SUBSCRIPTION,
    NOT_INSTALLED,
    NOT_SIGNED_IN,
    find_claude,
    read_login,
    read_models,
)
from harness_api.config import DEFAULT_BASE_URL, OPENCODE_CONSOLE_URL, Settings
from harness_api.i18n import Language, tr
from harness_api.model_access import (
    ANTHROPIC,
    CHATGPT,
    CLAUDE_CODE,
    GEMINI,
    OPENAI,
    OPENCODE,
    ModelAccess,
)
from harness_api.plans import PlanError, offered_plans

ANTHROPIC_URL = "https://api.anthropic.com/v1/models"
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models"
CACHE_SECONDS = 60.0
TIMEOUT_SECONDS = 15.0
NETWORK_HINT = "Die Modellliste konnte nicht geladen werden. Bitte später erneut prüfen."
# Gemini listet auch Modelle für Bilder, Sprache und Musik; die taugen nicht für einen Bot.
GEMINI_SPECIAL = ("image", "tts", "audio", "live", "embedding", "robotics", "computer-use")
# Dasselbe bei OpenAI, dort beginnen die Modelle für Chats mit „gpt-“.
OPENAI_SPECIAL = (
    *("image", "audio", "live", "realtime", "transcribe", "tts"),
    *("search", "oss", "instruct"),
)


class KeyRejectedError(Exception):
    """The provider does not accept this key."""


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
    status: str = "login"  # ready | login | sign_in | missing
    needs_key: bool = True
    hint: str = ""
    models: list[Model] = field(default_factory=list)
    recommended: str = ""

    def public(self, language: Language | str = "de") -> dict[str, object]:
        """Return the JSON shape for the frontend in the requested UI language."""
        data = asdict(self)
        data["label"] = tr(self.label, language)
        data["description"] = tr(self.description, language)
        data["hint"] = tr(self.hint, language)
        data["models"] = [
            {**asdict(model), "label": model.label.replace(LATEST, tr(LATEST, language))}
            for model in self.models
        ]
        return data


LABELS = {
    OPENCODE: ("OpenCode", "Modelle über die OpenCode-API mit deinem API-Schlüssel"),
    ANTHROPIC: ("Anthropic", "Claude-Modelle mit einem API-Schlüssel von Anthropic"),
    OPENAI: ("OpenAI", "GPT-Modelle mit einem API-Schlüssel von OpenAI"),
    GEMINI: ("Gemini", "Gemini-Modelle mit einem API-Schlüssel aus Google AI Studio"),
}
DATE_DIGITS = len("20251001")
LATEST = "immer das neueste"
CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"]
# Diese Kurznamen kennt jedes Claude Code. Sie bleiben, falls es seine Auswahl einmal nicht nennt.
CLAUDE_FALLBACK = [
    Model("opus", f"Claude Opus ({LATEST})", CLAUDE_EFFORTS),
    Model("sonnet", f"Claude Sonnet ({LATEST})", CLAUDE_EFFORTS),
    Model("haiku", f"Claude Haiku ({LATEST})"),
]


class Providers:
    """Report every provider's key state and models, cached for a minute."""

    def __init__(
        self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        """Create the provider source.

        Args:
            settings: Supplies the saved keys and the OpenCode base URL.
            transport: Optional httpx transport; tests pass a mock transport.

        """
        self.settings = settings
        self.access = ModelAccess(settings)
        self.transport = transport
        self.chatgpt = ChatGPTLogin(settings)
        self._cache: tuple[float, list[ProviderInfo]] | None = None

    async def check_all(self, refresh: bool = False) -> list[ProviderInfo]:
        """Return all providers with their current state, reloading the lists if due."""
        if self._cache and not refresh and time.monotonic() - self._cache[0] < CACHE_SECONDS:
            return self._cache[1]
        result = [await self._check(key) for key in LABELS]
        checks = {CHATGPT: self._check_chatgpt_plan, CLAUDE_CODE: self._check_claude_plan}
        result += [await checks[plan]() for plan in offered_plans(self.settings)]
        self._cache = (time.monotonic(), result)
        return result

    # Ein neuer Schlüssel wird erst beim Anbieter geprüft und nur gespeichert, wenn er gilt.
    async def connect(self, provider: str, key: str) -> None:
        """Check a key with its provider and save it.

        Raises:
            KeyRejectedError: The provider does not accept the key.
            httpx.HTTPError: The provider cannot be reached.

        """
        if provider == OPENCODE:
            self.access.save_key(provider, key, await self._opencode_url_for(key))
        else:
            await self._models(provider, key)
            self.access.save_key(provider, key)
        self._cache = None

    # OpenCode hat zwei Adressen (Go-Abo und Console). Welche zum Schlüssel gehört, sieht man ihm
    # nicht an, also wird nacheinander probiert.
    async def _opencode_url_for(self, key: str) -> str:
        urls = dict.fromkeys((self.settings.base_url, DEFAULT_BASE_URL, OPENCODE_CONSOLE_URL))
        for url in urls:
            try:
                await fetch_models(url, self.transport, key)
            except KeyRejectedError:
                continue
            return url
        raise KeyRejectedError

    # Der Stand eines Anbieters: Schlüssel vorhanden, erreichbar und welche Modelle er hat.
    async def _check(self, provider: str) -> ProviderInfo:
        label, description = LABELS[provider]
        key = self.access.key(provider)
        info = ProviderInfo(
            key=provider,
            label=label,
            description=description,
            status="ready" if key else "login",
            recommended=RECOMMENDED.get(provider, self.settings.agent_model),
        )
        # Nur OpenCode zeigt seine Modelle auch ohne Schlüssel.
        if not key and provider != OPENCODE:
            return info
        try:
            info.models = await self._models(provider, key)
        except (httpx.HTTPError, ValueError, KeyRejectedError):
            info.hint = NETWORK_HINT
        return info

    # Welche Modelle das Abo enthält, sagt OpenAI je Konto.
    async def _check_chatgpt_plan(self) -> ProviderInfo:
        info = ProviderInfo(
            key=CHATGPT,
            label="ChatGPT-Abo",
            description="GPT-Modelle über dein ChatGPT-Abo. Antworten und tägliche Läufe der Bots "
            "zählen auf dein Limit.",
            status="sign_in",
            needs_key=False,
            recommended=RECOMMENDED[CHATGPT],
        )
        if not self.chatgpt.exists():
            return info
        try:
            token = await asyncio.to_thread(self.chatgpt.access_token)
            headers = {"Authorization": f"Bearer {token}"}
            url = f"{self.settings.openai_url}/models"
            info.models = parse_chatgpt(await get_json(url, headers, self.transport))
            info.status = "ready"
        except PlanError as error:
            info.hint = str(error)
        except KeyRejectedError:
            info.hint = REFUSED
        except (httpx.HTTPError, ValueError):
            info.status, info.hint = "ready", NETWORK_HINT
        return info

    # Hier gibt es keinen Schlüssel: Es zählt, ob Claude Code auf diesem Gerät angemeldet ist.
    async def _check_claude_plan(self) -> ProviderInfo:
        info = ProviderInfo(
            key=CLAUDE_CODE,
            label="Claude-Abo",
            description="Claude-Modelle über dein Abo, mit Claude Code auf diesem Gerät. "
            "Noch ohne Apps, Bilder, Fragen an andere Bots, Kurator und tägliche Arbeit an Zielen.",
            status="sign_in",
            needs_key=False,
            recommended=RECOMMENDED[CLAUDE_CODE],
        )
        program = find_claude()
        if program is None:
            info.status, info.hint = "missing", NOT_INSTALLED
            return info
        login = await read_login(program)
        if not login.signed_in:
            info.hint = NOT_SIGNED_IN
            return info
        info.status = "ready"
        info.models = parse_claude(await read_models(program)) or CLAUDE_FALLBACK
        info.hint = "" if login.subscription else NO_SUBSCRIPTION
        return info

    # Jeder Anbieter liefert seine Modelle in einem eigenen Format. Ein neuer Anbieter kommt hier
    # dazu.
    async def _models(self, provider: str, key: str | None) -> list[Model]:
        if provider == ANTHROPIC:
            headers = {"x-api-key": key or "", "anthropic-version": "2023-06-01"}
            payload = await get_json(f"{ANTHROPIC_URL}?limit=1000", headers, self.transport)
            return parse_anthropic(payload)
        if provider == GEMINI:
            headers = {"x-goog-api-key": key or ""}
            payload = await get_json(f"{GEMINI_URL}?pageSize=1000", headers, self.transport)
            return parse_gemini(payload)
        if provider == OPENAI:
            headers = {"Authorization": f"Bearer {key}"}
            url = f"{self.settings.openai_url}/models"
            return parse_openai(await get_json(url, headers, self.transport))
        # Die Liste ist öffentlich und wird ohne Schlüssel geladen.
        return await fetch_models(self.access.opencode_url(), self.transport)


async def get_json(
    url: str, headers: dict[str, str], transport: httpx.AsyncBaseTransport | None
) -> object:
    """Load JSON from a provider; a refused key raises KeyRejectedError."""
    async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS, transport=transport) as client:
        response = await client.get(url, headers={"User-Agent": USER_AGENT, **headers})
    # Google meldet einen falschen Schlüssel mit 400 statt 401.
    if response.status_code in (401, 403) or "API_KEY_INVALID" in response.text:
        raise KeyRejectedError
    response.raise_for_status()
    return response.json()


async def fetch_models(
    base_url: str, transport: httpx.AsyncBaseTransport | None = None, key: str | None = None
) -> list[Model]:
    """Load OpenCode's chat models; with a key, the key is checked as well."""
    headers = {"Accept": "application/json"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    return parse_models(await get_json(f"{base_url.rstrip('/')}/models", headers, transport))


def parse_anthropic(payload: object) -> list[Model]:
    """Pick id and name from Anthropic's `/v1/models` response."""
    entries = payload.get("data", []) if isinstance(payload, dict) else []
    return [Model(entry["id"], entry.get("display_name") or entry["id"]) for entry in entries]


# Mit einem Schlüssel nennt OpenAI alle Modelle, auch die für Bilder und Sprache.
def parse_openai(payload: object) -> list[Model]:
    """Pick the chat models from OpenAI's `/models` response, newest first."""
    entries = payload.get("data", []) if isinstance(payload, dict) else []
    newest_first = sorted(entries, key=lambda entry: entry.get("created", 0), reverse=True)
    names = [entry["id"] for entry in newest_first]
    return [
        Model(name, name)
        for name in names
        if name.startswith("gpt-") and not any(word in name for word in OPENAI_SPECIAL)
    ]


# Mit dem Abo antwortet dieselbe Adresse anders und nennt nur, was das Abo enthält.
def parse_chatgpt(payload: object) -> list[Model]:
    """Pick the models a ChatGPT plan offers, in OpenAI's own order."""
    entries = payload.get("models", []) if isinstance(payload, dict) else []
    return [
        Model(entry["slug"], entry.get("display_name") or entry["slug"])
        for entry in entries
        if entry.get("visibility") == "list"
    ]


# Claude Code nennt je Abo alle Versionen, die es freigibt. Der Kurzname einer Reihe führt immer zur
# neuesten und steht oben, darunter kommt jede Version einzeln.
def parse_claude(offered: list[dict[str, Any]]) -> list[Model]:
    """List the models Claude Code offers, grouped by family."""
    families: dict[str, dict[str, Model]] = {}
    for entry in offered:
        alias, model_id = entry.get("value"), entry.get("resolvedModel")
        # „default“ ist nur ein zweiter Name für eines der anderen Modelle.
        if not model_id or alias == "default":
            continue
        efforts = entry.get("supportedEffortLevels", [])
        name = claude_name(model_id)
        family = name.split()[0]
        models = families.setdefault(family, {})
        if alias == family.lower():
            models[alias] = Model(alias, f"Claude {family} ({LATEST})", efforts)
        models.setdefault(model_id, Model(model_id, f"Claude {name}", efforts))
    return [model for models in families.values() for model in models.values()]


# Das Datum am Ende mancher Namen sagt der Person nichts.
def claude_name(model_id: str) -> str:
    """Turn `claude-haiku-4-5-20251001` into `Haiku 4.5`."""
    family, *numbers = model_id.removeprefix("claude-").split("-")
    version = ".".join(number for number in numbers if len(number) < DATE_DIGITS)
    return f"{family.capitalize()} {version}"


def parse_gemini(payload: object) -> list[Model]:
    """Pick the Gemini models that can hold a text chat."""
    entries = payload.get("models", []) if isinstance(payload, dict) else []
    models: list[Model] = []
    for entry in entries:
        model_id = str(entry.get("name", "")).removeprefix("models/")
        if "generateContent" not in entry.get("supportedGenerationMethods", []):
            continue
        if not model_id.startswith("gemini-") or any(word in model_id for word in GEMINI_SPECIAL):
            continue
        models.append(Model(model_id, entry.get("displayName") or model_id))
    return models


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
