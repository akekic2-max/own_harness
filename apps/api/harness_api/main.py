"""HTTP API of the marketing harness."""

import asyncio
import base64
import binascii
import json
import logging
import mimetypes
import re
import secrets
import shutil
import uuid
from collections import Counter
from collections.abc import AsyncGenerator, AsyncIterator, Mapping
from contextlib import aclosing, asynccontextmanager, suppress
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from time import monotonic
from typing import Annotated, Any, Literal
from urllib.parse import urlsplit

from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from pydantic import BaseModel, Field, field_validator
from starlette.exceptions import HTTPException as StarletteHTTPException

from harness_api import oauth
from harness_api.access import Permissions, PersonMiddleware, person_of
from harness_api.activity import TrackedEngine
from harness_api.agent_builder import AgentBuilder, AgentDraft, GoalAssist
from harness_api.agent_registry import (
    ProfileRegistry,
    add_custom_agent,
    delete_custom_agent,
    load_custom_agents,
    save_custom_agent_ui_translation,
)
from harness_api.app_keys import accepts_key
from harness_api.approvals import Decision, card_changes
from harness_api.brand import (
    BrandProfileBuilder,
    edit_brand_profile,
    load_brand_profile,
    localize_brand_profile,
    refresh_brand_profile,
)
from harness_api.brand_edits import BrandChanges
from harness_api.buffers import delete_project_buffer, open_project_notes
from harness_api.chat_models import chat_model, default_model, provider_default
from harness_api.config import Settings, load_settings
from harness_api.consult import ConsultBot, ConsultService, consult_message
from harness_api.curator import (
    CuratorRunner,
    RevertError,
    curator_settings,
    revert_knowledge_change,
    save_curator_settings,
)
from harness_api.engine import AgentEngine, EngineEvent, McpServer, TurnRequest
from harness_api.engine.deep_agents import DeepAgentsEngine, ModelFactory
from harness_api.fal_collector import FalCollector
from harness_api.fal_orders import APP_KEY, ORDER_TOOL, OrderBook
from harness_api.flagging import build_flag_tool
from harness_api.goal_updates import build_goal_update_tool
from harness_api.goals import (
    Goal,
    GoalCreate,
    GoalInput,
    GoalUpdate,
    delete_goal,
    list_goals,
    update_goal,
    write_goal,
)
from harness_api.group_chat import build_group_prompt, find_mentions, profile_tagline
from harness_api.i18n import Language, language_from, localize_chat_title, tr
from harness_api.knowledge import (
    KnowledgeError,
    add_document,
    delete_document,
    document_file,
    document_text,
    fachwissen_overview,
    fachwissen_text,
    list_documents,
    read_bot_memory,
    read_rules,
    reset_bot_memory,
    write_bot_memory,
    write_rules,
)
from harness_api.knowledge_origin import DELETED_BOT, KnowledgeOrigin, readable_source
from harness_api.model_access import OPENCODE
from harness_api.people import People, Person
from harness_api.people_routes import people_router
from harness_api.profiles import AgentProfile, default_owner, localized_ui
from harness_api.providers import LABELS, Providers
from harness_api.routines import (
    CUSTOM_KIND,
    DREAMING_DELETE_ERROR,
    DREAMING_KIND,
    HEARTBEAT_DELETE_ERROR,
    HEARTBEAT_KIND,
    TIME_PATTERN,
    RoutineRunner,
    ensure_default_routines,
    run_scheduler,
)
from harness_api.setup_routes import ModelBuilder, setup_router
from harness_api.skill_routes import skill_router
from harness_api.store import (
    Chat,
    GoalUpdateRecord,
    Group,
    KnowledgeChange,
    KnowledgeFlag,
    Routine,
    Store,
)
from harness_api.tools import (
    app_name_from_url,
    custom_key,
    fetch_icon,
    find_by_url,
    load_catalog,
    server_config,
)
from harness_api.updates import Updates, update_files, update_router
from harness_api.workspace import list_skills, prepare_workspace


class ConnectApp(BaseModel):
    """Where the app sends the person after the login: the interface on their own device."""

    ui_origin: str = Field(pattern=r"^http://(localhost|127\.0\.0\.1)(:\d{1,5})?$")


class AppKey(BaseModel):
    """The API key of an app that is connected without a login."""

    key: str = Field(min_length=1, max_length=400, pattern=r"^[\x21-\x7e]+$")


class LoginResult(BaseModel):
    """What an app hands back after its login."""

    state: str = Field(max_length=200)
    code: str = Field(default="", max_length=4000)


class ConnectByUrl(ConnectApp):
    """A remote MCP server the person connects by its URL."""

    url: str = Field(pattern=r"^https://", max_length=500)
    name: str = Field(default="", max_length=60)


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


class ModelChoice(BaseModel):
    """The provider, model and thinking effort an agent runs on; empty model means AGENT_MODEL."""

    provider: str = Field(max_length=30)
    model: str = Field(default="", max_length=120)
    effort: str | None = Field(default=None, max_length=20)


class RenameChat(BaseModel):
    """A new chat title."""

    title: str = Field(min_length=1, max_length=120)


class Upload(BaseModel):
    """A file attached in the composer, base64-encoded."""

    name: str = Field(min_length=1, max_length=200)
    data: str = Field(max_length=14_000_000)


# Welche Formen und Gesichter es gibt, weiß nur die Oberfläche. Der Server merkt sich die Auswahl
# als „form-gesicht“. Kennt die Oberfläche einen Namen nicht, zeigt sie die Figur zur ID.
Figure = Annotated[str, Field(pattern=r"^[a-z]{1,20}-[a-z]{1,20}$")]


class AgentUpdate(BaseModel):
    """A new display name or figure for an agent."""

    name: str | None = Field(default=None, max_length=200)
    figure: Figure | None = None


class AvatarUpload(BaseModel):
    """An agent avatar sent by the browser, base64-encoded."""

    name: str = Field(default="", max_length=200)
    data: str = Field(max_length=14_000_000)


class Instructions(BaseModel):
    """The agent's instructions.md content."""

    content: str = Field(max_length=100_000)


class Memory(BaseModel):
    """The agent's learned-memory file content."""

    content: str = Field(max_length=100_000)


class Rules(BaseModel):
    """The company rules every agent follows in each conversation."""

    content: str = Field(max_length=50_000)


class KnowledgeUpload(BaseModel):
    """A knowledge document sent by the browser, base64-encoded."""

    name: str = Field(min_length=1, max_length=200)
    data: str = Field(max_length=28_000_000)


class DescriptionRequest(BaseModel):
    """What a new agent should do, written by the person."""

    description: str = Field(min_length=1, max_length=2000)


class BuilderAnswer(BaseModel):
    """One answered follow-up question from the builder model."""

    question: str = Field(max_length=500)
    answer: str = Field(default="", max_length=1000)


class DraftRequest(BaseModel):
    """The description plus the answers used to draft the new agent."""

    description: str = Field(min_length=1, max_length=2000)
    answers: list[BuilderAnswer] = Field(default_factory=list, max_length=8)


