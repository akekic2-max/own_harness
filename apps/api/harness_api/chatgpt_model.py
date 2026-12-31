"""Chat model that answers on the person's ChatGPT plan."""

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


def plan_problem(details: str) -> str | None:
    """Return a clear sentence for what the person can understand about a refusal of the plan."""
    return next((text for code, text in _REASONS.items() if code in details), None)


# Mit dem Abo nimmt OpenAI Anfragen nur in einer etwas anderen Form an als mit einem Schlüssel:
# nichts speichern, immer als Strom, keine System-Nachrichten und Werkzeuge nur in einer Gruppe.
class _PlanModel(ChatOpenAI):
    """`ChatOpenAI` that sends its requests the way the plan accepts them."""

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


def plan_model(url: str, model: str, access_token: Callable[[], str]) -> BaseChatModel:
    """Build the model; `access_token` is asked before every request, so it never expires."""
    return _PlanModel(
        model=model,
        base_url=url,
        api_key=access_token,
        streaming=True,
        use_responses_api=True,
        store=False,
        # Ohne Speichern bei OpenAI kommt das bisherige Nachdenken verschlüsselt mit zurück.
        include=["reasoning.encrypted_content"],
    )
