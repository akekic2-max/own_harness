"""Routes for the bots themselves: show, create, change and delete them."""

from collections.abc import Mapping
from typing import Annotated

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from harness_api.access import person_of
from harness_api.agent_builder import AgentBuilder, AgentDraft, BuilderAnswer
from harness_api.agent_registry import (
    ProfileRegistry,
    add_custom_agent,
    save_custom_agent_tagline,
)
from harness_api.agent_view import AgentView
from harness_api.bot_turns import BotTurns
from harness_api.bots import Bots
from harness_api.config import Settings
from harness_api.conversations import Conversations
from harness_api.goal_book import GoalBook
from harness_api.group_conversations import GroupConversations
from harness_api.i18n import language_from
from harness_api.model_routes import ModelChoice
from harness_api.people import People, Person
from harness_api.slack_bots import SlackBots
from harness_api.standard_routines import ensure_default_routines
from harness_api.store import Store
from harness_api.uploads import decode_upload

AVATAR_LIMIT = 2 * 1024 * 1024
AVATAR_TYPES = {"png": "image/png", "jpg": "image/jpeg", "webp": "image/webp"}

# Welche Formen und Gesichter es gibt, weiß nur die Oberfläche. Der Server merkt sich die Auswahl
# als „form-gesicht“. Kennt die Oberfläche einen Namen nicht, zeigt sie die Figur zur ID.
Figure = Annotated[str, Field(pattern=r"^[a-z]{1,20}-[a-z]{1,20}$")]


class AgentUpdate(BaseModel):
    """A new display name, tagline or figure for an agent."""

    name: str | None = Field(default=None, max_length=200)
    tagline: str | None = Field(default=None, max_length=120)
    figure: Figure | None = None


class AvatarUpload(BaseModel):
    """An agent avatar sent by the browser, base64-encoded."""

    name: str = Field(default="", max_length=200)
    data: str = Field(max_length=14_000_000)


class DescriptionRequest(BaseModel):
    """What a new agent should do, written by the person."""

    description: str = Field(min_length=1, max_length=2000)


class DraftRequest(BaseModel):
    """The description plus the answers used to draft the new agent."""

    description: str = Field(min_length=1, max_length=2000)
    answers: list[BuilderAnswer] = Field(default_factory=list, max_length=8)


class NewAgent(BaseModel):
    """A custom agent created from a draft."""

    name: str = Field(min_length=1, max_length=60)
    tagline: str = Field(min_length=1, max_length=120)
    tagline_en: str | None = Field(default=None, max_length=120)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    instructions: str = Field(min_length=1, max_length=50_000)
    model: ModelChoice | None = None
    figure: Figure | None = None


def clean_agent_name(raw: str) -> str:
    """Collapse whitespace and enforce the 1 to 60 character agent name limit."""
    name = " ".join(raw.split())
    if not 1 <= len(name) <= 60:
        raise HTTPException(422, "Der Name muss 1 bis 60 Zeichen lang sein")
    return name


def clean_tagline(raw: str) -> str:
    """Collapse whitespace and refuse an empty tagline."""
    tagline = " ".join(raw.split())
    if not tagline:
        raise HTTPException(422, "Die Kurzbeschreibung darf nicht leer sein")
    return tagline