class GoalAssistRequest(BaseModel):
    """The person's goal in one sentence, optional desired outcome and answers for a draft."""

    title: str = Field(min_length=1, max_length=500)
    desired_outcome: str = Field(default="", max_length=1000)
    answers: list[BuilderAnswer] = Field(default_factory=list, max_length=5)

    # Der Titel wird eine Dateikennung und eine Überschrift, deshalb passt nur eine Zeile.
    @field_validator("title")
    @classmethod
    def _one_line(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if not cleaned:
            msg = "title must not be empty"
            raise ValueError(msg)
        return cleaned


class GoalAnswer(BaseModel):
    """The person's answer to a question the bot asked about a goal."""

    answer: str = Field(max_length=2000)

    # Eine leere Antwort würde den Bot ohne neue Angaben noch einmal starten.
    @field_validator("answer")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            msg = "answer must not be empty"
            raise ValueError(msg)
        return cleaned


class NewAgent(BaseModel):
    """A custom agent created from a draft."""

    name: str = Field(min_length=1, max_length=60)
    tagline: str = Field(min_length=1, max_length=120)
    tagline_en: str | None = Field(default=None, max_length=120)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    suggestions: list[Annotated[str, Field(max_length=200)]] = Field(
        default_factory=list, max_length=6
    )
    suggestions_en: list[Annotated[str, Field(max_length=200)]] = Field(
        default_factory=list, max_length=6
    )
    instructions: str = Field(min_length=1, max_length=50_000)
    goals: list[GoalInput] = Field(default_factory=list, max_length=5)
    model: ModelChoice | None = None
    figure: Figure | None = None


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


class FlagUpdate(BaseModel):
    """A manual status change of one knowledge flag."""

    status: Literal["verworfen", "offen"]


class CuratorConfig(BaseModel):
    """Optional changes to the curator's daily schedule."""

    time: str | None = Field(default=None, pattern=TIME_PATTERN)
    enabled: bool | None = None


HISTORY_LIMIT = 12_000
KNOWN_EFFORTS = ("none", "minimal", "low", "medium", "high", "xhigh", "max")
UPLOAD_LIMIT = 10 * 1024 * 1024
AVATAR_LIMIT = 2 * 1024 * 1024
TRANSLATION_FAILURE_SECONDS = 600.0
AVATAR_TYPES = {"png": "image/png", "jpg": "image/jpeg", "webp": "image/webp"}
# Deep Agents keeps offloaded tool output and summarised history in these folders.
LIBRARY_EXCLUDED_TOP = {
    "skills",
    "subagents",
    "memories",
    "large_tool_results",
    "conversation_history",
}
LIBRARY_EXCLUDED_FILES = {"instructions.md", "agent.json"}
IMAGE_SUFFIXES = {
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".gif",
    # No .svg: SVG can carry script and would be served inline from the API origin.
    ".bmp",
    ".avif",
    ".ico",
    ".tif",
    ".tiff",
    ".heic",
    ".heif",
    ".apng",
}
# Only these are assets for the library; plain text, Markdown and data files are
# the agent's working notes and stay hidden, except for finished drafts.
DOCUMENT_SUFFIXES = {
    ".pdf",
    ".doc",
    ".docx",
    ".odt",
    ".rtf",
    ".csv",
    ".xls",
    ".xlsx",
    ".ods",
    ".ppt",
    ".pptx",
    ".odp",
}
MEDIA_SUFFIXES = {
    ".mp4",
    ".mov",
    ".webm",
    ".m4v",
    ".mkv",
    ".ogv",
    ".avi",
    ".mp3",
    ".wav",
    ".m4a",
    ".ogg",
}
GROUP_REPLY_LIMIT = 4
GROUP_LAST_PREVIEW = 120
ASSIST_CONTEXT_LIMIT = 6000
GOAL_SLUG_PATTERN = r"^[a-z0-9_-]+$"
GOAL_STATUS_ORDER = {
    "waiting": 0,
    "active": 1,
    "paused": 2,
    "completed": 3,
    "abandoned": 4,
}


def make_engines(settings: Settings, checkpointer: AsyncSqliteSaver) -> dict[str, AgentEngine]:
    """Build one Deep Agents engine per model provider."""
    return {key: DeepAgentsEngine(settings, checkpointer, provider=key) for key in LABELS}


def with_history(message: str, history: list[dict[str, Any]]) -> str:
    """Prefix a message with the chat so far, for a fresh thread after a model switch."""
    lines: list[str] = []
    for item in history:
        if item["error"] and not item["content"]:
            continue
        speaker = "Nutzer" if item["role"] == "user" else "Agent"
        lines.append(f"{speaker}: {item['content']}")
    transcript = "\n\n".join(lines)[-HISTORY_LIMIT:]
    if not any(item["role"] == "assistant" and item["content"] for item in history):
        return message
    return (
        "Bisheriger Verlauf dieses Chats (mit einem anderen Modell geführt):\n"
        f"<verlauf>\n{transcript}\n</verlauf>\n\nNeue Nachricht:\n{message}"
    )


def safe_filename(name: str) -> str:
    """Keep only a plain file name without path parts or odd characters."""
    base = re.sub(r"[^\w.\- ]", "_", name.replace("\\", "/").split("/")[-1]).strip(" .")
    return base[:120] or "datei"


def clean_agent_name(raw: str) -> str:
    """Collapse whitespace and enforce the 1 to 60 character agent name limit."""
    name = " ".join(raw.split())
    if not 1 <= len(name) <= 60:
        raise HTTPException(422, "Der Name muss 1 bis 60 Zeichen lang sein")
    return name


def image_kind(data: bytes) -> str | None:
    """Return the file extension when the bytes start like PNG, JPEG or WebP."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def library_excluded(rel: Path) -> bool:
    """Whether a workspace-relative path is hidden from the library and file download."""
    if any(part.startswith(".") for part in rel.parts):
        return True
    if len(rel.parts) == 1 and rel.name in LIBRARY_EXCLUDED_FILES:
        return True
    return rel.parts[0] in LIBRARY_EXCLUDED_TOP


# Der Bot nennt fertige Dateien im Text seines Berichts, z. B. „/entwuerfe/plan.md“.
MENTIONED_FILE = re.compile(r"(?:[\w-][\w.-]*/)+[\w.-]*\w")


def mentioned_files(workspace: Path, text: str) -> list[str]:
    """Return the existing files a report mentions that the person may open, without repeats."""
    root = workspace.resolve()
    found: list[str] = []
    for name in MENTIONED_FILE.findall(text):
        path = (root / name).resolve()
        try:
            if not path.is_relative_to(root) or not path.is_file():
                continue
        except OSError:  # Teile langer Links sind als Dateiname zu lang.
            continue
        rel = path.relative_to(root)
        if not library_excluded(rel) and rel.as_posix() not in found:
            found.append(rel.as_posix())
    return found


# Fertige Texte legt der Bot als Markdown unter „entwuerfe“ ab. Nur dort zählt Markdown als
# Dokument, damit seine Notizen an anderen Stellen verborgen bleiben.
def file_kind(rel: Path) -> str:
    """Classify a workspace-relative library file as image, document, media or other."""
    suffix = rel.suffix.lower()
    if suffix == ".md" and rel.parts[0] == "entwuerfe":
        return "document"
    if suffix in IMAGE_SUFFIXES:
        return "image"
    if suffix in DOCUMENT_SUFFIXES:
        return "document"
    if suffix in MEDIA_SUFFIXES:
        return "media"
    return "other"


def agent_json(
    profile: AgentProfile,
    model: dict[str, str | None],
    name: str | None = None,
    avatar_url: str | None = None,
    language: Language | str = "de",
) -> dict[str, object]:
    """Return what the frontend shows about an agent in the requested UI language."""
    ui = localized_ui(profile.template, language)
    return {
        "model": model,
        "id": profile.id,
        "name": name or profile.name,
        "avatar_url": avatar_url,
        "owner": profile.owner,
        "custom": profile.custom,
        "template": {
            "key": profile.template.key,
            "label": ui.get("label", profile.template.key),
            "tagline": ui.get("tagline", profile.template.config.get("description", "")),
            "color": ui.get("color", "#525252"),
            "suggestions": ui.get("suggestions", []),
        },
        "skills": [s.name for s in list_skills(profile.template.path)],
    }


logger = logging.getLogger(__name__)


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


def sse(event: str, data: Mapping[str, object]) -> str:
    """Format one server-sent event."""
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def create_app(
    settings: Settings | None = None,
    engine: AgentEngine | None = None,
    engines: dict[str, AgentEngine] | None = None,
    providers: Providers | None = None,
    builder: AgentBuilder | None = None,
    brand_builder: BrandProfileBuilder | None = None,
    curator_model_factory: ModelFactory | None = None,
    setup_model: ModelBuilder = chat_model,
) -> FastAPI:
    """Build the FastAPI app; tests pass their own settings, engines, provider source and builders.

    `engine` replaces the OpenCode provider's engine, `engines` sets engines by provider and
    `curator_model_factory` and `setup_model` inject scripted models for the curator and onboarding.
    """
    settings = settings or load_settings()
    profiles = ProfileRegistry(settings.team_file, settings.templates_dir, settings.data_dir)
    builder_source = builder or AgentBuilder(settings)
    brand_source = brand_builder or BrandProfileBuilder(settings)
    store = Store(settings.data_dir / "harness.sqlite")
    admin_name = settings.admin_name or default_owner(settings.team_file)
    people = People(store.path, admin_name, settings.access_code)
    permissions = Permissions(people, store)
    catalog = load_catalog(settings.catalog_file)
    provider_source = providers or Providers(settings)
    injected = {**({OPENCODE: engine} if engine else {}), **(engines or {})}
    holder: dict[str, AgentEngine] = {}
    working: Counter[str] = Counter()
    busy: set[str] = set()
    group_busy: set[str] = set()
    translation_failed_until: dict[str, float] = {}

    # Zählt mit, welche Bots gerade arbeiten. Daraus weiß die Oberfläche, wessen Figur wach ist.
    def tracked(engines: Mapping[str, AgentEngine]) -> dict[str, AgentEngine]:
        return {name: TrackedEngine(item, working) for name, item in engines.items()}

    # Das Modell eines Bots: das gewählte oder, ohne gültige Wahl, das Standardmodell.
    def model_choice(agent_id: str) -> dict[str, str | None]:
        saved = store.agent_model(agent_id)
        if saved and saved[0] in holder:
            return {"provider": saved[0], "model": saved[1], "effort": saved[2]}
        provider = default_model(settings, settings.agent_model).provider
        return {"provider": provider, "model": "", "effort": None}

    def ensure_custom_english(profile: AgentProfile) -> AgentProfile:
        """Translate a custom bot's UI texts once on first English request and cache them."""
        english = profile.template.ui.get("en")
        en = english if isinstance(english, dict) else {}
        if en.get("tagline") and en.get("suggestions"):
            return profile
        record = next(
            (agent for agent in load_custom_agents(settings.data_dir) if agent.id == profile.id),
            None,
        )
        if record is None:
            return profile
        if record.tagline_en and record.suggestions_en:
            profiles.reload()
            return profiles[profile.id] if profile.id in profiles else profile
        if monotonic() < translation_failed_until.get(profile.id, 0.0):
            return profile
        try:
            translated = builder_source.translate_ui(record.tagline, record.suggestions)
        except Exception:  # noqa: BLE001 - a failed translation must not break the request
            logger.warning("Agent UI translation failed for %s", profile.id, exc_info=True)
            translated = None
        if translated is None:
            translation_failed_until[profile.id] = monotonic() + TRANSLATION_FAILURE_SECONDS
            return profile
        save_custom_agent_ui_translation(
            settings.data_dir,
            profile.id,
            tagline_en=translated.tagline_en,
            suggestions_en=translated.suggestions_en,
        )
        translation_failed_until.pop(profile.id, None)
        profiles.reload()
        return profiles[profile.id] if profile.id in profiles else profile

    # Alles, was die Oberfläche über einen Bot zeigt. Eigener Name und eigenes Bild gehen vor.
    def public_agent(
        profile: AgentProfile, person: Person, language: Language | str = "de"
    ) -> dict[str, object]:
        owner = people.bot_owner(profile.id)
        profile = replace(profile, owner=owner.name)
        if language == "en" and profile.custom:
            profile = ensure_custom_english(profile)
        overrides = store.agent_settings(profile.id)
        avatar_url = None
        if overrides.avatar:
            avatar = settings.data_dir / "avatars" / f"{profile.id}.{overrides.avatar}"
            if avatar.is_file():
                avatar_url = f"/api/agents/{profile.id}/avatar?v={avatar.stat().st_mtime_ns}"
        shown = agent_json(profile, model_choice(profile.id), overrides.name, avatar_url, language)
        return {**shown, "owned": owner == person, "figure": overrides.figure}

    # Die folgenden Helfer holen etwas anhand seiner ID und melden sonst „nicht gefunden“.
    def profile_or_404(agent_id: str) -> AgentProfile:
        if agent_id not in profiles:
            raise HTTPException(404, "Agent nicht gefunden")
        return profiles[agent_id]

    # Der Name, den die Person ihrem Bot gegeben hat, sonst der aus der Vorlage.
    def agent_display_name(agent_id: str) -> str:
        profile = profiles.get(agent_id)
        if profile is None:
            return DELETED_BOT
        return store.agent_settings(profile.id).name or profile.name

    # Einen freigeschalteten Bot nutzen mehrere. Jede Person sieht nur ihre eigenen Chats mit ihm.
    def own_chats(person: Person, agent_id: str) -> list[Chat]:
        profile_or_404(agent_id)
        chats = store.list_chats(agent_id)
        return [chat for chat in chats if people.chat_person(chat.id, agent_id) == person]

    def chat_or_404(chat_id: str) -> Chat:
        chat = store.get_chat(chat_id)
        if chat is None:
            raise HTTPException(404, "Chat nicht gefunden")
        return chat

    # Prüft auch den Bot, damit niemand über einen fremden Bot an die Routine kommt.
    def routine_or_404(agent_id: str, routine_id: str) -> Routine:
        routine = store.get_routine(routine_id)
        if routine is None or routine.agent_id != agent_id:
            raise HTTPException(404, "Routine nicht gefunden")
        return routine

    # Die verbundenen Apps eines Bots, mit frischer Anmeldung. Hier treffen sich die gespeicherte
    # Verbindung und die Angaben aus mcp_catalog.json. Lässt sich eine Anmeldung nicht erneuern,
    # fehlt nur diese App.
    async def mcp_servers(agent_id: str) -> dict[str, McpServer]:
        servers = {}
        for key, values in store.connections(agent_id).items():
            if oauth.expiring(values):
                try:
                    values = await oauth.refresh(values)
                    store.save_connection(agent_id, key, values)
                except Exception:  # noqa: BLE001 - a broken app must not block the chat
                    logger.warning("Could not refresh token for %s", key, exc_info=True)
                    continue
            entry = catalog.get(key)
            servers[key] = McpServer(
                values.get("name", key),
                server_config(values),
                tuple(entry.no_approval) if entry else (),
                tuple(entry.tools) if entry else (),
                tuple(entry.library_tools) if entry else (),
                entry.hint if entry else "",
            )
        return servers

    async def turn_request_for(
        profile: AgentProfile,
        message: str,
        thread_id: str,
        resume: bool,
        *,
        person: Person | None = None,
        consulted_by: str | None = None,
        heartbeat: bool = False,
        language: str = "de",
        can_approve: bool = False,
        batch: list[dict[str, Any]] | None = None,
    ) -> tuple[str, TurnRequest]:
        """Build the provider and engine request for one turn of an agent profile.

        `person` is who chats; only then the bot may ask other bots. `batch` holds the decided
        approvals of a paused turn, which then continues.
        """
        choice = model_choice(profile.id)
        provider = choice["provider"] or OPENCODE
        can_consult = person is not None and consulted_by is None
        consult = consult_service_for(profile, person) if can_consult else None
        workspace = prepare_workspace(settings.data_dir, profile)
        servers = await mcp_servers(profile.id)
        orders = OrderBook(store, profile.id) if APP_KEY in servers else None
        allowed = frozenset(item["tool"] for item in store.allowed_tools(profile.id))
        # Solange eine Bestellung offen ist, gilt „Immer“ nicht: Sonst könnte ein täglicher Lauf
        # dasselbe Bild unbemerkt ein zweites Mal bestellen.
        if orders is not None and orders.open():
            allowed -= {ORDER_TOOL}
        request = TurnRequest(
            profile=profile,
            workspace=workspace,
            thread_id=thread_id,
            resume=resume,
            message=message,
            mcp_servers=servers,
            model=choice["model"] or None,
            effort=choice["effort"],
            consult=consult,
            consulted_by=consulted_by,
            flags=build_flag_tool(profile.id, store),
            goal_updates=(
                build_goal_update_tool(profile.id, store, workspace) if heartbeat else None
            ),
            language=language,
            allowed_tools=allowed,
            can_approve=can_approve,
            decisions={item["id"]: item for item in batch} if batch else None,
            paused_tools=frozenset(item["tool"] for item in batch or ()),
            orders=orders,
        )
        return provider, request

    def consult_bots(profile: AgentProfile, person: Person) -> tuple[ConsultBot, ...]:
        """Return the bots one bot may ask: same owner, and open to the person chatting."""
        owner = people.bot_owner(profile.id)
        return tuple(
            ConsultBot(id=other.id, name=other.name, tagline=profile_tagline(other))
            for other in profiles.values()
            if other.id != profile.id
            and people.bot_owner(other.id) == owner
            and people.may_use(person, other.id)
        )

    def consult_service_for(profile: AgentProfile, person: Person) -> ConsultService:
        """Build the consult dependency for one asking bot."""
        return ConsultService(bots=consult_bots(profile, person), run=run_consult)

    async def run_consult(asking: AgentProfile, target: ConsultBot, question: str) -> str:
        """Run a consult on the target bot in a fresh thread and return its answer."""
        profile = profiles.get(target.id)
        if profile is None:
            msg = "Bot nicht gefunden"
            raise RuntimeError(msg)
        provider, request = await turn_request_for(
            profile,
            consult_message(asking.name, asking.owner, question),
            str(uuid.uuid4()),
            False,
            consulted_by=asking.name,
        )
        engine = holder.get(provider)
        if engine is None:
            msg = f"Kein Agent für Anbieter {provider}."
            raise RuntimeError(msg)
        parts: list[str] = []
        error: str | None = None
        async for event in engine.run(request):
            if event.kind == "text":
                parts.append(event.text)
            elif event.kind == "error":
                error = event.text
        if error is not None:
            raise RuntimeError(error)
        answer = "".join(parts).strip()
        if not answer:
            msg = "Keine Antwort erhalten."
            raise RuntimeError(msg)
        return answer

    async def turn_request(
        chat: Chat,
        message: str,
        history: list[dict[str, Any]],
        *,
        heartbeat: bool = False,
        language: str = "de",
        batch: list[dict[str, Any]] | None = None,
    ) -> tuple[str, TurnRequest]:
        """Build the engine request for one chat turn, including a model-switch reset."""
        person = people.chat_person(chat.id, chat.agent_id)
        # Der Bot soll die Person kennen, mit der er spricht, nicht nur seinen Besitzer.
        profile = replace(profile_or_404(chat.agent_id), owner=person.name)
        choice = model_choice(profile.id)
        provider = choice["provider"] or OPENCODE
        if chat.started and chat.engine != provider:
            store.reset_thread(chat.id, force=True)
            chat = chat_or_404(chat.id)
        if not chat.started:
            message = with_history(message, history)
        return await turn_request_for(
            profile,
            message,
            chat.thread_id,
            chat.started,
            person=person,
            heartbeat=heartbeat,
            language=language,
            can_approve=True,
            batch=batch,
        )

    async def fresh_turn_request(
        profile: AgentProfile, message: str, language: str = "de"
    ) -> tuple[str, TurnRequest]:
        """Build the engine request for one group answer on a fresh thread."""
        return await turn_request_for(profile, message, str(uuid.uuid4()), False, language=language)

    async def run_chat_turn(
        chat: Chat, message: str, heartbeat: bool = False
    ) -> tuple[str, str | None]:
        """Run one turn to completion in a chat and return its stored answer and error."""
        busy.add(chat.id)
        try:
            provider, request = await turn_request(chat, message, [], heartbeat=heartbeat)
        except BaseException:
            busy.discard(chat.id)
            raise
        try:
            async for _ in _stream_turn(holder[provider], store, chat.id, provider, request, busy):
                pass
        finally:
            busy.discard(chat.id)
        messages = store.list_messages(chat.id)
        if not messages:
            return "", "Keine Antwort erhalten"
        last = messages[-1]
        error = last.get("error")
        return str(last.get("content") or ""), str(error) if error else None

    async def start_turn(
        chat: Chat,
        message: str,
        history: list[dict[str, Any]],
        language: str = "de",
        batch: list[dict[str, Any]] | None = None,
        heartbeat: bool = False,
    ) -> StreamingResponse:
        """Build the turn request and stream its events to the browser."""
        busy.add(chat.id)
        try:
            provider, request = await turn_request(
                chat, message, history, language=language, batch=batch, heartbeat=heartbeat
            )
        except BaseException:
            busy.discard(chat.id)
            raise
        return StreamingResponse(
            _stream_turn(holder[provider], store, chat.id, provider, request, busy),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    # --- Gruppenchats: Helfer und Ablauf einer Runde ---
    def group_or_404(group_id: str) -> Group:
        group = store.get_group(group_id)
        if group is None:
            raise HTTPException(404, "Gruppenchat nicht gefunden")
        return group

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
            if agent_id not in profiles or not people.may_use(person, agent_id):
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

    async def stream_group_turn(
        group: Group, content: str, language: str = "de"
    ) -> AsyncIterator[str]:
        """Run the bot answers for one group message and stream their events."""
        try:
            # Bots, die der Person inzwischen entzogen wurden, antworten nicht mehr.
            person = people.group_owner(group.id)
            member_ids = [item for item in group.members if people.may_use(person, item)]
            if not member_ids:
                return
            member_profiles = [
                profiles[agent_id] for agent_id in member_ids if agent_id in profiles
            ]
            queue = find_mentions(content, member_profiles)
            if not queue:
                last = store.last_group_speaker(group.id)
                queue = [last if last in member_ids else member_ids[0]]
            replies = 0
            last_speaker: str | None = None
            while queue and replies < GROUP_REPLY_LIMIT:
                agent_id = queue.pop(0)
                if agent_id == last_speaker:
                    continue
                profile = profile_or_404(agent_id)
                prompt = build_group_prompt(
                    title=group.title,
                    owner=person.name,
                    speaker=profile,
                    members=member_profiles,
                    messages=store.list_group_messages(group.id),
                )
                provider, request = await fresh_turn_request(
                    replace(profile, owner=person.name), prompt, language
                )
                yield sse("turn", {"agent_id": agent_id, "name": profile.name})
                state: dict[str, Any] = {}
                async with aclosing(
                    _stream_group_bot(holder[provider], store, group.id, agent_id, request, state)
                ) as chunks:
                    async for chunk in chunks:
                        yield chunk
                replies += 1
                last_speaker = agent_id
                yield sse("turn_done", {"agent_id": agent_id, "error": state.get("error")})
                answer = str(state.get("answer") or "")
                for mentioned in find_mentions(answer, member_profiles):
                    if mentioned != agent_id and mentioned not in queue:
                        queue.append(mentioned)
            yield sse("done", {"replies": replies, "limit_reached": bool(queue)})
        finally:
            group_busy.discard(group.id)

    # Chats täglicher Läufe haben keinen eigenen Eintrag, sie gehören dem Besitzer des Bots. Deshalb
    # entscheidet hier dieselbe Regel wie beim Öffnen eines Chats.
    def private_chats() -> frozenset[str]:
        """Return the ids of all chats and groups of the members, which only they may read."""
        chats = {
            chat.id
            for chat in store.list_all_chats()
            if not people.chat_person(chat.id, chat.agent_id).is_admin
        }
        groups = {
            group.id for group in store.list_groups() if not people.group_owner(group.id).is_admin
        }
        return frozenset(chats | groups)

    runner = RoutineRunner(
        store=store,
        settings=settings,
        profiles=profiles,
        busy=busy,
        execute_turn=run_chat_turn,
        is_resting=people.is_resting,
    )
    curator_runner = CuratorRunner(
        store=store,
        settings=settings,
        agent_name=agent_display_name,
        model_factory=curator_model_factory,
        private_chats=private_chats,
    )

    # Läuft beim Start und beim Beenden der App: Routinen anlegen, die Verbindungen zu den Modellen
    # öffnen und den Zeitplan starten. Tests geben eigene Engines mit und brauchen keinen Zeitplan.
    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        for profile in list(profiles.values()):
            ensure_default_routines(
                store, profile.id, settings.dreaming_time, settings.heartbeat_time
            )
        if injected:
            holder.update(tracked(injected))
            yield
            return
        path = str(settings.data_dir / "checkpoints.sqlite")
        async with AsyncSqliteSaver.from_conn_string(path) as checkpointer:
            holder.update(tracked(make_engines(settings, checkpointer)))
            collector = FalCollector(store, settings.data_dir, mcp_servers)
            tasks = [asyncio.create_task(collector.run())]
            if settings.routines_enabled:
                tasks.append(
                    asyncio.create_task(
                        run_scheduler(runner, settings.routine_interval, curator=curator_runner)
                    )
                )
            try:
                yield
            finally:
                for task in tasks:
                    task.cancel()
                    with suppress(asyncio.CancelledError):
                        await task

    # Die Rechte gelten für alle Routen, auch für künftige: Entscheidend sind agent_id, chat_id und
    # group_id in der Adresse.
    app = FastAPI(
        title="Marketing Harness API",
        lifespan=lifespan,
        dependencies=[Depends(permissions)],
    )
    # Zuerst der Zugangscode, dann CORS außen herum: So kann der Browser auch ein 401 lesen.
    app.add_middleware(PersonMiddleware, people=people)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.web_origin],
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(setup_router(settings, provider_source, people, setup_model))
    app.include_router(update_router(Updates(update_files())))
    app.include_router(people_router(people, profiles, agent_display_name))
    app.include_router(
        skill_router(settings.data_dir, store, profiles, builder_source, agent_display_name)
    )
    app.state.routines = runner
    app.state.curator = curator_runner
    app.state.store = store
    app.state.group_busy = group_busy

    # Fehlertexte stehen im Code auf Deutsch und werden erst hier übersetzt, an einer Stelle für
    # alle.
    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        detail = exc.detail
        if isinstance(detail, str):
            detail = tr(detail, language_from(request))
        return JSONResponse({"detail": detail}, status_code=exc.status_code, headers=exc.headers)

    # Dasselbe für Eingaben, die schon an der Prüfung der Felder scheitern.
    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        language = language_from(request)
        errors: list[dict[str, Any]] = []
        for error in exc.errors():
            item = dict(error)
            message = item.get("msg")
            if isinstance(message, str):
                prefix = "Value error, "
                if message.startswith(prefix):
                    item["msg"] = prefix + tr(message[len(prefix) :], language)
                else:
                    item["msg"] = tr(message, language)
            errors.append(item)
        return JSONResponse(status_code=422, content={"detail": jsonable_encoder(errors)})

    # Damit prüft das Installationsskript, ob der Agent läuft. Geht ohne Zugangscode.
    @app.get("/api/health")
    def health() -> dict[str, object]:
        return {"status": "ok", "busy": any(turns > 0 for turns in working.values())}

    # --- Bots: anzeigen, anlegen, ändern, löschen ---
    @app.get("/api/agents")
    def list_agents(request: Request) -> list[dict[str, object]]:
        language = language_from(request)
        person = person_of(request)
        return [
            public_agent(profile, person, language)
            for profile in profiles.values()
            if people.may_use(person, profile.id)
        ]

    @app.get("/api/activity")
    def list_working_agents(request: Request) -> list[str]:
        """Return the ids of the person's bots that are working right now."""
        person = person_of(request)
        return [
            agent_id
            for agent_id, turns in list(working.items())
            if turns > 0 and agent_id in profiles and people.may_use(person, agent_id)
        ]

    # Neuer Bot, Schritt 1: Die KI stellt Rückfragen zur Beschreibung.
    @app.post("/api/agents/builder/questions")
    def builder_questions(body: DescriptionRequest) -> dict[str, list[str]]:
        return {"questions": builder_source.follow_up_questions(body.description)}

    # Neuer Bot, Schritt 2: Aus Beschreibung und Antworten wird ein Entwurf. Gespeichert wird
    # nichts.
    @app.post("/api/agents/builder/draft")
    def builder_draft(body: DraftRequest) -> AgentDraft:
        answers = [{"question": item.question, "answer": item.answer} for item in body.answers]
        return builder_source.draft_agent(body.description, answers)

    # Neuer Bot, Schritt 3: legt den geprüften Entwurf an, samt Besitzer, Modell, Figur und
    # Routinen.
    @app.post("/api/agents", status_code=201)
    def create_agent(request: Request, body: NewAgent) -> dict[str, object]:
        language = language_from(request)
        name = clean_agent_name(body.name)
        tagline = " ".join(body.tagline.split())
        if not tagline:
            raise HTTPException(422, "Die Kurzbeschreibung darf nicht leer sein")
        if body.model is not None and body.model.provider not in holder:
            raise HTTPException(422, "Unbekannter Anbieter")
        suggestions = [" ".join(item.split()) for item in body.suggestions if item.strip()]
        tagline_en = " ".join((body.tagline_en or "").split())
        suggestions_en = [" ".join(item.split()) for item in body.suggestions_en if item.strip()]
        profile = add_custom_agent(
            settings.data_dir,
            person_of(request).name,
            name=name,
            tagline=tagline,
            color=body.color.lower(),
            suggestions=suggestions,
            instructions=body.instructions,
            goals=body.goals,
            tagline_en=tagline_en,
            suggestions_en=suggestions_en,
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
        return public_agent(profile, person_of(request), language)

    # Löscht einen selbst angelegten Bot mit allem, was zu ihm gehört. Nicht während er arbeitet,
    # sonst schriebe er in einen Ordner, den es nicht mehr gibt.
    @app.delete("/api/agents/{agent_id}", status_code=204)
    def delete_agent(agent_id: str) -> None:
        profile = profile_or_404(agent_id)
        if not profile.custom:
            raise HTTPException(403, "Dieser Agent gehört zum Team und kann nicht gelöscht werden.")
        if any(chat and chat.agent_id == agent_id for chat in map(store.get_chat, busy)):
            raise HTTPException(409, "Der Agent arbeitet gerade")
        for busy_group_id in list(group_busy):
            busy_group = store.get_group(busy_group_id)
            if busy_group is not None and agent_id in busy_group.members:
                raise HTTPException(409, "Der Agent arbeitet gerade")
        if not delete_custom_agent(settings.data_dir, agent_id):
            raise HTTPException(404, "Agent nicht gefunden")
        store.delete_agent(agent_id)
        people.forget_bot(agent_id)
        for path in (settings.data_dir / "avatars").glob(f"{agent_id}.*"):
            path.unlink(missing_ok=True)
        profiles.reload()

    # Ändert Name oder Figur.
    @app.patch("/api/agents/{agent_id}")
    def update_agent(request: Request, agent_id: str, body: AgentUpdate) -> dict[str, object]:
        profile = profile_or_404(agent_id)
        if body.name is not None:
            store.set_agent_name(agent_id, clean_agent_name(body.name))
        if body.figure is not None:
            store.set_agent_figure(agent_id, body.figure)
        return public_agent(profile, person_of(request), language_from(request))

    # Das eigene Bild eines Bots. Es liegt im Datenordner unter „avatars“ und ersetzt die Figur.
    @app.get("/api/agents/{agent_id}/avatar")
    def get_avatar(agent_id: str) -> FileResponse:
        profile_or_404(agent_id)
        ext = store.agent_settings(agent_id).avatar
        path = settings.data_dir / "avatars" / f"{agent_id}.{ext}" if ext else None
        if path is None or not path.is_file():
            raise HTTPException(404, "Kein Bild gesetzt")
        return FileResponse(path, media_type=AVATAR_TYPES.get(ext or "", "image/png"))

    # Der Typ wird am Inhalt erkannt, nicht am Dateinamen, denn der lässt sich beliebig wählen.
    @app.post("/api/agents/{agent_id}/avatar")
    def upload_avatar(request: Request, agent_id: str, body: AvatarUpload) -> dict[str, object]:
        profile = profile_or_404(agent_id)
        try:
            data = base64.b64decode(body.data, validate=True)
        except binascii.Error as error:
            raise HTTPException(422, "Datei konnte nicht gelesen werden") from error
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
        return public_agent(profile, person_of(request), language_from(request))

    # Danach zeigt die Oberfläche wieder die Figur.
    @app.delete("/api/agents/{agent_id}/avatar", status_code=204)
    def delete_avatar(agent_id: str) -> None:
        profile_or_404(agent_id)
        ext = store.agent_settings(agent_id).avatar
        if ext:
            (settings.data_dir / "avatars" / f"{agent_id}.{ext}").unlink(missing_ok=True)
        store.clear_agent_avatar(agent_id)

    # --- Anweisungen und Gedächtnis eines Bots ---
    # Beides sind Textdateien in seinem Ordner.
    @app.get("/api/agents/{agent_id}/instructions")
    def get_instructions(agent_id: str) -> dict[str, str]:
        profile = profile_or_404(agent_id)
        path = prepare_workspace(settings.data_dir, profile) / "instructions.md"
        return {"content": path.read_text(encoding="utf-8") if path.is_file() else ""}

    # Der Bot selbst darf seine Anweisungen nur lesen, ändern kann sie nur die Person.
    @app.put("/api/agents/{agent_id}/instructions")
    def save_instructions(agent_id: str, body: Instructions) -> dict[str, str]:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        (workspace / "instructions.md").write_text(body.content, encoding="utf-8", newline="\n")
        return {"content": body.content}

    # Was der Bot über die Person und seine Arbeit gelernt hat (memories/user/AGENTS.md).
    @app.get("/api/agents/{agent_id}/memory")
    def get_memory(agent_id: str) -> dict[str, str]:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        return {"content": read_bot_memory(workspace, profile.name)}

    # Die Person darf das Gelernte berichtigen.
    @app.put("/api/agents/{agent_id}/memory")
    def save_memory(agent_id: str, body: Memory) -> dict[str, str]:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        write_bot_memory(workspace, body.content)
        return {"content": body.content}

    # Leert nur das Gedächtnis. Anweisungen und Dateien bleiben, anders als bei reset_memory.
    @app.delete("/api/agents/{agent_id}/memory", status_code=204)
    def clear_memory(agent_id: str) -> None:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        reset_bot_memory(workspace, profile.name)

    # --- Ziele ---
    # Sie liegen als Markdown-Dateien im Ordner des Bots, die Berichte dazu in der Datenbank.
    def goal_dict(goal: Goal, language: Language | str = "de") -> dict[str, str]:
        return {
            "slug": goal.slug,
            "title": goal.title,
            "status": goal.status,
            "created": goal.created,
            "updated": goal.updated,
            "desired_outcome": goal.desired_outcome,
            "current_state": tr(goal.current_state, language),
            "next_step": goal.next_step,
            "notes": goal.notes,
        }

    # Ein Bericht des Bots zu einem Ziel, wie ihn die Oberfläche braucht.
    def goal_update_json(update: GoalUpdateRecord) -> dict[str, object]:
        return {
            "id": update.id,
            "created_at": update.created_at,
            "done": update.done,
            "state": update.state,
            "needs_user": update.needs_user,
            "answer": update.answer,
            "source": update.source,
        }

    # „Wartet auf dich“ ist kein eigener Status: Das Ziel ist aktiv und der letzte Bericht stellt
    # eine Frage, die noch offen ist.
    def awaits_answer(goal: Goal, update: GoalUpdateRecord | None) -> bool:
        return goal.status == "active" and update is not None and bool(update.open_question)

    # Das Ziel mit allem drum herum: letzter Bericht, fertige Dateien und ob der Bot gerade daran
    # arbeitet.
    def goal_status_dict(
        agent_id: str,
        workspace: Path,
        goal: Goal,
        update: GoalUpdateRecord | None,
        language: Language | str = "de",
    ) -> dict[str, object]:
        error = runner.goal_errors.get((agent_id, goal.slug))
        return {
            **goal_dict(goal, language),
            "open_notes": open_project_notes(workspace, goal.slug),
            "waiting": awaits_answer(goal, update),
            "last_update": goal_update_json(update) if update is not None else None,
            "result_files": mentioned_files(workspace, update.done) if update is not None else [],
            "working": (agent_id, goal.slug) in runner.goal_runs,
            "run_error": tr(error, language) if error else None,
        }

    # Die Ziele eines Bots.
    @app.get("/api/agents/{agent_id}/goals")
    def get_goals(request: Request, agent_id: str) -> list[dict[str, object]]:
        language = language_from(request)
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        latest = store.latest_goal_updates()
        return [
            goal_status_dict(agent_id, workspace, goal, latest.get((agent_id, goal.slug)), language)
            for goal in list_goals(workspace)
        ]

    # Hilft beim Formulieren eines neuen Ziels. Die KI kennt dafür Anweisungen und Firmenregeln,
    # beide gekürzt, damit die Anfrage klein bleibt.
    @app.post("/api/agents/{agent_id}/goals/assist")
    def assist_goal(agent_id: str, body: GoalAssistRequest) -> GoalAssist:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        instructions_path = workspace / "instructions.md"
        instructions = (
            instructions_path.read_text(encoding="utf-8") if instructions_path.is_file() else ""
        )
        answers = [{"question": item.question, "answer": item.answer} for item in body.answers]
        return builder_source.assist_goal(
            agent_display_name(agent_id),
            instructions[:ASSIST_CONTEXT_LIMIT],
            read_rules(settings.data_dir)[:ASSIST_CONTEXT_LIMIT],
            body.title,
            body.desired_outcome,
            answers,
        )

    # Speichert ein neues Ziel als Datei im Ordner des Bots.
    @app.post("/api/agents/{agent_id}/goals", status_code=201)
    def create_goal(request: Request, agent_id: str, body: GoalCreate) -> dict[str, str]:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        goal = write_goal(
            workspace,
            body.title,
            body.desired_outcome,
            body.next_step,
            body.current_state,
        )
        return goal_dict(goal, language_from(request))

    # Ändert nur die Felder, die mitgeschickt wurden.
    @app.patch("/api/agents/{agent_id}/goals/{slug}")
    def patch_goal(request: Request, agent_id: str, slug: str, body: GoalUpdate) -> dict[str, str]:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        try:
            goal = update_goal(
                workspace,
                slug,
                title=body.title,
                status=body.status,
                desired_outcome=body.desired_outcome,
                current_state=body.current_state,
                next_step=body.next_step,
            )
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        if goal is None:
            raise HTTPException(404, "Ziel nicht gefunden")
        return goal_dict(goal, language_from(request))

    # Mit dem Ziel verschwinden nur seine Notizen, Berichte und Fragen. Fertige Dateien des Bots
    # bleiben in der Bibliothek. Ein laufender Bot würde das Ziel sonst wieder anlegen.
    @app.delete("/api/agents/{agent_id}/goals/{slug}", status_code=204)
    def remove_goal(agent_id: str, slug: str) -> None:
        workspace = prepare_workspace(settings.data_dir, profile_or_404(agent_id))
        if not any(goal.slug == slug for goal in list_goals(workspace)):
            raise HTTPException(404, "Ziel nicht gefunden")
        if runner.writes_goal(agent_id, slug):
            raise HTTPException(409, "Der Bot arbeitet gerade an seinen Zielen. Lösche es danach.")
        delete_goal(workspace, slug)
        delete_project_buffer(workspace, slug)
        store.delete_goal_updates(agent_id, slug)
        runner.goal_errors.pop((agent_id, slug), None)

    # „Jetzt daran arbeiten“ und Antworten starten denselben Lauf für genau ein Ziel.
    def idle_active_goal(agent_id: str, slug: str) -> tuple[Path, Goal]:
        """Return the workspace and goal the bot can start on, or fail with a clear reason."""
        workspace = prepare_workspace(settings.data_dir, profile_or_404(agent_id))
        goal = next((item for item in list_goals(workspace) if item.slug == slug), None)
        if goal is None:
            raise HTTPException(404, "Ziel nicht gefunden")
        if goal.status != "active":
            raise HTTPException(409, "Das Ziel ist nicht aktiv.")
        if (agent_id, slug) in runner.goal_runs:
            raise HTTPException(409, "Der Bot arbeitet gerade an diesem Ziel.")
        return workspace, goal

    # Ein einzelnes Ziel läuft über die Heartbeat-Routine. So landen Auftrag und Ergebnis in ihrem
    # Chat.
    def start_goal(agent_id: str, workspace: Path, goal: Goal) -> dict[str, str]:
        ensure_default_routines(store, agent_id, settings.dreaming_time, settings.heartbeat_time)
        heartbeat = next(
            item for item in store.list_routines(agent_id) if item.kind == HEARTBEAT_KIND
        )
        runner.start_goal(heartbeat, workspace, goal)
        return {"status": "started"}

    # „Jetzt daran arbeiten“. Antwortet sofort, der Bot arbeitet im Hintergrund weiter.
    @app.post("/api/agents/{agent_id}/goals/{slug}/run", status_code=202)
    async def run_goal(agent_id: str, slug: str) -> dict[str, str]:
        workspace, goal = idle_active_goal(agent_id, slug)
        return start_goal(agent_id, workspace, goal)

    # Speichert die Antwort zuerst, damit sie auch dann nicht verloren geht, wenn der Lauf
    # scheitert.
    @app.post("/api/agents/{agent_id}/goals/{slug}/answer", status_code=202)
    async def answer_goal(agent_id: str, slug: str, body: GoalAnswer) -> dict[str, str]:
        workspace, goal = idle_active_goal(agent_id, slug)
        update = store.latest_goal_updates().get((agent_id, slug))
        if update is None or not awaits_answer(goal, update):
            raise HTTPException(409, "Zu diesem Ziel ist keine Frage offen.")
        store.answer_goal_update(update.id, body.answer)
        return start_goal(agent_id, workspace, goal)

    # Der Verlauf eines Ziels. Der Name wird geprüft, weil er Teil eines Dateipfads ist.
    @app.get("/api/agents/{agent_id}/goals/{slug}/updates")
    def get_goal_updates(agent_id: str, slug: str) -> list[dict[str, object]]:
        profile = profile_or_404(agent_id)
        if not re.fullmatch(GOAL_SLUG_PATTERN, slug):
            raise HTTPException(404, "Ziel nicht gefunden")
        workspace = prepare_workspace(settings.data_dir, profile)
        if not any(goal.slug == slug for goal in list_goals(workspace)):
            raise HTTPException(404, "Ziel nicht gefunden")
        return [goal_update_json(item) for item in store.list_goal_updates(agent_id, slug)]

    # Alle Ziele aller Bots der Person: zuerst, was auf eine Antwort wartet, darin das Neueste
    # oben. Das zweite Sortieren behält die Reihenfolge des ersten bei.
    @app.get("/api/goals")
    def list_all_goals(request: Request) -> list[dict[str, object]]:
        language = language_from(request)
        latest = store.latest_goal_updates()
        entries: list[dict[str, object]] = []
        for profile in profiles.values():
            if not people.may_use(person_of(request), profile.id):
                continue
            workspace = prepare_workspace(settings.data_dir, profile)
            name = agent_display_name(profile.id)
            for goal in list_goals(workspace):
                entry = goal_status_dict(
                    profile.id, workspace, goal, latest.get((profile.id, goal.slug)), language
                )
                entries.append({"agent_id": profile.id, "agent_name": name, **entry})
        entries.sort(key=lambda item: str(item["updated"]), reverse=True)
        entries.sort(
            key=lambda item: GOAL_STATUS_ORDER.get(
                "waiting" if item["waiting"] else str(item["status"]), 99
            )
        )
        return entries

    # --- Routinen: Aufträge, die ein Bot täglich zu fester Zeit ausführt ---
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
    @app.get("/api/agents/{agent_id}/routines")
    def get_routines(request: Request, agent_id: str) -> list[dict[str, object]]:
        language = language_from(request)
        profile_or_404(agent_id)
        ensure_default_routines(store, agent_id, settings.dreaming_time, settings.heartbeat_time)
        return [routine_json(routine, language) for routine in sorted_routines(agent_id)]

    # Eine eigene Routine der Person.
    @app.post("/api/agents/{agent_id}/routines", status_code=201)
    def create_routine(request: Request, agent_id: str, body: RoutineCreate) -> dict[str, object]:
        profile_or_404(agent_id)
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
    @app.patch("/api/agents/{agent_id}/routines/{routine_id}")
    def patch_routine(
        request: Request, agent_id: str, routine_id: str, body: RoutineUpdate
    ) -> dict[str, object]:
        language = language_from(request)
        profile_or_404(agent_id)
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
    @app.delete("/api/agents/{agent_id}/routines/{routine_id}", status_code=204)
    def delete_routine(agent_id: str, routine_id: str) -> None:
        profile_or_404(agent_id)
        routine = routine_or_404(agent_id, routine_id)
        if routine.kind == DREAMING_KIND:
            raise HTTPException(403, DREAMING_DELETE_ERROR)
        if routine.kind == HEARTBEAT_KIND:
            raise HTTPException(403, HEARTBEAT_DELETE_ERROR)
        store.delete_routine(routine.id)

    # Startet eine Routine sofort. Der tägliche Lauf findet trotzdem statt.
    @app.post("/api/agents/{agent_id}/routines/{routine_id}/run", status_code=202)
    async def run_routine(agent_id: str, routine_id: str) -> dict[str, str]:
        profile_or_404(agent_id)
        routine = routine_or_404(agent_id, routine_id)
        if routine.id in runner.running or (routine.chat_id and routine.chat_id in busy):
            raise HTTPException(409, "Die Routine läuft gerade")
        if not runner.start(routine):
            raise HTTPException(409, "Die Routine läuft gerade")
        return {"status": "started"}

    # --- Wissen: Marke, Regeln, Dokumente, Gelerntes ---
    # Gilt für alle Bots gemeinsam.
    @app.get("/api/knowledge/brand")
    def get_brand_profile(request: Request) -> dict[str, object]:
        return localize_brand_profile(load_brand_profile(settings.data_dir), language_from(request))

    # Eigene Änderungen am Markenprofil. Sie bleiben, auch wenn die Dokumente neu gelesen werden.
    @app.patch("/api/knowledge/brand")
    def edit_brand(body: BrandChanges, request: Request) -> dict[str, object]:
        profile = edit_brand_profile(settings.data_dir, body.sent())
        return localize_brand_profile(profile, language_from(request))

    # Liest das Markenprofil neu aus den Dokumenten. Das kostet eine KI-Anfrage.
    @app.post("/api/knowledge/brand/refresh")
    def refresh_brand(request: Request) -> dict[str, object]:
        profile = refresh_brand_profile(settings.data_dir, brand_source)
        return localize_brand_profile(profile, language_from(request))

    # Feste Vorgaben für jedes Gespräch. Die Bots lesen sie nur, ändern können sie der Admin und
    # der Curator.
    @app.get("/api/knowledge/rules")
    def get_rules() -> dict[str, str]:
        return {"content": read_rules(settings.data_dir)}

    @app.put("/api/knowledge/rules")
    def save_rules(body: Rules) -> dict[str, str]:
        write_rules(settings.data_dir, body.content)
        return {"content": body.content}

    # Übersicht der hochgeladenen Dokumente, ohne deren Text.
    @app.get("/api/knowledge/documents")
    def list_knowledge_documents() -> list[dict[str, object]]:
        return list_documents(settings.data_dir)

    # Speichert Original und Text. Das Markenprofil entsteht danach im Hintergrund, damit niemand
    # darauf warten muss.
    @app.post("/api/knowledge/documents", status_code=201)
    def upload_knowledge_document(
        body: KnowledgeUpload, background_tasks: BackgroundTasks
    ) -> dict[str, object]:
        try:
            data = base64.b64decode(body.data, validate=True)
        except binascii.Error as error:
            raise HTTPException(422, "Datei konnte nicht gelesen werden") from error
        try:
            entry = add_document(settings.data_dir, body.name, data)
        except KnowledgeError as error:
            raise HTTPException(error.status_code, str(error)) from error
        background_tasks.add_task(refresh_brand_profile, settings.data_dir, brand_source)
        return entry

    # Auch hier wird das Markenprofil neu gelesen, sonst stünde darin noch, was im Dokument stand.
    @app.delete("/api/knowledge/documents/{doc_id}", status_code=204)
    def remove_knowledge_document(doc_id: str, background_tasks: BackgroundTasks) -> None:
        if not delete_document(settings.data_dir, doc_id):
            raise HTTPException(404, "Dokument nicht gefunden")
        background_tasks.add_task(refresh_brand_profile, settings.data_dir, brand_source)

    # Das Original immer als Download, nie im Browser geöffnet: Eine Datei könnte Skripte
    # enthalten.
    @app.get("/api/knowledge/documents/{doc_id}/file", response_model=None)
    def download_knowledge_document(doc_id: str) -> FileResponse:
        found = document_file(settings.data_dir, doc_id)
        if found is None:
            raise HTTPException(404, "Dokument nicht gefunden")
        path, entry = found
        name = str(entry.get("name", path.name))
        return FileResponse(
            path,
            media_type=mimetypes.guess_type(name)[0] or "application/octet-stream",
            filename=name,
            content_disposition_type="attachment",
            headers={"X-Content-Type-Options": "nosniff"},
        )

    # Der ausgelesene Text, also genau das, was die Bots aus dem Dokument kennen.
    @app.get("/api/knowledge/documents/{doc_id}/text")
    def knowledge_document_text(doc_id: str) -> dict[str, str]:
        text = document_text(settings.data_dir, doc_id)
        if text is None:
            raise HTTPException(404, "Dokument nicht gefunden")
        return {"content": text}

    # Meldungen kommen von den Bots über das Tool wissen_melden (flagging.py).
    def flag_json(flag: KnowledgeFlag, language: Language | str = "de") -> dict[str, object]:
        return {
            "id": flag.id,
            "agent_id": flag.agent_id,
            "agent_name": tr(agent_display_name(flag.agent_id), language),
            "kind": flag.kind,
            "topic": flag.topic,
            "description": flag.description,
            "suggestion": flag.suggestion,
            "source": flag.source,
            "status": flag.status,
            "curator_note": flag.curator_note,
            "created_at": flag.created_at,
            "resolved_at": flag.resolved_at,
        }

    # Alle Meldungen oder nur die mit einem Status.
    @app.get("/api/knowledge/flags")
    def list_knowledge_flags(
        request: Request,
        status: str | None = Query(default=None, pattern=r"^(offen|erledigt|verworfen)$"),
    ) -> list[dict[str, object]]:
        return [flag_json(flag, language_from(request)) for flag in store.list_flags(status)]

    # Der Admin verwirft eine Meldung oder öffnet sie wieder. „Erledigt“ setzt nur der Curator.
    @app.patch("/api/knowledge/flags/{flag_id}")
    def update_knowledge_flag(
        request: Request, flag_id: int, body: FlagUpdate
    ) -> dict[str, object]:
        flag = store.set_flag_status(flag_id, body.status)
        if flag is None:
            raise HTTPException(404, "Meldung nicht gefunden")
        return flag_json(flag, language_from(request))

    # Von welchen Bots Wissen stammt, nachgeschlagen in Änderungen, Meldungen und Chats.
    def knowledge_origin() -> KnowledgeOrigin:
        return KnowledgeOrigin(
            store.list_knowledge_changes(limit=1000), store.list_flags(), store.list_all_chats()
        )

    # Von fremden Bots erfährt nur der Admin.
    def origin_bots(request: Request, bot_ids: list[str]) -> list[dict[str, str]]:
        person, language = person_of(request), language_from(request)
        return [
            {"id": bot_id, "name": tr(agent_display_name(bot_id), language)}
            for bot_id in bot_ids
            if person.is_admin or people.may_use(person, bot_id)
        ]

    # Fachwissen sind Themen-Dateien, die der Curator aus Meldungen und Chats pflegt.
    @app.get("/api/knowledge/fachwissen")
    def list_fachwissen(request: Request) -> list[dict[str, object]]:
        origin = knowledge_origin()
        topics = fachwissen_overview(settings.data_dir)
        for topic in topics:
            topic["agents"] = origin_bots(request, origin.bots(topic["path"], topic.pop("text")))
        return topics

    # Der Text eines Themas.
    @app.get("/api/knowledge/fachwissen/{name}")
    def get_fachwissen(name: str) -> dict[str, str]:
        content = fachwissen_text(settings.data_dir, name)
        if content is None:
            raise HTTPException(404, "Thema nicht gefunden")
        return {"path": f"fachwissen/{name}.md", "content": content}

    # --- Curator: pflegt nachts das gemeinsame Wissen ---
    # Zeitplan, letzter Lauf und Zahl der offenen Meldungen.
    def curator_payload(language: Language | str = "de") -> dict[str, object]:
        current = curator_settings(store, settings.curator_time)
        last = store.last_curator_run()
        last_run: dict[str, object] | None = None
        if last is not None:
            last_run = {
                "id": last.id,
                "started_at": last.started_at,
                "finished_at": last.finished_at,
                "status": last.status,
                "summary": tr(last.summary, language) if last.summary else last.summary,
                "error": tr(last.error, language) if last.error else last.error,
            }
        return {
            "time": current.time,
            "enabled": current.enabled,
            "running": curator_runner.running,
            "last_run": last_run,
            "open_flags": store.count_flags("offen"),
        }

    @app.get("/api/knowledge/curator")
    def get_curator(request: Request) -> dict[str, object]:
        return curator_payload(language_from(request))

    # Uhrzeit und An/Aus des nächtlichen Laufs.
    @app.put("/api/knowledge/curator")
    def update_curator(request: Request, body: CuratorConfig) -> dict[str, object]:
        save_curator_settings(store, settings.curator_time, time=body.time, enabled=body.enabled)
        return curator_payload(language_from(request))

    # Startet den Curator sofort, aber nie zweimal gleichzeitig.
    @app.post("/api/knowledge/curator/run", status_code=202)
    async def run_curator() -> dict[str, str]:
        if not curator_runner.start():
            raise HTTPException(409, "Der Curator läuft gerade.")
        return {"status": "started"}

    # Eine Änderung des Curators mit Vorher und Nachher, damit die Person sie prüfen kann.
    def change_json(
        request: Request, change: KnowledgeChange, origin: KnowledgeOrigin
    ) -> dict[str, object]:
        language = language_from(request)
        return {
            "id": change.id,
            "run_id": change.run_id,
            "path": change.path,
            "action": change.action,
            "reason": tr(change.reason, language),
            "source": tr(readable_source(change.source), language),
            "before": change.before,
            "after": change.after,
            "created_at": change.created_at,
            "reverted_at": change.reverted_at,
            "agents": origin_bots(request, origin.named_bots(change.source)),
        }

    # Die letzten Änderungen am Wissen, neueste zuerst.
    @app.get("/api/knowledge/changes")
    def list_knowledge_changes(
        request: Request,
        limit: int = Query(default=100, ge=1, le=1000),
    ) -> list[dict[str, object]]:
        origin = knowledge_origin()
        changes = store.list_knowledge_changes(limit)
        return [change_json(request, change, origin) for change in changes]

    # Macht eine Änderung des Curators rückgängig.
    @app.post("/api/knowledge/changes/{change_id}/revert")
    def revert_change(request: Request, change_id: int) -> dict[str, object]:
        try:
            change = revert_knowledge_change(store, settings.data_dir, change_id)
        except RevertError as error:
            raise HTTPException(error.status_code, str(error)) from error
        return change_json(request, change, knowledge_origin())

    # --- Bibliothek: fertige Dateien eines Bots ---
    # Zeigt Bilder, Videos und Dokumente aus seinem Ordner, aber keine Arbeitsnotizen.
    @app.get("/api/agents/{agent_id}/library")
    def list_library(agent_id: str) -> list[dict[str, object]]:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        entries: list[tuple[float, dict[str, object]]] = []
        for path in workspace.rglob("*"):
            if not path.is_file():
                continue
            rel = path.relative_to(workspace)
            if library_excluded(rel) or file_kind(rel) == "other":
                continue
            try:
                stat = path.stat()
            except OSError:
                continue
            posix = rel.as_posix()
            entries.append(
                (
                    stat.st_mtime,
                    {
                        "path": posix,
                        "name": path.name,
                        "size": stat.st_size,
                        "modified": datetime.fromtimestamp(stat.st_mtime, UTC).isoformat(),
                        "source": "upload" if posix.startswith("uploads/") else "agent",
                        "kind": file_kind(rel),
                    },
                )
            )
        entries.sort(key=lambda item: item[0], reverse=True)
        return [entry for _, entry in entries]

    # Gibt eine Datei heraus. Der Pfad kommt aus dem Browser, deshalb wird streng geprüft, dass er
    # im Ordner des Bots bleibt und nichts Verborgenes trifft.
    @app.get("/api/agents/{agent_id}/library/file", response_model=None)
    def library_file(
        agent_id: str, path: str = Query(min_length=1, max_length=500)
    ) -> FileResponse:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile).resolve()
        if "\x00" in path or "\\" in path or path.startswith("/"):
            raise HTTPException(404, "Datei nicht gefunden")
        raw = Path(path)
        if raw.is_absolute():
            raise HTTPException(404, "Datei nicht gefunden")
        candidate = (workspace / raw).resolve()
        if (
            candidate == workspace
            or not candidate.is_relative_to(workspace)
            or not candidate.is_file()
        ):
            raise HTTPException(404, "Datei nicht gefunden")
        rel = candidate.relative_to(workspace)
        if library_excluded(rel):
            raise HTTPException(404, "Datei nicht gefunden")
        kind = file_kind(rel)
        media_type = mimetypes.guess_type(candidate.name)[0] or "application/octet-stream"
        inline = kind == "image" or (kind == "media" and media_type.startswith("video/"))
        return FileResponse(
            candidate,
            media_type=media_type,
            filename=candidate.name,
            content_disposition_type="inline" if inline else "attachment",
            headers={"X-Content-Type-Options": "nosniff"},
        )

    # --- Modelle ---
    # Anbieter mit ihren Modellen und ob ein Schlüssel hinterlegt ist.
    @app.get("/api/providers")
    async def list_providers(request: Request, refresh: bool = False) -> list[dict[str, object]]:
        language = language_from(request)
        return [p.public(language) for p in await provider_source.check_all(refresh)]

    # Wählt Modell und Denkaufwand. Passt der bisherige Denkaufwand nicht zum neuen Modell, fällt
    # er still auf den Standard zurück. Nur ein ausdrücklich gewählter wird abgelehnt.
    @app.put("/api/agents/{agent_id}/model")
    async def set_model(agent_id: str, body: ModelChoice) -> dict[str, str | None]:
        profile_or_404(agent_id)
        if body.provider not in holder:
            raise HTTPException(422, "Unbekannter Anbieter")
        stored = store.agent_model(agent_id)
        same_choice = stored is not None and stored[0] == body.provider and stored[1] == body.model
        target_model = body.model or provider_default(settings, body.provider)
        explicit_effort = "effort" in body.model_fields_set
        effort: str | None
        if body.effort is not None:
            supported = await supported_efforts(provider_source, body.provider, target_model)
            if not effort_allowed(body.effort, supported):
                raise HTTPException(422, "Denkaufwand wird von diesem Modell nicht unterstützt")
            effort = body.effort
        elif explicit_effort:
            effort = None
        else:
            effort = stored[2] if stored else None
            if effort is not None and not same_choice:
                supported = await supported_efforts(provider_source, body.provider, target_model)
                if not effort_allowed(effort, supported):
                    effort = None
        store.set_agent_model(agent_id, body.provider, body.model, effort)
        return model_choice(agent_id)

    # Löscht nur die Chats der Person, nicht die anderer Nutzer desselben Bots.
    @app.delete("/api/agents/{agent_id}/chats", status_code=204)
    def delete_all_chats(request: Request, agent_id: str) -> None:
        for chat in own_chats(person_of(request), agent_id):
            store.delete_chat(chat.id)

    # Setzt den Bot zurück. Bei Bots aus team.toml wird der ganze Ordner gelöscht und neu aus der
    # Vorlage kopiert. Eigene Bots haben keine Vorlage, bei ihnen wird nur das Gedächtnis geleert.
    @app.post("/api/agents/{agent_id}/memory/reset", status_code=204)
    def reset_memory(agent_id: str) -> None:
        profile = profile_or_404(agent_id)
        if any(chat and chat.agent_id == agent_id for chat in map(store.get_chat, busy)):
            raise HTTPException(409, "Der Agent arbeitet gerade")
        if not profile.custom:
            shutil.rmtree(settings.data_dir / "agents" / agent_id, ignore_errors=True)
        workspace = prepare_workspace(settings.data_dir, profile)
        reset_bot_memory(workspace, profile.name)

    # --- Chats ---
    def chat_json(chat: Chat, language: Language | str = "de") -> dict[str, str]:
        data = chat.public()
        data["title"] = localize_chat_title(data["title"], language)
        return data

    # Fehler sind auf Deutsch gespeichert und werden erst beim Anzeigen übersetzt.
    def public_message(item: dict[str, Any], language: Language | str = "de") -> dict[str, Any]:
        if language != "en" or not item.get("error"):
            return item
        return {**item, "error": tr(str(item["error"]), language)}

    # Die Chats der Person mit diesem Bot.
    @app.get("/api/agents/{agent_id}/chats")
    def list_chats(request: Request, agent_id: str) -> list[dict[str, str]]:
        language = language_from(request)
        return [chat_json(c, language) for c in own_chats(person_of(request), agent_id)]

    # Merkt sich auch, wem der Chat gehört. Danach richten sich alle Rechte.
    @app.post("/api/agents/{agent_id}/chats", status_code=201)
    def create_chat(request: Request, agent_id: str) -> dict[str, str]:
        profile_or_404(agent_id)
        chat = store.create_chat(agent_id)
        people.assign("chat", chat.id, person_of(request))
        return chat_json(chat, language_from(request))

    # Nur der Titel ändert sich, der Verlauf bleibt.
    @app.patch("/api/chats/{chat_id}")
    def rename_chat(request: Request, chat_id: str, body: RenameChat) -> dict[str, str]:
        chat_or_404(chat_id)
        store.rename_chat(chat_id, " ".join(body.title.split()))
        return chat_json(chat_or_404(chat_id), language_from(request))

    # Legt einen Anhang in den Ordner des Bots. Gibt es den Namen schon, bekommt er eine Nummer,
    # damit nichts überschrieben wird.
    @app.post("/api/chats/{chat_id}/files", status_code=201)
    def upload_file(chat_id: str, body: Upload) -> dict[str, str]:
        chat = chat_or_404(chat_id)
        try:
            data = base64.b64decode(body.data, validate=True)
        except binascii.Error as error:
            raise HTTPException(422, "Datei konnte nicht gelesen werden") from error
        if len(data) > UPLOAD_LIMIT:
            raise HTTPException(413, "Die Datei ist größer als 10 MB")
        folder = prepare_workspace(settings.data_dir, profiles[chat.agent_id]) / "uploads"
        folder.mkdir(exist_ok=True)
        name = safe_filename(body.name)
        target = folder / name
        counter = 1
        while target.exists():
            target = folder / f"{target.stem.rsplit('-', 1)[0]}-{counter}{target.suffix}"
            counter += 1
        target.write_bytes(data)
        return {"path": f"uploads/{target.name}", "name": target.name}

    # Löscht einen Chat mit seinem Verlauf.
    @app.delete("/api/chats/{chat_id}", status_code=204)
    def delete_chat(chat_id: str) -> None:
        chat_or_404(chat_id)
        store.delete_chat(chat_id)

    # --- Apps verbinden ---
    # Angefangene Anmeldungen, die noch auf die Antwort der App warten. Nur im Speicher: Nach einem
    # Neustart beginnt man die Anmeldung neu.
    pending: dict[str, oauth.PendingLogin] = {}

    # Alle Apps aus mcp_catalog.json. Für eine neue App reicht dort ein Eintrag.
    @app.get("/api/tools")
    def list_catalog(request: Request) -> list[dict[str, str]]:
        language = language_from(request)
        return [entry.public(language) for entry in catalog.values()]

    # Das Logo wird einmal von der Seite der App geholt und danach aus dem Datenordner geliefert.
    @app.get("/api/tools/{key}/icon", response_model=None)
    async def app_icon(key: str) -> FileResponse:
        if key not in catalog:
            raise HTTPException(404, "App nicht im Katalog")
        entry = catalog[key]
        icon = await fetch_icon(entry.domain, settings.data_dir / "icons" / key, entry.icon)
        if icon is None:
            raise HTTPException(404, "Kein Logo gefunden")
        return FileResponse(icon, headers={"Cache-Control": "max-age=604800"})

    # Die verbundenen Apps eines Bots und welche ihrer Aktionen „Immer“ erlaubt sind.
    @app.get("/api/agents/{agent_id}/tools")
    def list_connections(agent_id: str) -> list[dict[str, Any]]:
        profile_or_404(agent_id)
        allowed = store.allowed_tools(agent_id)
        return [
            {
                "key": key,
                "name": values.get("name", key),
                "allowed": [
                    {"tool": item["tool"], "action": item["action"]}
                    for item in allowed
                    if item["app_key"] == key
                ],
            }
            for key, values in store.connections(agent_id).items()
        ]

    @app.delete("/api/agents/{agent_id}/allowed-tools/{tool}", status_code=204)
    def disallow_tool(agent_id: str, tool: str) -> None:
        """Make the agent ask again before using one app tool."""
        profile_or_404(agent_id)
        store.disallow_tool(agent_id, tool)

    # Startet die Anmeldung bei einer App aus dem Katalog.
    @app.post("/api/agents/{agent_id}/tools/{key}/connect")
    async def connect_app(agent_id: str, key: str, body: ConnectApp) -> dict[str, str]:
        profile_or_404(agent_id)
        if key not in catalog:
            raise HTTPException(404, "App nicht im Katalog")
        entry = catalog[key]
        return await start_login(agent_id, key, entry.name, entry.url, body.ui_origin)

    # Der Schlüssel wird erst bei der App geprüft und nur gespeichert, wenn sie ihn annimmt.
    @app.put("/api/agents/{agent_id}/tools/{key}/key", status_code=204)
    async def connect_with_key(agent_id: str, key: str, body: AppKey) -> None:
        """Connect an app of the catalog with an API key instead of a login."""
        profile_or_404(agent_id)
        entry = catalog.get(key)
        if entry is None or not entry.key_page:
            raise HTTPException(404, "App nicht im Katalog")
        name = entry.name
        try:
            accepted = await accepts_key(entry, body.key)
        except Exception as error:  # noqa: BLE001 - any failure means the check did not work
            raise HTTPException(502, f"{name} ist gerade nicht erreichbar.") from error
        if not accepted:
            raise HTTPException(
                422, "Dieser Schlüssel wurde abgelehnt. Bitte prüfe, ob er vollständig ist."
            )
        values = {"name": name, "url": entry.url, "token": body.key}
        store.save_connection(agent_id, key, values)

    # Verbindet eine App über ihre Adresse. Steht sie im Katalog, gilt dessen Eintrag. Verlangt der
    # Server keine Anmeldung, ist sie sofort verbunden.
    @app.post("/api/agents/{agent_id}/tools/url")
    async def connect_by_url(agent_id: str, body: ConnectByUrl) -> dict[str, str]:
        profile_or_404(agent_id)
        entry = find_by_url(catalog, body.url)
        key = entry.key if entry else custom_key(body.name or urlsplit(body.url).hostname or "")
        name = body.name or (entry.name if entry else app_name_from_url(body.url))
        try:
            needs_login = await oauth.needs_login(body.url)
        except Exception as error:  # noqa: BLE001 - any network failure means unreachable
            raise HTTPException(422, "Unter dieser Adresse antwortet kein MCP-Server.") from error
        if needs_login:
            return await start_login(agent_id, key, name, body.url, body.ui_origin)
        store.save_connection(agent_id, key, {"name": name, "url": body.url})
        return {"status": "connected", "key": key}

    # Nach der Anmeldung schickt die App den Browser zur Oberfläche zurück, nicht zum Agent. Der
    # läuft vielleicht auf einem Server, den die App nicht als Rückadresse erlaubt.
    async def start_login(
        agent_id: str, key: str, name: str, url: str, ui_origin: str
    ) -> dict[str, str]:
        if key in catalog and catalog[key].key_page:
            raise HTTPException(
                422, f"{name} verbindest du unten in der Liste mit einem Schlüssel."
            )
        redirect_uri = f"{ui_origin}/api/oauth/callback"
        try:
            metadata = await oauth.discover(url)
            client = await registered_client(metadata, redirect_uri)
        except oauth.OAuthError as error:
            raise HTTPException(422, str(error)) from error
        except Exception as error:  # noqa: BLE001 - network errors are shown, not raised
            raise HTTPException(502, f"{name} ist gerade nicht erreichbar.") from error
        verifier, challenge = oauth.pkce_pair()
        state = secrets.token_urlsafe(24)
        login = oauth.PendingLogin(
            agent_id, key, name, url, verifier, client, metadata, redirect_uri
        )
        pending[state] = login
        return {
            "status": "login",
            "state": state,
            "url": oauth.authorization_url(login, state, challenge, redirect_uri),
        }

    # Jede App kennt uns nur nach einer einmaligen Registrierung. Sie wird gespeichert und danach
    # wiederverwendet.
    async def registered_client(
        metadata: dict[str, object], redirect_uri: str
    ) -> dict[str, object]:
        issuer = str(metadata.get("issuer") or metadata["authorization_endpoint"])
        client = store.oauth_client(issuer, redirect_uri)
        if client is None:
            client = await oauth.register_client(metadata, redirect_uri)
            store.save_oauth_client(issuer, redirect_uri, client)
        return client

    @app.post("/api/oauth/complete", status_code=204)
    async def complete_login(body: LoginResult) -> None:
        """Finish an app login with what the interface received from the app."""
        login = pending.pop(body.state, None)
        if login is None or not body.code:
            raise HTTPException(422, "Anmeldung abgebrochen.")
        try:
            tokens = await oauth.exchange_code(login, body.code, login.redirect_uri)
        except oauth.OAuthError as failure:
            raise HTTPException(422, str(failure)) from failure
        values = {
            "name": login.name,
            "url": login.server_url,
            "token_endpoint": login.metadata["token_endpoint"],
            "client": login.client,
            **oauth.token_values(tokens),
        }
        store.save_connection(login.agent_id, login.key, values)

    # Löscht die Anmeldung und die dauerhaften Freigaben der App.
    @app.delete("/api/agents/{agent_id}/tools/{tool_key}", status_code=204)
    def disconnect_tool(agent_id: str, tool_key: str) -> None:
        profile_or_404(agent_id)
        store.delete_connection(agent_id, tool_key)

    # --- Nachrichten und Freigaben ---
    @app.get("/api/chats/{chat_id}/messages")
    def list_messages(request: Request, chat_id: str) -> list[dict[str, Any]]:
        language = language_from(request)
        chat_or_404(chat_id)
        return [public_message(item, language) for item in store.list_messages(chat_id)]

    # Speichert die Nachricht und liefert die Antwort Stück für Stück. Bei Anhängen sieht die
    # Person nur die Namen, der Bot bekommt die Pfade.
    @app.post("/api/chats/{chat_id}/messages")
    async def send_message(request: Request, chat_id: str, body: SendMessage) -> StreamingResponse:
        chat = chat_or_404(chat_id)
        if chat_id in busy:
            raise HTTPException(409, "Der Agent antwortet in diesem Chat noch")
        files = [f for f in body.files if re.fullmatch(r"uploads/[\w.\- ]+", f)]
        shown = body.content
        if files:
            shown += "\n\nAnhang: " + ", ".join(f.removeprefix("uploads/") for f in files)
        engine_text = body.content
        if files:
            engine_text += "\n\nAngehängte Dateien in deinem Ordner: " + ", ".join(
                f"./{f}" for f in files
            )
        history = store.list_messages(chat_id)
        store.add_message(chat_id, "user", shown)
        return await start_turn(chat, engine_text, history, language_from(request))

    # Alle offenen Freigaben der Person, auch aus täglichen Läufen.
    @app.get("/api/approvals")
    def list_pending_approvals(request: Request) -> list[dict[str, Any]]:
        person = person_of(request)
        language = language_from(request)
        return [
            {**item, "chat_title": localize_chat_title(item["chat_title"], language)}
            for item in store.pending_approvals()
            if item["agent_id"] in profiles and permissions.sees_chat(person, item["chat_id"])
        ]

    @app.post("/api/chats/{chat_id}/approvals/{approval_id}")
    async def decide_approval(
        request: Request, chat_id: str, approval_id: str, body: ApprovalDecision
    ) -> StreamingResponse:
        """Store one decision; the turn continues once its whole batch is decided."""
        chat = chat_or_404(chat_id)
        if chat_id in busy:
            raise HTTPException(409, "Der Agent antwortet in diesem Chat noch")
        # „Immer“ gilt für alle, die den Bot nutzen, und bleibt deshalb beim Besitzer.
        if body.decision == "always" and people.bot_owner(chat.agent_id) != person_of(request):
            raise HTTPException(403, "Das darf nur, wem der Bot gehört.")
        card = next(
            (
                item
                for item in store.pending_approvals()
                if item["chat_id"] == chat_id and item["id"] == approval_id
            ),
            None,
        )
        if card is None:
            raise HTTPException(409, "Diese Freigabe ist nicht mehr offen.")
        try:
            changes = card_changes(card, body.decision, body.args, body.message)
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        batch = store.decide_approval(chat_id, approval_id, changes)
        if batch is None:
            raise HTTPException(409, "Diese Freigabe ist nicht mehr offen.")
        if body.decision == "always":
            store.allow_tool(chat.agent_id, card["tool"], card["app_key"], card["action"])
        if any(item["status"] == "pending" for item in batch):
            return StreamingResponse(
                iter([sse("done", {"text": ""})]), media_type="text/event-stream"
            )
        # Hielt ein Lauf an einem Ziel an, braucht der Bot danach wieder das Tool für die Meldung.
        heartbeat = any(
            item.kind == HEARTBEAT_KIND and item.chat_id == chat_id
            for item in store.list_routines(chat.agent_id)
        )
        return await start_turn(chat, "", [], language_from(request), batch, heartbeat)

    # Beantwortet die letzte Frage neu. Nach einer Freigabe geht das nicht, weil die Aktion schon
    # ausgeführt sein kann und sonst doppelt liefe.
    @app.post("/api/chats/{chat_id}/regenerate")
    async def regenerate(request: Request, chat_id: str) -> StreamingResponse:
        chat = chat_or_404(chat_id)
        if chat_id in busy:
            raise HTTPException(409, "Der Agent antwortet in diesem Chat noch")
        messages = store.list_messages(chat_id)
        if any(item["approvals"] for item in messages[-2:]):
            raise HTTPException(
                409, "Nach einer Freigabe kann die Antwort nicht neu erzeugt werden."
            )
        question = store.drop_last_answer(chat_id)
        if question is None:
            raise HTTPException(409, "Es gibt keine Antwort zum Neu-Erzeugen")
        history = store.list_messages(chat_id)[:-1]
        text = f"Bitte beantworte meine letzte Nachricht noch einmal neu und anders:\n{question}"
        return await start_turn(chat, text, history, language_from(request))

    # --- Gruppenchats: Schnittstelle für die Oberfläche ---
    @app.get("/api/groups")
    def list_groups(request: Request) -> list[dict[str, object]]:
        person = person_of(request)
        return [
            group_json(group)
            for group in store.list_groups()
            if people.group_owner(group.id) == person
        ]

    # Legt einen Gruppenchat an. Er gehört nur der Person, die ihn anlegt.
    @app.post("/api/groups", status_code=201)
    def create_group(request: Request, body: GroupCreate) -> dict[str, object]:
        person = person_of(request)
        title = clean_group_title(body.title)
        members = clean_group_members(body.agent_ids, person)
        group = store.create_group(title, members)
        people.assign("group", group.id, person)
        return group_json(group)

    # Prüft erst Titel und Mitglieder, bevor etwas gespeichert wird. So bleibt bei einem Fehler
    # alles beim Alten.
    @app.patch("/api/groups/{group_id}")
    def update_group(request: Request, group_id: str, body: GroupUpdate) -> dict[str, object]:
        person = person_of(request)
        group_or_404(group_id)
        title = clean_group_title(body.title) if body.title is not None else None
        members = (
            clean_group_members(body.agent_ids, person) if body.agent_ids is not None else None
        )
        if title is not None:
            store.rename_group(group_id, title)
        if members is not None:
            store.set_group_members(group_id, members)
        return group_json(group_or_404(group_id))

    # Löscht den Gruppenchat, die Bots bleiben.
    @app.delete("/api/groups/{group_id}", status_code=204)
    def delete_group(group_id: str) -> None:
        group_or_404(group_id)
        store.delete_group(group_id)

    # Der ganze Verlauf eines Gruppenchats.
    @app.get("/api/groups/{group_id}/messages")
    def list_group_messages(request: Request, group_id: str) -> list[dict[str, Any]]:
        language = language_from(request)
        group_or_404(group_id)
        return [public_message(item, language) for item in store.list_group_messages(group_id)]

    # Speichert die Nachricht und lässt die Bots nacheinander antworten, siehe stream_group_turn.
    @app.post("/api/groups/{group_id}/messages")
    async def send_group_message(
        request: Request, group_id: str, body: GroupMessage
    ) -> StreamingResponse:
        group = group_or_404(group_id)
        if len(group.members) < 2:
            raise HTTPException(409, "Der Gruppenchat braucht mindestens zwei Bots.")
        if group_id in group_busy:
            raise HTTPException(409, "Im Gruppenchat antwortet gerade ein Bot.")
        store.add_group_message(group_id, "user", body.content)
        group_busy.add(group_id)
        return StreamingResponse(
            stream_group_turn(group, body.content, language_from(request)),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    return app


async def _stream_turn(  # noqa: PLR0913 - one call site, all parts needed
    engine: AgentEngine,
    store: Store,
    chat_id: str,
    provider: str,
    request: TurnRequest,
    busy: set[str],
) -> AsyncIterator[str]:
    """Run a turn, forward its events and store the answer, even if the client leaves."""
    answer: list[str] = []
    media: list[dict[str, str]] = []
    consults: list[dict[str, str]] = []
    approvals: list[dict[str, Any]] = []
    error: str | None = "Abgebrochen"
    try:
        async with aclosing(engine.run(request)) as events:
            async for event in events:
                if event.kind == "thread":
                    store.set_thread(chat_id, event.text)
                    continue
                if event.kind == "media":
                    item = media_item(event)
                    if item is not None:
                        media.append(item)
                        yield sse("media", item)
                    continue
                if event.kind == "approval" and event.data:
                    approvals.append(event.data)
                    # The paused thread must survive even if the client leaves right now.
                    store.mark_started(chat_id, provider)
                    yield sse("approval", event.data)
                    continue
                if event.kind == "consult":
                    data = event.data or {}
                    yield sse("consult", data)
                    if data.get("status") in ("done", "error"):
                        consults.append(consult_entry(data))
                    continue
                error = _apply(event, answer, error)
                if event.kind == "done":
                    store.mark_started(chat_id, provider)
                yield sse(event.kind, {"text": event.text})
                if event.kind in ("done", "error"):
                    break
    except asyncio.CancelledError:
        error = "Abgebrochen"
        raise
    finally:
        store.add_message(
            chat_id,
            "assistant",
            "".join(answer),
            error,
            media or None,
            consults=consults or None,
            approvals=approvals or None,
        )
        if error is not None and not request.resume:
            store.reset_thread(chat_id)
        busy.discard(chat_id)


async def _stream_group_bot(
    engine: AgentEngine,
    store: Store,
    group_id: str,
    agent_id: str,
    request: TurnRequest,
    state: dict[str, Any],
) -> AsyncGenerator[str, None]:
    """Run one bot's turn in a group chat, forward its events and store its answer."""
    answer: list[str] = []
    media: list[dict[str, str]] = []
    error: str | None = "Abgebrochen"
    try:
        async with aclosing(engine.run(request)) as events:
            async for event in events:
                if event.kind == "thread":
                    continue
                if event.kind == "media":
                    item = media_item(event)
                    if item is not None:
                        media.append(item)
                        yield sse("media", {"agent_id": agent_id, **item})
                    continue
                if event.kind in ("activity", "consult"):
                    continue
                error = _apply(event, answer, error)
                if event.kind == "text":
                    yield sse("delta", {"agent_id": agent_id, "text": event.text})
                if event.kind in ("done", "error"):
                    break
    except asyncio.CancelledError:
        error = "Abgebrochen"
        raise
    except Exception as error_from_engine:  # noqa: BLE001 - one failing bot must not stop the chat
        error = str(error_from_engine).strip() or type(error_from_engine).__name__
    finally:
        text = "".join(answer)
        state["answer"] = text
        state["error"] = error
        store.add_group_message(
            group_id,
            "assistant",
            text,
            agent_id=agent_id,
            error=error,
            media=media or None,
        )


def consult_entry(data: Mapping[str, str]) -> dict[str, str]:
    """Return the persisted fields of one finished consult event."""
    status = data.get("status", "")
    return {
        "id": data.get("id", ""),
        "agent_id": data.get("agent_id", ""),
        "name": data.get("name", ""),
        "question": data.get("question", ""),
        "answer": data.get("answer", ""),
        "status": "error" if status == "error" else "done",
    }


def media_item(event: EngineEvent) -> dict[str, str] | None:
    """Return the SSE payload of a media event, or None if it is incomplete."""
    data: object = event.data or {}
    if not event.data and event.text.lstrip().startswith("{"):
        try:
            data = json.loads(event.text)
        except ValueError:
            data = {}
    if not isinstance(data, dict):
        return None
    path = str(data.get("path", ""))
    kind = str(data.get("kind", ""))
    name = str(data.get("name", ""))
    if not path or not name or kind not in ("image", "video"):
        return None
    return {"path": path, "kind": kind, "name": name}


def _apply(event: EngineEvent, answer: list[str], error: str | None) -> str | None:
    if event.kind == "text":
        answer.append(event.text)
    if event.kind == "done":
        return None
    if event.kind == "error":
        return event.text
    return error


def run() -> None:
    """Start the API with uvicorn (used by `uv run harness-api`)."""
    import os
    import sys

    import uvicorn

    port = int(os.environ.get("HARNESS_PORT", "8000"))
    host = os.environ.get("HARNESS_HOST", "127.0.0.1")
    # Ohne Zugangscode darf kein anderes Gerät an den Agent kommen.
    if host not in ("127.0.0.1", "localhost") and not load_settings().access_code:
        sys.exit("HARNESS_HOST braucht einen Zugangscode: bitte HARNESS_ACCESS_CODE setzen.")
    uvicorn.run("harness_api.main:create_app", factory=True, host=host, port=port)
