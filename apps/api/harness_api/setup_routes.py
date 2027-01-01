"""Routes of the onboarding: is the agent ready, provider key and default model."""

import asyncio
import uuid
from collections.abc import Callable

import httpx
from fastapi import APIRouter, HTTPException, Request
from langchain_core.language_models.chat_models import BaseChatModel
from pydantic import BaseModel, Field

from harness_api.access import person_of
from harness_api.chat_models import chat_model, default_model, is_connected
from harness_api.config import Settings
from harness_api.i18n import language_from
from harness_api.model_access import CHATGPT, ModelAccess, ModelRef
from harness_api.openai_models import plan_problem
from harness_api.people import People
from harness_api.people_routes import PersonName
from harness_api.plans import NOT_FOR_TEAMS, PlanError, offered_plans
from harness_api.providers import LABELS, KeyRejectedError, Providers

UNREACHABLE = "Der Anbieter ist gerade nicht erreichbar. Bitte später erneut versuchen."

ModelBuilder = Callable[[Settings, ModelRef, str], BaseChatModel]


class ProviderKey(BaseModel):
    """The API key a person enters."""

    key: str = Field(min_length=1, max_length=500)


class SignInStart(BaseModel):
    """Where the interface waits for the person to come back: its own port on their device."""

    port: int = Field(ge=1, le=65535)


class SignInResult(BaseModel):
    """What OpenAI sent back; an empty code means the person cancelled."""

    state: str = Field(max_length=200)
    code: str = Field(default="", max_length=4000)
    client_id: str = Field(default="", max_length=200)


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
            "ready": is_connected(settings, chosen.provider),
            "finished": people.finished_setup(person),
            "file_token": people.file_token(person),
            "named": people.named or not person.is_admin,
            "person": {"name": person.name, "is_admin": person.is_admin},
            "team": people.admin_hash is not None,
        }

    # Den Namen fragt die Einrichtung ab, später ändert ihn der Admin in den Einstellungen.
    @router.put("/api/setup/name")
    def save_name(request: Request, body: PersonName) -> dict[str, str]:
        name = body.cleaned()
        people.rename(person_of(request), name)
        return {"name": name}

    # Meldet die Oberfläche am Ende der Einrichtung, damit sie in keinem Fenster noch einmal kommt.
    @router.put("/api/setup/finished", status_code=204)
    def finish(request: Request) -> None:
        people.finish_setup(person_of(request))

    # Nach dem Verbinden zeigt die Oberfläche gleich, was der Anbieter jetzt kann. Kam gerade jemand
    # ins Team, steht das Abo nicht mehr in der Liste.
    async def current_state(request: Request, provider: str) -> dict[str, object]:
        infos = {info.key: info for info in await providers.check_all(refresh=True)}
        if provider not in infos:
            raise HTTPException(422, NOT_FOR_TEAMS)
        return infos[provider].public(language_from(request))

    # Zwischen Anfang und Ende der Anmeldung kann jemand ins Team gekommen sein.
    def require_chatgpt() -> None:
        if CHATGPT not in offered_plans(settings):
            raise HTTPException(422, NOT_FOR_TEAMS)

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
            raise HTTPException(502, UNREACHABLE) from error
        return await current_state(request, provider)

    # Mit einem Abo meldet sich die Person im Browser an. Die Antwort von OpenAI kommt bei der
    # Oberfläche an, und die reicht sie hierher weiter.
    @router.post(f"/api/providers/{CHATGPT}/login")
    def start_sign_in(body: SignInStart) -> dict[str, str]:
        require_chatgpt()
        return providers.chatgpt.start(body.port)

    @router.post(f"/api/providers/{CHATGPT}/login/complete")
    async def finish_sign_in(request: Request, body: SignInResult) -> dict[str, object]:
        require_chatgpt()
        try:
            await asyncio.to_thread(providers.chatgpt.finish, body.state, body.code, body.client_id)
        except PlanError as error:
            raise HTTPException(422, str(error)) from error
        except (httpx.HTTPError, ValueError) as error:
            raise HTTPException(502, UNREACHABLE) from error
        return await current_state(request, CHATGPT)

    # Meldet ab und sagt, ob OpenAI das bestätigt hat.
    @router.delete(f"/api/providers/{CHATGPT}/login")
    async def sign_out() -> dict[str, bool]:
        confirmed = await asyncio.to_thread(providers.chatgpt.sign_out)
        await providers.check_all(refresh=True)
        return {"confirmed": confirmed}

    # Ein gültiger Schlüssel heißt noch nicht, dass das Modell antwortet, etwa ohne Guthaben.
    # Deshalb stellt die Einrichtung dem gewählten Modell eine echte, kurze Frage.
    @router.put("/api/setup/model", status_code=204)
    async def save_model(body: DefaultModel) -> None:
        if body.provider not in [*LABELS, *offered_plans(settings)]:
            raise HTTPException(422, "Unbekannter Anbieter")
        choice = ModelRef(body.provider, body.model)
        try:
            await build_model(settings, choice, str(uuid.uuid4())).ainvoke("Antworte nur mit: OK")
        except Exception as error:  # noqa: BLE001 - any provider error is shown to the person
            text = plan_problem(str(error)) or str(error)[:300]
            raise HTTPException(422, f"Das Modell hat nicht geantwortet: {text}") from error
        access.save_default_model(choice)

    return router