def image_kind(data: bytes) -> str | None:
    """Return the file extension when the bytes start like PNG, JPEG or WebP."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def agent_router(
    settings: Settings,
    store: Store,
    people: People,
    profiles: ProfileRegistry,
    bots: Bots,
    view: AgentView,
    turns: BotTurns,
    conversations: Conversations,
    groups: GroupConversations,
    slack: SlackBots,
    goals: GoalBook,
    builder: AgentBuilder,
    working: Mapping[str, int],
) -> APIRouter:
    """Build the routes; `working` counts the running turns of each bot."""
    router = APIRouter()

    @router.get("/api/agents")
    def list_agents(request: Request) -> list[dict[str, object]]:
        language = language_from(request)
        person = person_of(request)
        return [view.show(profile, person, language) for profile in bots.usable_by(person)]

    @router.get("/api/activity")
    def list_working_agents(request: Request) -> list[str]:
        """Return the ids of the person's bots that are working right now."""
        person = person_of(request)
        return [
            agent_id
            for agent_id, count in list(working.items())
            if count > 0 and agent_id in profiles and people.may_use(person, agent_id)
        ]

    # Neuer Bot, Schritt 1: Die KI stellt Rückfragen zur Beschreibung.
    @router.post("/api/agents/builder/questions")
    def builder_questions(body: DescriptionRequest) -> dict[str, list[str]]:
        return {"questions": builder.follow_up_questions(body.description)}

    # Neuer Bot, Schritt 2: Aus Beschreibung und Antworten wird ein Entwurf. Gespeichert wird
    # nichts.
    @router.post("/api/agents/builder/draft")
    def builder_draft(body: DraftRequest) -> AgentDraft:
        answers = [{"question": item.question, "answer": item.answer} for item in body.answers]
        return builder.draft_agent(body.description, answers)

    # Neuer Bot, Schritt 3: legt den geprüften Entwurf an, samt Besitzer, Modell, Figur und
    # Routinen.
    @router.post("/api/agents", status_code=201)
    def create_agent(request: Request, body: NewAgent) -> dict[str, object]:
        language = language_from(request)
        name = clean_agent_name(body.name)
        tagline = clean_tagline(body.tagline)
        if body.model is not None and body.model.provider not in turns.engines:
            raise HTTPException(422, "Unbekannter Anbieter")
        tagline_en = " ".join((body.tagline_en or "").split())
        profile = add_custom_agent(
            settings.data_dir,
            person_of(request).name,
            name=name,
            tagline=tagline,
            color=body.color.lower(),
            instructions=body.instructions,
            tagline_en=tagline_en,
        )
        people.assign("bot", profile.id, person_of(request))
        if body.model is not None:
            store.set_agent_model(
                profile.id, body.model.provider, body.model.model, body.model.effort
            )
        if body.figure is not None:
            store.set_agent_figure(profile.id, body.figure)
        profiles.reload()
        ensure_default_routines(store, profile.id, settings.dreaming_time, settings.heartbeat_time)
        return view.show(profile, person_of(request), language)

    # „working“ zählt auch, wenn ein anderer Bot ihn gerade etwas fragt.
    def _refuse_while_working(agent_id: str) -> None:
        answering = conversations.bot_is_answering(agent_id) or groups.bot_is_answering(agent_id)
        if answering or working.get(agent_id, 0) > 0:
            raise HTTPException(409, "Der Agent arbeitet gerade")

    # Ein Bot bleibt immer übrig, denn ohne Bot hätte die Oberfläche nichts zu zeigen.
    def _refuse_last_bot(person: Person) -> None:
        if len(bots.usable_by(person)) == 1:
            raise HTTPException(409, "Das ist dein letzter Bot. Leg zuerst einen neuen an.")

    # Löscht einen Bot mit allem, was zu ihm gehört. Nicht während er arbeitet, sonst schriebe er in
    # einen Ordner, den es nicht mehr gibt.
    @router.delete("/api/agents/{agent_id}", status_code=204)
    async def delete_agent(request: Request, agent_id: str) -> None:
        bots.get(agent_id)
        _refuse_last_bot(person_of(request))
        _refuse_while_working(agent_id)
        await slack.remove(agent_id)
        # Bis die Verbindung zu Slack zu ist, kann von dort noch eine Frage gekommen oder ein Bot
        # gelöscht worden sein.
        profile = bots.get(agent_id)
        _refuse_last_bot(person_of(request))
        _refuse_while_working(agent_id)
        profiles.remove(profile)
        store.delete_agent(agent_id)
        goals.forget_bot(agent_id)
        people.forget_bot(agent_id)
        for path in (settings.data_dir / "avatars").glob(f"{agent_id}.*"):
            path.unlink(missing_ok=True)

    # Ändert Name, Kurzbeschreibung oder Figur. Bei einem mitgelieferten Bot kommt die
    # Kurzbeschreibung aus seiner Vorlage und steht fest.
    @router.patch("/api/agents/{agent_id}")
    def update_agent(request: Request, agent_id: str, body: AgentUpdate) -> dict[str, object]:
        profile = bots.get(agent_id)
        name = None if body.name is None else clean_agent_name(body.name)
        if body.tagline is not None:
            tagline = clean_tagline(body.tagline)
            if not save_custom_agent_tagline(settings.data_dir, agent_id, tagline=tagline):
                raise HTTPException(409, "Die Kurzbeschreibung dieses Bots steht fest")
            profiles.reload()
            profile = bots.get(agent_id)
        if name is not None:
            store.set_agent_name(agent_id, name)
        if body.figure is not None:
            store.set_agent_figure(agent_id, body.figure)
        return view.show(profile, person_of(request), language_from(request))

    # Das eigene Bild eines Bots. Es liegt im Datenordner unter „avatars“ und ersetzt die Figur.
    @router.get("/api/agents/{agent_id}/avatar")
    def get_avatar(agent_id: str) -> FileResponse:
        bots.get(agent_id)
        ext = store.agent_settings(agent_id).avatar
        path = settings.data_dir / "avatars" / f"{agent_id}.{ext}" if ext else None
        if path is None or not path.is_file():
            raise HTTPException(404, "Kein Bild gesetzt")
        return FileResponse(path, media_type=AVATAR_TYPES.get(ext or "", "image/png"))

    # Der Typ wird am Inhalt erkannt, nicht am Dateinamen, denn der lässt sich beliebig wählen.
    @router.post("/api/agents/{agent_id}/avatar")
    def upload_avatar(request: Request, agent_id: str, body: AvatarUpload) -> dict[str, object]:
        profile = bots.get(agent_id)
        data = decode_upload(body.data)
        if len(data) > AVATAR_LIMIT:
            raise HTTPException(413, "Das Bild ist größer als 2 MB")
        ext = image_kind(data)
        if ext is None:
            raise HTTPException(422, "Nur PNG, JPEG oder WebP werden unterstützt")
        folder = settings.data_dir / "avatars"
        folder.mkdir(parents=True, exist_ok=True)
        for old in folder.glob(f"{agent_id}.*"):
            old.unlink(missing_ok=True)
        (folder / f"{agent_id}.{ext}").write_bytes(data)
        store.set_agent_avatar(agent_id, ext)
        return view.show(profile, person_of(request), language_from(request))

    # Danach zeigt die Oberfläche wieder die Figur.
    @router.delete("/api/agents/{agent_id}/avatar", status_code=204)
    def delete_avatar(agent_id: str) -> None:
        bots.get(agent_id)
        ext = store.agent_settings(agent_id).avatar
        if ext:
            (settings.data_dir / "avatars" / f"{agent_id}.{ext}").unlink(missing_ok=True)
        store.clear_agent_avatar(agent_id)

    return router
