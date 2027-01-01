"""Routes for group chats."""

from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from harness_api.access import person_of
from harness_api.bots import Bots
from harness_api.group_conversations import GroupConversations
from harness_api.i18n import language_from, localize_message
from harness_api.people import People, Person
from harness_api.running_answers import RunningAnswers
from harness_api.sse import event_response
from harness_api.store import Group, Store

GROUP_LAST_PREVIEW = 120


class GroupCreate(BaseModel):
    """A new group chat with 2 to 8 bots."""

    title: str = Field(min_length=1, max_length=80)
    agent_ids: list[str] = Field(min_length=2, max_length=8)


class GroupUpdate(BaseModel):
    """Optional changes to a group chat."""

    title: str | None = Field(default=None, min_length=1, max_length=80)
    agent_ids: list[str] | None = Field(default=None, min_length=2, max_length=8)


class GroupMessage(BaseModel):
    """A message a person sends into a group chat."""

    content: str = Field(min_length=1, max_length=20_000)


def group_router(
    store: Store,
    people: People,
    bots: Bots,
    groups: GroupConversations,
    running: RunningAnswers,
) -> APIRouter:
    """Build the routes; `groups` makes the answers, `running` keeps them going."""
    router = APIRouter()

    # Macht aus dem Titel eine Zeile und lehnt einen leeren ab.
    def clean_group_title(raw: str) -> str:
        title = " ".join(raw.split())
        if not title:
            raise HTTPException(422, "Der Titel darf nicht leer sein")
        return title

    # In einen Gruppenchat dürfen nur Bots, die die Person selbst nutzen darf.
    def clean_group_members(agent_ids: list[str], person: Person) -> list[str]:
        if len(set(agent_ids)) != len(agent_ids):
            raise HTTPException(422, "Jeder Bot darf nur einmal im Gruppenchat sein.")
        for agent_id in agent_ids:
            if agent_id not in bots.profiles or not people.may_use(person, agent_id):
                raise HTTPException(422, f"Unbekannter Bot: {agent_id}")
        return list(agent_ids)

    # Ein Gruppenchat für die Seitenleiste, mit dem Anfang der letzten Nachricht als Vorschau.
    def group_json(group: Group) -> dict[str, object]:
        last = store.last_group_message(group.id)
        last_message = None
        if last is not None:
            last_message = {
                "role": last["role"],
                "agent_id": last["agent_id"],
                "content": str(last["content"])[:GROUP_LAST_PREVIEW],
            }
        return {
            "id": group.id,
            "title": group.title,
            "members": list(group.members),
            "created_at": group.created_at,
            "updated_at": group.updated_at,
            "last_message": last_message,
        }

    @router.get("/api/groups")
    def list_groups(request: Request) -> list[dict[str, object]]:
        person = person_of(request)
        return [
            group_json(group)
            for group in store.list_groups()
            if people.group_owner(group.id) == person
        ]

    # Legt einen Gruppenchat an. Er gehört nur der Person, die ihn anlegt.
    @router.post("/api/groups", status_code=201)
    def create_group(request: Request, body: GroupCreate) -> dict[str, object]:
        person = person_of(request)
        title = clean_group_title(body.title)
        members = clean_group_members(body.agent_ids, person)
        group = store.create_group(title, members)
        people.assign("group", group.id, person)
        return group_json(group)

    # Prüft erst Titel und Mitglieder, bevor etwas gespeichert wird. So bleibt bei einem Fehler
    # alles beim Alten.
    @router.patch("/api/groups/{group_id}")
    def update_group(request: Request, group_id: str, body: GroupUpdate) -> dict[str, object]:
        person = person_of(request)
        groups.get(group_id)
        title = clean_group_title(body.title) if body.title is not None else None
        members = (
            clean_group_members(body.agent_ids, person) if body.agent_ids is not None else None
        )
        if title is not None:
            store.rename_group(group_id, title)
        if members is not None:
            store.set_group_members(group_id, members)
        return group_json(groups.get(group_id))

    # Löscht den Gruppenchat, die Bots bleiben.
    @router.delete("/api/groups/{group_id}", status_code=204)
    async def delete_group(group_id: str) -> None:
        groups.get(group_id)
        await running.stop(group_id)
        store.delete_group(group_id)

    # Der ganze Verlauf eines Gruppenchats.
    @router.get("/api/groups/{group_id}/messages")
    def list_group_messages(request: Request, group_id: str) -> list[dict[str, Any]]:
        language = language_from(request)
        groups.get(group_id)
        return [localize_message(item, language) for item in store.list_group_messages(group_id)]

    # Speichert die Nachricht und lässt die Bots nacheinander antworten.
    @router.post("/api/groups/{group_id}/messages")
    async def send_group_message(
        request: Request, group_id: str, body: GroupMessage
    ) -> StreamingResponse:
        answer = groups.send(group_id, body.content, language_from(request))
        return event_response(running.start(group_id, answer))

    # Wie im einzelnen Chat: laufende Antworten wieder ansehen oder beenden.
    @router.get("/api/groups/{group_id}/answer")
    async def follow_group_answer(group_id: str) -> Response:
        answer = running.follow(group_id)
        return event_response(answer) if answer else Response(status_code=204)

    @router.delete("/api/groups/{group_id}/answer", status_code=204)
    async def stop_group_answer(group_id: str) -> None:
        await running.stop(group_id)

    return router
