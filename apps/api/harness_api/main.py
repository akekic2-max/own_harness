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
from collections.abc import AsyncIterator
from contextlib import aclosing, asynccontextmanager, suppress
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import urlsplit

from fastapi import BackgroundTasks, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, StreamingResponse
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from pydantic import BaseModel, Field, field_validator

from harness_api import oauth
from harness_api.agent_builder import AgentBuilder, AgentDraft
from harness_api.agent_registry import ProfileRegistry, add_custom_agent, delete_custom_agent
from harness_api.brand import (
    BrandProfileBuilder,
    load_brand_profile,
    refresh_brand_profile,
)
from harness_api.config import Settings, load_settings
from harness_api.engine import AgentEngine, EngineEvent, McpServer, TurnRequest
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.goals import (
    Goal,
    GoalCreate,
    GoalInput,
    GoalUpdate,
    list_goals,
    update_goal,
    write_goal,
)
from harness_api.knowledge import (
    DEFAULT_AGENT_COLOR,
    KnowledgeError,
    add_document,
    delete_document,
    document_file,
    document_text,
    knowledge_overview,
    list_documents,
    read_bot_memory,
    read_rules,
    reset_bot_memory,
    write_bot_memory,
    write_rules,
)
from harness_api.profiles import AgentProfile
from harness_api.providers import PROVIDER_KEY, Providers
from harness_api.routines import (
    CUSTOM_KIND,
    DREAMING_DELETE_ERROR,
    DREAMING_KIND,
    TIME_PATTERN,
    RoutineRunner,
    ensure_default_routines,
    run_scheduler,
)
from harness_api.store import Chat, Routine, Store
from harness_api.tools import (
    app_name_from_url,
    custom_key,
    fetch_icon,
    find_by_url,
    load_catalog,
    server_config,
)
from harness_api.workspace import list_skills, prepare_workspace


class ConnectByUrl(BaseModel):
    """A remote MCP server the person connects by its URL."""

    url: str = Field(pattern=r"^https://", max_length=500)
    name: str = Field(default="", max_length=60)


class SendMessage(BaseModel):
    """A message a person sends to an agent, optionally with uploaded files."""

    content: str = Field(min_length=1, max_length=20_000)
    files: list[str] = Field(default_factory=list, max_length=10)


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


class AgentName(BaseModel):
    """A new display name for an agent."""

    name: str | None = Field(default=None, max_length=200)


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


class NewAgent(BaseModel):
    """A custom agent created from a draft."""

    name: str = Field(min_length=1, max_length=60)
    tagline: str = Field(min_length=1, max_length=120)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    suggestions: list[Annotated[str, Field(max_length=200)]] = Field(
        default_factory=list, max_length=6
    )
    instructions: str = Field(min_length=1, max_length=50_000)
    goals: list[GoalInput] = Field(default_factory=list, max_length=5)
    model: ModelChoice | None = None


class RoutineCreate(BaseModel):
    """A new custom routine created through the API."""

    name: str = Field(min_length=1, max_length=60)
    prompt: str = Field(min_length=1, max_length=4000)
    time: str = Field(pattern=TIME_PATTERN)
    enabled: bool = True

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


HISTORY_LIMIT = 12_000
KNOWN_EFFORTS = ("none", "minimal", "low", "medium", "high", "xhigh", "max")
UPLOAD_LIMIT = 10 * 1024 * 1024
AVATAR_LIMIT = 2 * 1024 * 1024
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
# the agent's working notes and stay hidden.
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


def make_engines(settings: Settings, checkpointer: AsyncSqliteSaver) -> dict[str, AgentEngine]:
    """Build the Deep Agents engine for the OpenCode provider."""
    return {PROVIDER_KEY: DeepAgentsEngine(settings, checkpointer)}


def with_history(message: str, history: list[dict[str, Any]]) -> str:
    """Prefix a message with the chat so far, for a fresh session after a model switch."""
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


def file_kind(path: Path) -> str:
    """Classify a library file as image, document, media or other."""
    suffix = path.suffix.lower()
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
) -> dict[str, object]:
    """Return what the frontend shows about an agent."""
    ui = profile.template.ui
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

