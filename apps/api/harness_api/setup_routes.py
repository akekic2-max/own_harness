"""Routes of the onboarding: is the agent ready, provider key and default model."""

import uuid
from collections.abc import Callable

import httpx
from fastapi import APIRouter, HTTPException, Request
from langchain_core.language_models.chat_models import BaseChatModel
from pydantic import BaseModel, Field

from harness_api.access import person_of
from harness_api.chat_models import chat_model, default_model
from harness_api.config import Settings
from harness_api.i18n import language_from
from harness_api.model_access import ModelAccess, ModelRef
from harness_api.people import People
from harness_api.providers import LABELS, KeyRejectedError, Providers

ModelBuilder = Callable[[Settings, ModelRef, str], BaseChatModel]


class ProviderKey(BaseModel):
    """The API key a person enters."""

    key: str = Field(min_length=1, max_length=500)


class AdminName(BaseModel):
    """What the admin wants to be called."""

    name: str = Field(max_length=60)


class DefaultModel(BaseModel):
    """The model every bot uses unless it has its own."""

    provider: str = Field(max_length=30)
    model: str = Field(min_length=1, max_length=200)


def setup_router(
    settings: Settings,
    providers: Providers,
    people: People,
    build_model: ModelBuilder = chat_model,
) -> APIRouter:
    """Build the onboarding routes; tests pass their own model builder."""
    router = APIRouter()
    access = ModelAccess(settings)

    # Die Oberfläche fragt das beim Start. Daran erkennt sie, ob der Zugangscode stimmt und ob
    # noch ein Modell-Anbieter fehlt und ob diese Person die Einrichtung schon hinter sich hat.
    @router.get("/api/setup")
    def status(request: Request) -> dict[str, object]:
        person = person_of(request)
        chosen = default_model(settings, settings.agent_model)
        return {
            "ready": access.key(chosen.provider) is not None,
            "finished": people.finished_setup(person),
            "file_token": people.file_token(person),
            "named": people.named or not person.is_admin,
            "person": {"name": person.name, "is_admin": person.is_admin},
            "team": people.admin_hash is not None,
        }

    # Den Namen fragt die Einrichtung ab, später ändert ihn der Admin in den Einstellungen.
    @router.put("/api/setup/name")
    def save_name(body: AdminName) -> dict[str, str]:
        name = " ".join(body.name.split())
        if not name:
            raise HTTPException(422, "Der Name muss 1 bis 60 Zeichen lang sein")
        people.name_admin(name)
        return {"name": name}

    # Meldet die Oberfläche am Ende der Einrichtung, damit sie in keinem Fenster noch einmal kommt.
    @router.put("/api/setup/finished", status_code=204)
    def finish(request: Request) -> None:
        people.finish_setup(person_of(request))

    # Gespeichert wird erst, wenn der Anbieter den Schlüssel angenommen hat.
    @router.put("/api/providers/{provider}/key")
    async def save_key(request: Request, provider: str, body: ProviderKey) -> dict[str, object]:
        if provider not in LABELS:
            raise HTTPException(422, "Unbekannter Anbieter")
        try:
            await providers.connect(provider, body.key.strip())
        except KeyRejectedError as error:
            raise HTTPException(
                422, "Dieser Schlüssel wurde abgelehnt. Bitte prüfe, ob er vollständig ist."
            ) from error
        except (httpx.HTTPError, ValueError) as error:
            raise HTTPException(
                502, "Der Anbieter ist gerade nicht erreichbar. Bitte später erneut versuchen."
            ) from error
        infos = {info.key: info for info in await providers.check_all()}
        return infos[provider].public(language_from(request))

    # Ein gültiger Schlüssel heißt noch nicht, dass das Modell antwortet, etwa ohne Guthaben.
    # Deshalb stellt die Einrichtung dem gewählten Modell eine echte, kurze Frage.
    @router.put("/api/setup/model", status_code=204)
    async def save_model(body: DefaultModel) -> None:
        if body.provider not in LABELS:
            raise HTTPException(422, "Unbekannter Anbieter")
        choice = ModelRef(body.provider, body.model)
        try:
            await build_model(settings, choice, str(uuid.uuid4())).ainvoke("Antworte nur mit: OK")
        except Exception as error:  # noqa: BLE001 - any provider error is shown to the person
            text = str(error)[:300]
            raise HTTPException(422, f"Das Modell hat nicht geantwortet: {text}") from error
        access.save_default_model(choice)

    return router
