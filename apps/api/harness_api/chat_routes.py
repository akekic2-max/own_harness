"""Routes for chats: list them, send messages and answer approval cards."""

import re
from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from harness_api.access import Permissions, person_of
from harness_api.approvals import Decision
from harness_api.bots import Bots
from harness_api.conversations import Conversations
from harness_api.i18n import Language, language_from, localize_chat_title, localize_message
from harness_api.people import People, Person
from harness_api.running_answers import RunningAnswers
from harness_api.sse import event_response
from harness_api.store import Chat, Store
from harness_api.uploads import decode_upload

UPLOAD_LIMIT = 10 * 1024 * 1024


class SendMessage(BaseModel):
    """A message a person sends to an agent, optionally with uploaded files."""

    content: str = Field(min_length=1, max_length=20_000)
    files: list[str] = Field(default_factory=list, max_length=10)


class ApprovalDecision(BaseModel):
    """The person's answer on an approval card; `always` also allows the tool from now on.

    `edited` brings the changed arguments as text in `args`, `responded` a `message` for the bot.
    """

    decision: Decision
    args: dict[str, str] = Field(default_factory=dict)
    message: str = Field(default="", max_length=20_000)


class RenameChat(BaseModel):
    """A new chat title."""

    title: str = Field(min_length=1, max_length=120)


class Upload(BaseModel):
    """A file attached in the composer, base64-encoded."""

    name: str = Field(min_length=1, max_length=200)
    data: str = Field(max_length=14_000_000)


def safe_filename(name: str) -> str:
    """Keep only a plain file name without path parts or odd characters."""
    base = re.sub(r"[^\w.\- ]", "_", name.replace("\\", "/").split("/")[-1]).strip(" .")
    return base[:120] or "datei"


