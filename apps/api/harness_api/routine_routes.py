"""Routes for routines: tasks a bot runs every day at a fixed time."""

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from harness_api.berlin_time import TIME_PATTERN
from harness_api.bots import Bots
from harness_api.config import Settings
from harness_api.conversations import Conversations
from harness_api.i18n import Language, language_from, tr
from harness_api.routines import (
    CUSTOM_KIND,
    DREAMING_DELETE_ERROR,
    DREAMING_KIND,
    HEARTBEAT_DELETE_ERROR,
    HEARTBEAT_KIND,
    RoutineRunner,
    ensure_default_routines,
)
from harness_api.store import Routine, Store


class RoutineCreate(BaseModel):
    """A new custom routine created through the API."""

    name: str = Field(min_length=1, max_length=60)
    prompt: str = Field(min_length=1, max_length=4000)
    time: str = Field(pattern=TIME_PATTERN)
    enabled: bool = True

    # Leerzeichen allein sind kein Name und kein Auftrag.
    @field_validator("name", "prompt")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            msg = "value must not be empty"
            raise ValueError(msg)
        return cleaned


class RoutineUpdate(BaseModel):
    """Optional changes to an existing routine through the API."""

    name: str | None = Field(default=None, min_length=1, max_length=60)
    prompt: str | None = Field(default=None, min_length=1, max_length=4000)
    time: str | None = Field(default=None, pattern=TIME_PATTERN)
    enabled: bool | None = None

    # Wie beim Anlegen. Fehlt ein Feld, bleibt sein bisheriger Wert.
    @field_validator("name", "prompt")
    @classmethod
    def _not_blank(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            msg = "value must not be empty"
            raise ValueError(msg)
        return cleaned


def routine_router(
    settings: Settings,
    store: Store,
    bots: Bots,
    conversations: Conversations,
    runner: RoutineRunner,
) -> APIRouter:
    """Build the routes; `runner` runs a routine at once."""
    router = APIRouter()

    # Prüft auch den Bot, damit niemand über einen fremden Bot an die Routine kommt.
    def routine_or_404(agent_id: str, routine_id: str) -> Routine:
        routine = store.get_routine(routine_id)
        if routine is None or routine.agent_id != agent_id:
            raise HTTPException(404, "Routine nicht gefunden")
        return routine

    def routine_json(routine: Routine, language: Language | str = "de") -> dict[str, object]:
        last_message = routine.last_message
        if isinstance(last_message, str):
            last_message = tr(last_message, language)
        return {
            "id": routine.id,
            "agent_id": routine.agent_id,
            "name": routine.name,
            "kind": routine.kind,
            "prompt": routine.prompt,
            "time": routine.time,
            "enabled": routine.enabled,
            "chat_id": routine.chat_id,
            "last_run_at": routine.last_run_at,
            "last_status": routine.last_status,
            "last_message": last_message,
            "running": routine.id in runner.running,
        }

    # Dreaming steht immer oben, danach nach Uhrzeit.
    def sorted_routines(agent_id: str) -> list[Routine]:
        routines = store.list_routines(agent_id)
        routines.sort(
            key=lambda item: (item.kind != DREAMING_KIND, item.time, item.name.casefold())
        )
        return routines

    # Legt fehlende Standard-Routinen gleich mit an, damit auch ältere Bots sie haben.
    @router.get("/api/agents/{agent_id}/routines")
    def get_routines(request: Request, agent_id: str) -> list[dict[str, object]]:
        language = language_from(request)
        bots.get(agent_id)
        ensure_default_routines(store, agent_id, settings.dreaming_time, settings.heartbeat_time)
        return [routine_json(routine, language) for routine in sorted_routines(agent_id)]

    # Eine eigene Routine der Person.
    @router.post("/api/agents/{agent_id}/routines", status_code=201)
    def create_routine(request: Request, agent_id: str, body: RoutineCreate) -> dict[str, object]:
        bots.get(agent_id)
        routine = store.create_routine(
            agent_id,
            name=body.name,
            kind=CUSTOM_KIND,
            prompt=body.prompt,
            time=body.time,
            enabled=body.enabled,
        )
        return routine_json(routine, language_from(request))

    # Bei Dreaming und Heartbeat lassen sich nur Uhrzeit und An/Aus ändern, denn ihr Auftrag gehört
    # zur App.
    @router.patch("/api/agents/{agent_id}/routines/{routine_id}")
    def patch_routine(
        request: Request, agent_id: str, routine_id: str, body: RoutineUpdate
    ) -> dict[str, object]:
        language = language_from(request)
        bots.get(agent_id)
        routine = routine_or_404(agent_id, routine_id)
        if routine.kind in (DREAMING_KIND, HEARTBEAT_KIND) and (
            body.name is not None or body.prompt is not None
        ):
            label = "Dreaming" if routine.kind == DREAMING_KIND else "Heartbeat"
            raise HTTPException(
                422, f"Name und Auftrag der {label}-Routine können nicht geändert werden."
            )
        updated = store.update_routine(
            routine.id,
            name=body.name,
            prompt=body.prompt,
            time=body.time,
            enabled=body.enabled,
        )
        if updated is None:
            raise HTTPException(404, "Routine nicht gefunden")
        return routine_json(updated, language)

    # Dreaming und Heartbeat bleiben, sonst pflegt niemand mehr Gedächtnis und Ziele.
    @router.delete("/api/agents/{agent_id}/routines/{routine_id}", status_code=204)
    def delete_routine(agent_id: str, routine_id: str) -> None:
        bots.get(agent_id)
        routine = routine_or_404(agent_id, routine_id)
        if routine.kind == DREAMING_KIND:
            raise HTTPException(403, DREAMING_DELETE_ERROR)
        if routine.kind == HEARTBEAT_KIND:
            raise HTTPException(403, HEARTBEAT_DELETE_ERROR)
        store.delete_routine(routine.id)

    # Startet eine Routine sofort. Der tägliche Lauf findet trotzdem statt.
    @router.post("/api/agents/{agent_id}/routines/{routine_id}/run", status_code=202)
    async def run_routine(agent_id: str, routine_id: str) -> dict[str, str]:
        bots.get(agent_id)
        routine = routine_or_404(agent_id, routine_id)
        if routine.id in runner.running or (
            routine.chat_id and conversations.is_answering(routine.chat_id)
        ):
            raise HTTPException(409, "Die Routine läuft gerade")
        if not runner.start(routine):
            raise HTTPException(409, "Die Routine läuft gerade")
        return {"status": "started"}

    return router
