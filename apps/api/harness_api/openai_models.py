"""OpenAI's chat models, paid with an API key or the person's ChatGPT plan."""

from collections.abc import Callable
from typing import Any

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_openai import ChatOpenAI

# Fragt der Bot ein Werkzeug an, steht dieser Name mit dabei.
NAMESPACE = "harness"

USAGE_LIMIT = (
    "Das Limit deines ChatGPT-Abos ist gerade erreicht. Wie viel übrig ist, steht in "
    "ChatGPT in den Einstellungen unter „Nutzung“."
)
NOT_ELIGIBLE = "Mit diesem ChatGPT-Konto dürfen andere Programme das Abo nicht nutzen."
_REASONS = {
    "subscription_sharing_usage_limit_exceeded": USAGE_LIMIT,
    "subscription_sharing_user_not_eligible": NOT_ELIGIBLE,
}


# OpenAI nennt den Grund als Kürzel mitten im Fehlertext.
def plan_problem(details: str) -> str | None:
    """Return a clear sentence for what the person can understand about a refusal of the plan."""
    return next((text for code, text in _REASONS.items() if code in details), None)


# OpenAI speichert nichts, darum geht das Nachdenken verschlüsselt mit hin und her. Lesen kann es
# nur das Konto, von dem es stammt. Es gilt deshalb nur für die laufende Antwort, sonst wäre ein
# Chat nach dem Wechsel zwischen Abo und Schlüssel kaputt.
class _OpenAIModel(ChatOpenAI):
    """`ChatOpenAI` whose chats can move between accounts."""

    def _get_request_payload(self, *args: Any, **kwargs: Any) -> dict[str, Any]:  # noqa: ANN401
        payload = super()._get_request_payload(*args, **kwargs)
        items = payload["input"]
        asked = max((at for at, item in enumerate(items) if item.get("role") == "user"), default=0)
        payload["input"] = [
            item for at, item in enumerate(items) if at > asked or item.get("type") != "reasoning"
        ]
        # Die Gruppe kennt nur das Abo. Und an der Kennung eines Aufrufs würde OpenAI merken, dass
        # das Nachdenken davor fehlt, und die Anfrage ablehnen.
        for item in payload["input"]:
            if item.get("type") == "function_call":
                item.pop("namespace", None)
                item.pop("id", None)
        return payload


# Mit dem Abo nimmt OpenAI keine System-Nachrichten an und Werkzeuge nur in einer Gruppe.
class _PlanModel(_OpenAIModel):
    """Sends its requests the way the plan accepts them."""

    def _get_request_payload(self, *args: Any, **kwargs: Any) -> dict[str, Any]:  # noqa: ANN401
        payload = super()._get_request_payload(*args, **kwargs)
        for item in payload["input"]:
            if item.get("role") == "system":
                item["role"] = "developer"
            # Auch frühere Aufrufe brauchen den Namen der Gruppe, etwa die eines anderen Modells.
            if item.get("type") == "function_call":
                item["namespace"] = NAMESPACE
        if payload.get("tools"):
            payload["tools"] = [
                {
                    "type": "namespace",
                    "name": NAMESPACE,
                    "description": "Werkzeuge dieses Bots",
                    "tools": payload["tools"],
                }
            ]
        return payload


# Beide Wege nutzen dieselbe Schnittstelle. Das Abo lässt nur zu, dass OpenAI nichts speichert.
OPTIONS: dict[str, Any] = {
    "streaming": True,
    "use_responses_api": True,
    "store": False,
}
THOUGHTS = {"include": ["reasoning.encrypted_content"]}


# Ältere Modelle und die reinen Chat-Modelle denken nicht nach. Sie lehnen eine Anfrage ab, die nach
# dem verschlüsselten Nachdenken fragt.
def _thinks(model: str) -> bool:
    return not model.startswith(("gpt-3", "gpt-4")) and "chat" not in model


# Mit einem Schlüssel stehen auch Modelle zur Wahl, die nicht nachdenken.
def key_model(url: str, model: str, key: str) -> BaseChatModel:
    """Build the model for an API key."""
    options = {**OPTIONS, **THOUGHTS} if _thinks(model) else OPTIONS
    return _OpenAIModel(model=model, base_url=url, api_key=key, **options)


# Der Zugang zum Abo läuft nach einer Stunde ab. Darum kommt er hier als Funktion statt als Text.
def plan_model(url: str, model: str, access_token: Callable[[], str]) -> BaseChatModel:
    """Build the model; `access_token` is asked before every request, so it never expires."""
    return _PlanModel(model=model, base_url=url, api_key=access_token, **OPTIONS, **THOUGHTS)