def chat_router(
    store: Store,
    people: People,
    bots: Bots,
    permissions: Permissions,
    conversations: Conversations,
    running: RunningAnswers,
) -> APIRouter:
    """Build the routes; `conversations` makes the answers, `running` keeps them going."""
    router = APIRouter()

    # Einen freigeschalteten Bot nutzen mehrere. Jede Person sieht nur ihre eigenen Chats mit ihm.
    def own_chats(person: Person, agent_id: str) -> list[Chat]:
        bots.get(agent_id)
        chats = store.list_chats(agent_id)
        return [chat for chat in chats if people.chat_person(chat.id, agent_id) == person]

    def chat_json(chat: Chat, language: Language | str = "de") -> dict[str, str]:
        data = chat.public()
        data["title"] = localize_chat_title(data["title"], language)
        return data

    # Die Chats der Person mit diesem Bot.
    @router.get("/api/agents/{agent_id}/chats")
    def list_chats(request: Request, agent_id: str) -> list[dict[str, str]]:
        language = language_from(request)
        return [chat_json(c, language) for c in own_chats(person_of(request), agent_id)]

    # Merkt sich auch, wem der Chat gehört. Danach richten sich alle Rechte.
    @router.post("/api/agents/{agent_id}/chats", status_code=201)
    def create_chat(request: Request, agent_id: str) -> dict[str, str]:
        bots.get(agent_id)
        chat = store.create_chat(agent_id)
        people.assign("chat", chat.id, person_of(request))
        return chat_json(chat, language_from(request))

    # Löscht nur die Chats der Person, nicht die anderer Nutzer desselben Bots.
    @router.delete("/api/agents/{agent_id}/chats", status_code=204)
    async def delete_all_chats(request: Request, agent_id: str) -> None:
        for chat in own_chats(person_of(request), agent_id):
            await running.stop(chat.id)
            store.delete_chat(chat.id)

    # Nur der Titel ändert sich, der Verlauf bleibt.
    @router.patch("/api/chats/{chat_id}")
    def rename_chat(request: Request, chat_id: str, body: RenameChat) -> dict[str, str]:
        conversations.get(chat_id)
        store.rename_chat(chat_id, " ".join(body.title.split()))
        return chat_json(conversations.get(chat_id), language_from(request))

    # Legt einen Anhang in den Ordner des Bots. Gibt es den Namen schon, bekommt er eine Nummer,
    # damit nichts überschrieben wird.
    @router.post("/api/chats/{chat_id}/files", status_code=201)
    def upload_file(chat_id: str, body: Upload) -> dict[str, str]:
        chat = conversations.get(chat_id)
        data = decode_upload(body.data)
        if len(data) > UPLOAD_LIMIT:
            raise HTTPException(413, "Die Datei ist größer als 10 MB")
        folder = bots.workspace(chat.agent_id) / "uploads"
        folder.mkdir(exist_ok=True)
        name = safe_filename(body.name)
        target = folder / name
        counter = 1
        while target.exists():
            target = folder / f"{target.stem.rsplit('-', 1)[0]}-{counter}{target.suffix}"
            counter += 1
        target.write_bytes(data)
        return {"path": f"uploads/{target.name}", "name": target.name}

    # Löscht einen Chat mit seinem Verlauf. Eine laufende Antwort endet vorher.
    @router.delete("/api/chats/{chat_id}", status_code=204)
    async def delete_chat(chat_id: str) -> None:
        conversations.get(chat_id)
        await running.stop(chat_id)
        store.delete_chat(chat_id)

    @router.get("/api/chats/{chat_id}/messages")
    def list_messages(request: Request, chat_id: str) -> list[dict[str, Any]]:
        language = language_from(request)
        conversations.get(chat_id)
        return [localize_message(item, language) for item in store.list_messages(chat_id)]

    # Speichert die Nachricht und liefert die Antwort Stück für Stück. Bei Anhängen sieht die
    # Person nur die Namen, der Bot bekommt die Pfade.
    @router.post("/api/chats/{chat_id}/messages")
    async def send_message(request: Request, chat_id: str, body: SendMessage) -> StreamingResponse:
        answer = await conversations.send(chat_id, body.content, body.files, language_from(request))
        return event_response(running.start(chat_id, answer))

    # Wer zurückkommt, sieht die laufende Antwort von Anfang an und dann weiter. 204 heißt: Hier
    # antwortet gerade niemand.
    @router.get("/api/chats/{chat_id}/answer")
    async def follow_answer(chat_id: str) -> Response:
        answer = running.follow(chat_id)
        return event_response(answer) if answer else Response(status_code=204)

    @router.delete("/api/chats/{chat_id}/answer", status_code=204)
    async def stop_answer(chat_id: str) -> None:
        await running.stop(chat_id)

    # Alle offenen Freigaben der Person, auch aus täglichen Läufen.
    @router.get("/api/approvals")
    def list_pending_approvals(request: Request) -> list[dict[str, Any]]:
        person = person_of(request)
        language = language_from(request)
        return [
            {**item, "chat_title": localize_chat_title(item["chat_title"], language)}
            for item in store.pending_approvals()
            if item["agent_id"] in bots.profiles and permissions.sees_chat(person, item["chat_id"])
        ]

    @router.post("/api/chats/{chat_id}/approvals/{approval_id}")
    async def decide_approval(
        request: Request, chat_id: str, approval_id: str, body: ApprovalDecision
    ) -> StreamingResponse:
        """Store one decision; the turn continues once its whole batch is decided."""
        answer = await conversations.decide(
            chat_id,
            approval_id,
            person_of(request),
            body.decision,
            body.args,
            body.message,
            language_from(request),
        )
        return event_response(running.start(chat_id, answer))

    # Beantwortet die letzte Frage neu.
    @router.post("/api/chats/{chat_id}/regenerate")
    async def regenerate(request: Request, chat_id: str) -> StreamingResponse:
        answer = await conversations.regenerate(chat_id, language_from(request))
        return event_response(running.start(chat_id, answer))

    return router