CALLBACK_HTML = """<!doctype html><html lang="de"><meta charset="utf-8">
<title>Marketing Harness</title>
<body style="font-family:system-ui;display:grid;place-items:center;height:100vh;margin:0">
<p>{message}<br><small>Du kannst dieses Fenster schließen.</small></p>
<script>
if (window.opener) {{
  window.opener.postMessage({{type: "app-connected", ok: {ok}}}, {origin});
  setTimeout(() => window.close(), 800);
}}
</script></body></html>"""


def callback_page(origin: str, ok: bool, message: str) -> str:
    """Return the page shown in the login window after the app redirects back."""
    from html import escape

    return CALLBACK_HTML.format(
        message=escape(message), ok=json.dumps(ok), origin=json.dumps(origin)
    )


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


def sse(event: str, data: dict[str, str]) -> str:
    """Format one server-sent event."""
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def create_app(
    settings: Settings | None = None,
    engine: AgentEngine | None = None,
    engines: dict[str, AgentEngine] | None = None,
    providers: Providers | None = None,
    builder: AgentBuilder | None = None,
    brand_builder: BrandProfileBuilder | None = None,
) -> FastAPI:
    """Build the FastAPI app; tests pass their own settings, engines, provider source and builders.

    `engine` replaces the OpenCode provider's engine, `engines` sets engines by provider.
    """
    settings = settings or load_settings()
    profiles = ProfileRegistry(settings.team_file, settings.templates_dir, settings.data_dir)
    builder_source = builder or AgentBuilder(settings)
    brand_source = brand_builder or BrandProfileBuilder(settings)
    store = Store(settings.data_dir / "harness.sqlite")
    catalog = load_catalog(settings.catalog_file)
    provider_source = providers or Providers(settings)
    injected = {**({PROVIDER_KEY: engine} if engine else {}), **(engines or {})}
    holder: dict[str, AgentEngine] = {}
    busy: set[str] = set()

    def model_choice(agent_id: str) -> dict[str, str | None]:
        saved = store.agent_model(agent_id)
        if saved and saved[0] == PROVIDER_KEY and saved[0] in holder:
            return {"provider": PROVIDER_KEY, "model": saved[1], "effort": saved[2]}
        return {"provider": PROVIDER_KEY, "model": "", "effort": None}

    def public_agent(profile: AgentProfile) -> dict[str, object]:
        overrides = store.agent_settings(profile.id)
        avatar_url = None
        if overrides.avatar:
            avatar = settings.data_dir / "avatars" / f"{profile.id}.{overrides.avatar}"
            if avatar.is_file():
                avatar_url = f"/api/agents/{profile.id}/avatar?v={avatar.stat().st_mtime_ns}"
        return agent_json(profile, model_choice(profile.id), overrides.name, avatar_url)

    def profile_or_404(agent_id: str) -> AgentProfile:
        if agent_id not in profiles:
            raise HTTPException(404, "Agent nicht gefunden")
        return profiles[agent_id]

    def chat_or_404(chat_id: str) -> Chat:
        chat = store.get_chat(chat_id)
        if chat is None:
            raise HTTPException(404, "Chat nicht gefunden")
        return chat

    def routine_or_404(agent_id: str, routine_id: str) -> Routine:
        routine = store.get_routine(routine_id)
        if routine is None or routine.agent_id != agent_id:
            raise HTTPException(404, "Routine nicht gefunden")
        return routine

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
            servers[key] = McpServer(values.get("name", key), server_config(values))
        return servers

    async def turn_request(
        chat: Chat, message: str, history: list[dict[str, Any]]
    ) -> tuple[str, TurnRequest]:
        """Build the engine request for one chat turn, including a model-switch reset."""
        profile = profile_or_404(chat.agent_id)
        choice = model_choice(profile.id)
        provider = choice["provider"] or PROVIDER_KEY
        if chat.started and chat.engine != provider:
            store.reset_session(chat.id, force=True)
            chat = chat_or_404(chat.id)
        if not chat.started:
            message = with_history(message, history)
        request = TurnRequest(
            profile=profile,
            workspace=prepare_workspace(settings.data_dir, profile),
            session_id=chat.session_id,
            resume=chat.started,
            message=message,
            mcp_servers=await mcp_servers(profile.id),
            model=choice["model"] or None,
            effort=choice["effort"],
        )
        return provider, request

    async def run_chat_turn(chat: Chat, message: str) -> tuple[str, str | None]:
        """Run one turn to completion in a chat and return its stored answer and error."""
        busy.add(chat.id)
        try:
            provider, request = await turn_request(chat, message, [])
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
        chat: Chat, message: str, history: list[dict[str, Any]]
    ) -> StreamingResponse:
        """Build the turn request and stream its events to the browser."""
        busy.add(chat.id)
        try:
            provider, request = await turn_request(chat, message, history)
        except BaseException:
            busy.discard(chat.id)
            raise
        return StreamingResponse(
            _stream_turn(holder[provider], store, chat.id, provider, request, busy),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    runner = RoutineRunner(
        store=store,
        settings=settings,
        profiles=profiles,
        busy=busy,
        execute_turn=run_chat_turn,
    )

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        for profile in list(profiles.values()):
            ensure_default_routines(store, profile.id, settings.dreaming_time)
        if injected:
            holder.update(injected)
            yield
            return
        path = str(settings.data_dir / "checkpoints.sqlite")
        async with AsyncSqliteSaver.from_conn_string(path) as checkpointer:
            holder.update(make_engines(settings, checkpointer))
            task: asyncio.Task[None] | None = None
            if settings.routines_enabled:
                task = asyncio.create_task(run_scheduler(runner, settings.routine_interval))
            try:
                yield
            finally:
                if task is not None:
                    task.cancel()
                    with suppress(asyncio.CancelledError):
                        await task

    app = FastAPI(title="Marketing Harness API", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.web_origin],
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.state.routines = runner

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "provider": PROVIDER_KEY, "model": settings.agent_model}

    @app.get("/api/agents")
    def list_agents() -> list[dict[str, object]]:
        return [public_agent(p) for p in profiles.values()]

    @app.post("/api/agents/builder/questions")
    def builder_questions(body: DescriptionRequest) -> dict[str, list[str]]:
        return {"questions": builder_source.follow_up_questions(body.description)}

    @app.post("/api/agents/builder/draft")
    def builder_draft(body: DraftRequest) -> AgentDraft:
        answers = [{"question": item.question, "answer": item.answer} for item in body.answers]
        return builder_source.draft_agent(body.description, answers)

    @app.post("/api/agents", status_code=201)
    def create_agent(body: NewAgent) -> dict[str, object]:
        name = clean_agent_name(body.name)
        tagline = " ".join(body.tagline.split())
        if not tagline:
            raise HTTPException(422, "Die Kurzbeschreibung darf nicht leer sein")
        if body.model is not None and body.model.provider not in holder:
            raise HTTPException(422, "Unbekannter Anbieter")
        suggestions = [" ".join(item.split()) for item in body.suggestions if item.strip()]
        profile = add_custom_agent(
            settings.data_dir,
            settings.team_file,
            name=name,
            tagline=tagline,
            color=body.color.lower(),
            suggestions=suggestions,
            instructions=body.instructions,
            goals=body.goals,
        )
        if body.model is not None:
            store.set_agent_model(
                profile.id, body.model.provider, body.model.model, body.model.effort
            )
        profiles.reload()
        ensure_default_routines(store, profile.id, settings.dreaming_time)
        return public_agent(profile)

    @app.delete("/api/agents/{agent_id}", status_code=204)
    def delete_agent(agent_id: str) -> None:
        profile = profile_or_404(agent_id)
        if not profile.custom:
            raise HTTPException(403, "Dieser Agent gehört zum Team und kann nicht gelöscht werden.")
        if any(chat and chat.agent_id == agent_id for chat in map(store.get_chat, busy)):
            raise HTTPException(409, "Der Agent arbeitet gerade")
        if not delete_custom_agent(settings.data_dir, agent_id):
            raise HTTPException(404, "Agent nicht gefunden")
        store.delete_agent(agent_id)
        for path in (settings.data_dir / "avatars").glob(f"{agent_id}.*"):
            path.unlink(missing_ok=True)
        profiles.reload()

    @app.patch("/api/agents/{agent_id}")
    def update_agent(agent_id: str, body: AgentName) -> dict[str, object]:
        profile = profile_or_404(agent_id)
        if body.name is not None:
            store.set_agent_name(agent_id, clean_agent_name(body.name))
        return public_agent(profile)

    @app.get("/api/agents/{agent_id}/avatar")
    def get_avatar(agent_id: str) -> FileResponse:
        profile_or_404(agent_id)
        ext = store.agent_settings(agent_id).avatar
        path = settings.data_dir / "avatars" / f"{agent_id}.{ext}" if ext else None
        if path is None or not path.is_file():
            raise HTTPException(404, "Kein Bild gesetzt")
        return FileResponse(path, media_type=AVATAR_TYPES.get(ext or "", "image/png"))

    @app.post("/api/agents/{agent_id}/avatar")
    def upload_avatar(agent_id: str, body: AvatarUpload) -> dict[str, object]:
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
        return public_agent(profile)

    @app.delete("/api/agents/{agent_id}/avatar", status_code=204)
    def delete_avatar(agent_id: str) -> None:
        profile_or_404(agent_id)
        ext = store.agent_settings(agent_id).avatar
        if ext:
            (settings.data_dir / "avatars" / f"{agent_id}.{ext}").unlink(missing_ok=True)
        store.clear_agent_avatar(agent_id)

    @app.get("/api/agents/{agent_id}/skills")
    def get_skills(agent_id: str) -> list[dict[str, str]]:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        return [
            {
                "name": skill.name,
                "description": skill.description,
                "content": (workspace / skill.path.lstrip("/")).read_text(encoding="utf-8"),
            }
            for skill in list_skills(workspace)
        ]

    @app.get("/api/agents/{agent_id}/instructions")
    def get_instructions(agent_id: str) -> dict[str, str]:
        profile = profile_or_404(agent_id)
        path = prepare_workspace(settings.data_dir, profile) / "instructions.md"
        return {"content": path.read_text(encoding="utf-8") if path.is_file() else ""}

    @app.put("/api/agents/{agent_id}/instructions")
    def save_instructions(agent_id: str, body: Instructions) -> dict[str, str]:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        (workspace / "instructions.md").write_text(body.content, encoding="utf-8", newline="\n")
        return {"content": body.content}

    @app.get("/api/agents/{agent_id}/memory")
    def get_memory(agent_id: str) -> dict[str, str]:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        return {"content": read_bot_memory(workspace, profile.name)}

    @app.put("/api/agents/{agent_id}/memory")
    def save_memory(agent_id: str, body: Memory) -> dict[str, str]:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        write_bot_memory(workspace, body.content)
        return {"content": body.content}

    @app.delete("/api/agents/{agent_id}/memory", status_code=204)
    def clear_memory(agent_id: str) -> None:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        reset_bot_memory(workspace, profile.name)

    def goal_dict(goal: Goal) -> dict[str, str]:
        return {
            "slug": goal.slug,
            "title": goal.title,
            "status": goal.status,
            "created": goal.created,
            "updated": goal.updated,
            "desired_outcome": goal.desired_outcome,
            "current_state": goal.current_state,
            "next_step": goal.next_step,
        }

    @app.get("/api/agents/{agent_id}/goals")
    def get_goals(agent_id: str) -> list[dict[str, str]]:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        return [goal_dict(goal) for goal in list_goals(workspace)]

    @app.post("/api/agents/{agent_id}/goals", status_code=201)
    def create_goal(agent_id: str, body: GoalCreate) -> dict[str, str]:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        goal = write_goal(
            workspace,
            body.title,
            body.desired_outcome,
            body.next_step,
            body.current_state,
        )
        return goal_dict(goal)

    @app.patch("/api/agents/{agent_id}/goals/{slug}")
    def patch_goal(agent_id: str, slug: str, body: GoalUpdate) -> dict[str, str]:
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
        return goal_dict(goal)

    def routine_json(routine: Routine) -> dict[str, object]:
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
            "last_message": routine.last_message,
            "running": routine.id in runner.running,
        }

    def sorted_routines(agent_id: str) -> list[Routine]:
        routines = store.list_routines(agent_id)
        routines.sort(
            key=lambda item: (item.kind != DREAMING_KIND, item.time, item.name.casefold())
        )
        return routines

    @app.get("/api/agents/{agent_id}/routines")
    def get_routines(agent_id: str) -> list[dict[str, object]]:
        profile_or_404(agent_id)
        ensure_default_routines(store, agent_id, settings.dreaming_time)
        return [routine_json(routine) for routine in sorted_routines(agent_id)]

    @app.post("/api/agents/{agent_id}/routines", status_code=201)
    def create_routine(agent_id: str, body: RoutineCreate) -> dict[str, object]:
        profile_or_404(agent_id)
        routine = store.create_routine(
            agent_id,
            name=body.name,
            kind=CUSTOM_KIND,
            prompt=body.prompt,
            time=body.time,
            enabled=body.enabled,
        )
        return routine_json(routine)

    @app.patch("/api/agents/{agent_id}/routines/{routine_id}")
    def patch_routine(agent_id: str, routine_id: str, body: RoutineUpdate) -> dict[str, object]:
        profile_or_404(agent_id)
        routine = routine_or_404(agent_id, routine_id)
        if routine.kind == DREAMING_KIND and (body.name is not None or body.prompt is not None):
            raise HTTPException(
                422, "Name und Auftrag der Dreaming-Routine können nicht geändert werden."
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
        return routine_json(updated)

    @app.delete("/api/agents/{agent_id}/routines/{routine_id}", status_code=204)
    def delete_routine(agent_id: str, routine_id: str) -> None:
        profile_or_404(agent_id)
        routine = routine_or_404(agent_id, routine_id)
        if routine.kind == DREAMING_KIND:
            raise HTTPException(403, DREAMING_DELETE_ERROR)
        store.delete_routine(routine.id)

    @app.post("/api/agents/{agent_id}/routines/{routine_id}/run", status_code=202)
    async def run_routine(agent_id: str, routine_id: str) -> dict[str, str]:
        profile_or_404(agent_id)
        routine = routine_or_404(agent_id, routine_id)
        if routine.id in runner.running or (routine.chat_id and routine.chat_id in busy):
            raise HTTPException(409, "Die Routine läuft gerade")
        if not runner.start(routine):
            raise HTTPException(409, "Die Routine läuft gerade")
        return {"status": "started"}

    @app.get("/api/knowledge/overview")
    def get_knowledge_overview() -> dict[str, object]:
        agents = [
            {
                "id": profile.id,
                "name": profile.name,
                "color": str(profile.template.ui.get("color") or DEFAULT_AGENT_COLOR),
            }
            for profile in profiles.values()
        ]
        return knowledge_overview(settings.data_dir, agents)

    @app.get("/api/knowledge/brand")
    def get_brand_profile() -> dict[str, object]:
        return load_brand_profile(settings.data_dir)

    @app.post("/api/knowledge/brand/refresh")
    def refresh_brand() -> dict[str, object]:
        return refresh_brand_profile(settings.data_dir, brand_source)

    @app.get("/api/knowledge/rules")
    def get_rules() -> dict[str, str]:
        return {"content": read_rules(settings.data_dir)}

    @app.put("/api/knowledge/rules")
    def save_rules(body: Rules) -> dict[str, str]:
        write_rules(settings.data_dir, body.content)
        return {"content": body.content}

    @app.get("/api/knowledge/documents")
    def list_knowledge_documents() -> list[dict[str, object]]:
        return list_documents(settings.data_dir)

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

    @app.delete("/api/knowledge/documents/{doc_id}", status_code=204)
    def remove_knowledge_document(doc_id: str, background_tasks: BackgroundTasks) -> None:
        if not delete_document(settings.data_dir, doc_id):
            raise HTTPException(404, "Dokument nicht gefunden")
        background_tasks.add_task(refresh_brand_profile, settings.data_dir, brand_source)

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

    @app.get("/api/knowledge/documents/{doc_id}/text")
    def knowledge_document_text(doc_id: str) -> dict[str, str]:
        text = document_text(settings.data_dir, doc_id)
        if text is None:
            raise HTTPException(404, "Dokument nicht gefunden")
        return {"content": text}

    @app.get("/api/agents/{agent_id}/library")
    def list_library(agent_id: str) -> list[dict[str, object]]:
        profile = profile_or_404(agent_id)
        workspace = prepare_workspace(settings.data_dir, profile)
        entries: list[tuple[float, dict[str, object]]] = []
        for path in workspace.rglob("*"):
            if not path.is_file():
                continue
            rel = path.relative_to(workspace)
            if library_excluded(rel) or file_kind(path) == "other":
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
                        "kind": file_kind(path),
                    },
                )
            )
        entries.sort(key=lambda item: item[0], reverse=True)
        return [entry for _, entry in entries]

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
        if library_excluded(candidate.relative_to(workspace)):
            raise HTTPException(404, "Datei nicht gefunden")
        kind = file_kind(candidate)
        media_type = mimetypes.guess_type(candidate.name)[0] or "application/octet-stream"
        inline = kind == "image" or (kind == "media" and media_type.startswith("video/"))
        return FileResponse(
            candidate,
            media_type=media_type,
            filename=candidate.name,
            content_disposition_type="inline" if inline else "attachment",
            headers={"X-Content-Type-Options": "nosniff"},
        )

    @app.get("/api/providers")
    async def list_providers(refresh: bool = False) -> list[dict[str, object]]:
        return [p.public() for p in await provider_source.check_all(refresh)]

    @app.put("/api/agents/{agent_id}/model")
    async def set_model(agent_id: str, body: ModelChoice) -> dict[str, str | None]:
        profile_or_404(agent_id)
        if body.provider not in holder:
            raise HTTPException(422, "Unbekannter Anbieter")
        stored = store.agent_model(agent_id)
        same_choice = stored is not None and stored[0] == body.provider and stored[1] == body.model
        target_model = body.model or settings.agent_model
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

    @app.delete("/api/agents/{agent_id}/chats", status_code=204)
    def delete_all_chats(agent_id: str) -> None:
        profile_or_404(agent_id)
        store.delete_chats(agent_id)

    @app.post("/api/agents/{agent_id}/memory/reset", status_code=204)
    def reset_memory(agent_id: str) -> None:
        profile = profile_or_404(agent_id)
        if any(chat and chat.agent_id == agent_id for chat in map(store.get_chat, busy)):
            raise HTTPException(409, "Der Agent arbeitet gerade")
        if not profile.custom:
            shutil.rmtree(settings.data_dir / "agents" / agent_id, ignore_errors=True)
        workspace = prepare_workspace(settings.data_dir, profile)
        reset_bot_memory(workspace, profile.name)

    @app.get("/api/agents/{agent_id}/chats")
    def list_chats(agent_id: str) -> list[dict[str, str]]:
        profile_or_404(agent_id)
        return [c.public() for c in store.list_chats(agent_id)]

    @app.post("/api/agents/{agent_id}/chats", status_code=201)
    def create_chat(agent_id: str) -> dict[str, str]:
        profile_or_404(agent_id)
        return store.create_chat(agent_id).public()

    @app.patch("/api/chats/{chat_id}")
    def rename_chat(chat_id: str, body: RenameChat) -> dict[str, str]:
        chat_or_404(chat_id)
        store.rename_chat(chat_id, " ".join(body.title.split()))
        return chat_or_404(chat_id).public()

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

    @app.delete("/api/chats/{chat_id}", status_code=204)
    def delete_chat(chat_id: str) -> None:
        chat_or_404(chat_id)
        store.delete_chat(chat_id)

    pending: dict[str, oauth.PendingLogin] = {}
    redirect_uri = f"{settings.public_url}/api/oauth/callback"

    @app.get("/api/tools")
    def list_catalog() -> list[dict[str, str]]:
        return [entry.public() for entry in catalog.values()]

    @app.get("/api/tools/{key}/icon", response_model=None)
    async def app_icon(key: str) -> FileResponse:
        if key not in catalog:
            raise HTTPException(404, "App nicht im Katalog")
        entry = catalog[key]
        icon = await fetch_icon(entry.domain, settings.data_dir / "icons" / key, entry.icon)
        if icon is None:
            raise HTTPException(404, "Kein Logo gefunden")
        return FileResponse(icon, headers={"Cache-Control": "max-age=604800"})

    @app.get("/api/agents/{agent_id}/tools")
    def list_connections(agent_id: str) -> list[dict[str, str]]:
        profile_or_404(agent_id)
        return [
            {"key": key, "name": values.get("name", key)}
            for key, values in store.connections(agent_id).items()
        ]

    @app.post("/api/agents/{agent_id}/tools/{key}/connect")
    async def connect_app(agent_id: str, key: str) -> dict[str, str]:
        profile_or_404(agent_id)
        if key not in catalog:
            raise HTTPException(404, "App nicht im Katalog")
        entry = catalog[key]
        return await start_login(agent_id, key, entry.name, entry.url)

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
            return await start_login(agent_id, key, name, body.url)
        store.save_connection(agent_id, key, {"name": name, "url": body.url})
        return {"status": "connected", "key": key}

    async def start_login(agent_id: str, key: str, name: str, url: str) -> dict[str, str]:
        try:
            metadata = await oauth.discover(url)
            client = await registered_client(metadata)
        except oauth.OAuthError as error:
            raise HTTPException(422, str(error)) from error
        except Exception as error:  # noqa: BLE001 - network errors are shown, not raised
            raise HTTPException(502, f"{name} ist gerade nicht erreichbar.") from error
        verifier, challenge = oauth.pkce_pair()
        state = secrets.token_urlsafe(24)
        login = oauth.PendingLogin(agent_id, key, name, url, verifier, client, metadata)
        pending[state] = login
        return {
            "status": "login",
            "url": oauth.authorization_url(login, state, challenge, redirect_uri),
        }

    async def registered_client(metadata: dict[str, object]) -> dict[str, object]:
        issuer = str(metadata.get("issuer") or metadata["authorization_endpoint"])
        client = store.oauth_client(issuer, redirect_uri)
        if client is None:
            client = await oauth.register_client(metadata, redirect_uri)
            store.save_oauth_client(issuer, redirect_uri, client)
        return client

    @app.get("/api/oauth/callback", response_class=HTMLResponse)
    async def oauth_callback(state: str = "", code: str = "", error: str = "") -> str:
        login = pending.pop(state, None)
        if login is None or not code:
            return callback_page(settings.web_origin, False, error or "Anmeldung abgebrochen.")
        try:
            tokens = await oauth.exchange_code(login, code, redirect_uri)
        except oauth.OAuthError as failure:
            return callback_page(settings.web_origin, False, str(failure))
        values = {
            "name": login.name,
            "url": login.server_url,
            "token_endpoint": login.metadata["token_endpoint"],
            "client": login.client,
            **oauth.token_values(tokens),
        }
        store.save_connection(login.agent_id, login.key, values)
        return callback_page(settings.web_origin, True, f"{login.name} ist verbunden.")

    @app.delete("/api/agents/{agent_id}/tools/{tool_key}", status_code=204)
    def disconnect_tool(agent_id: str, tool_key: str) -> None:
        profile_or_404(agent_id)
        store.delete_connection(agent_id, tool_key)

    @app.get("/api/chats/{chat_id}/messages")
    def list_messages(chat_id: str) -> list[dict[str, Any]]:
        chat_or_404(chat_id)
        return store.list_messages(chat_id)

    @app.post("/api/chats/{chat_id}/messages")
    async def send_message(chat_id: str, body: SendMessage) -> StreamingResponse:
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
        return await start_turn(chat, engine_text, history)

    @app.post("/api/chats/{chat_id}/regenerate")
    async def regenerate(chat_id: str) -> StreamingResponse:
        chat = chat_or_404(chat_id)
        if chat_id in busy:
            raise HTTPException(409, "Der Agent antwortet in diesem Chat noch")
        question = store.drop_last_answer(chat_id)
        if question is None:
            raise HTTPException(409, "Es gibt keine Antwort zum Neu-Erzeugen")
        history = store.list_messages(chat_id)[:-1]
        text = f"Bitte beantworte meine letzte Nachricht noch einmal neu und anders:\n{question}"
        return await start_turn(chat, text, history)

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
    error: str | None = "Abgebrochen"
    try:
        async with aclosing(engine.run(request)) as events:
            async for event in events:
                if event.kind == "session":
                    store.set_session(chat_id, event.text)
                    continue
                if event.kind == "media":
                    item = media_item(event)
                    if item is not None:
                        media.append(item)
                        yield sse("media", item)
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
        store.add_message(chat_id, "assistant", "".join(answer), error, media or None)
        if error is not None and not request.resume:
            store.reset_session(chat_id)
        busy.discard(chat_id)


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

    import uvicorn

    port = int(os.environ.get("HARNESS_PORT", "8000"))
    uvicorn.run("harness_api.main:create_app", factory=True, host="127.0.0.1", port=port)
