"""Routes for models: which providers there are and what a bot runs on."""

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from harness_api.bot_turns import BotTurns
from harness_api.bots import Bots
from harness_api.chat_models import default_model, provider_default
from harness_api.config import Settings
from harness_api.i18n import language_from
from harness_api.providers import Providers
from harness_api.store import Store

KNOWN_EFFORTS = ("none", "minimal", "low", "medium", "high", "xhigh", "max")


class ModelChoice(BaseModel):
    """The provider, model and thinking effort an agent runs on; empty model means AGENT_MODEL."""

    provider: str = Field(max_length=30)
    model: str = Field(default="", max_length=120)
    effort: str | None = Field(default=None, max_length=20)


async def supported_efforts(
    source: Providers, provider_key: str, model_id: str
) -> list[str] | None:
    """Return a model's reasoning efforts from the live list, or None if unavailable."""
    for info in await source.check_all():
        if info.key != provider_key or not info.models:
            continue
        model = next((entry for entry in info.models if entry.id == model_id), None)
        if model is not None:
            return model.efforts
    return None


def effort_allowed(effort: str, supported: list[str] | None) -> bool:
    """Whether an effort is supported by the model, or in the known set without a live list."""
    return effort in supported if supported is not None else effort in KNOWN_EFFORTS


def model_router(
    settings: Settings,
    store: Store,
    bots: Bots,
    turns: BotTurns,
    providers: Providers,
) -> APIRouter:
    """Build the routes."""
    router = APIRouter()

    # Anbieter mit ihren Modellen, ob sie verbunden sind und welcher für neue Bots gilt.
    @router.get("/api/providers")
    async def list_providers(request: Request, refresh: bool = False) -> list[dict[str, object]]:
        language = language_from(request)
        chosen = default_model(settings, settings.agent_model).provider
        return [
            {**info.public(language), "chosen": info.key == chosen}
            for info in await providers.check_all(refresh)
        ]

    # Wählt Modell und Denkaufwand. Passt der bisherige Denkaufwand nicht zum neuen Modell, fällt
    # er still auf den Standard zurück. Nur ein ausdrücklich gewählter wird abgelehnt.
    @router.put("/api/agents/{agent_id}/model")
    async def set_model(agent_id: str, body: ModelChoice) -> dict[str, str | None]:
        bots.get(agent_id)
        if body.provider not in turns.engines:
            raise HTTPException(422, "Unbekannter Anbieter")
        stored = store.agent_model(agent_id)
        same_choice = stored is not None and stored[0] == body.provider and stored[1] == body.model
        target_model = body.model or provider_default(settings, body.provider)
        explicit_effort = "effort" in body.model_fields_set
        effort: str | None
        if body.effort is not None:
            supported = await supported_efforts(providers, body.provider, target_model)
            if not effort_allowed(body.effort, supported):
                raise HTTPException(422, "Denkaufwand wird von diesem Modell nicht unterstützt")
            effort = body.effort
        elif explicit_effort:
            effort = None
        else:
            effort = stored[2] if stored else None
            if effort is not None and not same_choice:
                supported = await supported_efforts(providers, body.provider, target_model)
                if not effort_allowed(effort, supported):
                    effort = None
        store.set_agent_model(agent_id, body.provider, body.model, effort)
        return turns.model_choice(agent_id)

    return router
