"""HTTP API of the marketing harness."""

import asyncio
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from pydantic import BaseModel, Field

from harness_api.config import Settings, load_settings
from harness_api.engine import AgentEngine, EngineEvent, McpServer, TurnRequest
from harness_api.engine.claude_cli import ClaudeCliEngine
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.profiles import AgentProfile, load_profiles
from harness_api.store import Chat, Store
from harness_api.tools import (
    CUSTOM_PREFIX,
    custom_key,
    display_name,
    load_catalog,
    missing_fields,
    server_config,
)
from harness_api.workspace import list_skills, prepare_workspace


class ConnectTool(BaseModel):
    """Values needed to connect a catalog tool (e.g. an API key)."""

    values: dict[str, str]


class ConnectCustomTool(BaseModel):
    """A custom MCP server reached by URL."""

    name: str = Field(min_length=1, max_length=60)
    url: str = Field(pattern=r"^https?://")
    token: str = ""


class SendMessage(BaseModel):
    """A message a person sends to an agent."""

    content: str = Field(min_length=1, max_length=20_000)


def make_engine(settings: Settings, checkpointer: AsyncSqliteSaver) -> AgentEngine:
    """Build the engine selected by `AGENT_ENGINE`."""
    if settings.engine == "deepagents":
        return DeepAgentsEngine(settings.agent_model, checkpointer)
    if settings.engine == "claude_cli":
        return ClaudeCliEngine(settings.claude_bin, settings.claude_model)
    msg = f"Unknown AGENT_ENGINE={settings.engine}; use deepagents or claude_cli."
    raise ValueError(msg)


def agent_json(profile: AgentProfile) -> dict[str, object]:
    """Return what the frontend shows about an agent."""
    ui = profile.template.ui
    return {
        "id": profile.id,
        "name": profile.name,
        "owner": profile.owner,
        "template": {
            "key": profile.template.key,
            "label": ui.get("label", profile.template.key),
            "tagline": ui.get("tagline", profile.template.config.get("description", "")),
            "color": ui.get("color", "#525252"),
            "suggestions": ui.get("suggestions", []),
        },
        "skills": [s.name for s in list_skills(profile.template.path)],
    }


def sse(event: str, data: dict[str, str]) -> str:
    """Format one server-sent event."""
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def create_app(settings: Settings | None = None, engine: AgentEngine | None = None) -> FastAPI:
    """Build the FastAPI app; tests pass their own settings and engine."""
    settings = settings or load_settings()
    profiles = load_profiles(settings.team_file, settings.templates_dir)
    store = Store(settings.data_dir / "harness.sqlite")
    catalog = load_catalog(settings.catalog_file)
    holder: dict[str, AgentEngine] = {}
    busy: set[str] = set()

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        if engine is not None:
            holder["engine"] = engine
            yield
            return
        path = str(settings.data_dir / "checkpoints.sqlite")
        async with AsyncSqliteSaver.from_conn_string(path) as checkpointer:
            holder["engine"] = make_engine(settings, checkpointer)
            yield

    app = FastAPI(title="Marketing Harness API", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.web_origin],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def profile_or_404(agent_id: str) -> AgentProfile:
        if agent_id not in profiles:
            raise HTTPException(404, "Agent nicht gefunden")
        return profiles[agent_id]

    def chat_or_404(chat_id: str) -> Chat:
        chat = store.get_chat(chat_id)
        if chat is None:
            raise HTTPException(404, "Chat nicht gefunden")
        return chat

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "engine": settings.engine, "model": settings.agent_model}

    @app.get("/api/agents")
    def list_agents() -> list[dict[str, object]]:
        return [agent_json(p) for p in profiles.values()]

    @app.get("/api/agents/{agent_id}/chats")
    def list_chats(agent_id: str) -> list[dict[str, str]]:
        profile_or_404(agent_id)
        return [c.public() for c in store.list_chats(agent_id)]

    @app.post("/api/agents/{agent_id}/chats", status_code=201)
    def create_chat(agent_id: str) -> dict[str, str]:
        profile_or_404(agent_id)
        return store.create_chat(agent_id).public()

    @app.delete("/api/chats/{chat_id}", status_code=204)
    def delete_chat(chat_id: str) -> None:
        chat_or_404(chat_id)
        store.delete_chat(chat_id)

    @app.get("/api/tools")
    def list_catalog() -> list[dict[str, object]]:
        return [tool.public() for tool in catalog.values()]

    @app.get("/api/agents/{agent_id}/tools")
    def list_connections(agent_id: str) -> list[dict[str, str]]:
        profile_or_404(agent_id)
        return [
            {"key": key, "name": display_name(key, values, catalog)}
            for key, values in store.connections(agent_id).items()
        ]

    @app.put("/api/agents/{agent_id}/tools/{tool_key}", status_code=204)
    def connect_tool(agent_id: str, tool_key: str, body: ConnectTool) -> None:
        profile_or_404(agent_id)
        if tool_key not in catalog:
            raise HTTPException(404, "Tool nicht im Katalog")
        missing = missing_fields(catalog[tool_key], body.values)
        if missing:
            raise HTTPException(422, "Bitte ausfüllen: " + ", ".join(missing))
        names = {f["name"] for f in catalog[tool_key].fields}
        values = {k: v.strip() for k, v in body.values.items() if k in names}
        store.save_connection(agent_id, tool_key, values)

    @app.post("/api/agents/{agent_id}/tools/custom", status_code=201)
    def connect_custom_tool(agent_id: str, body: ConnectCustomTool) -> dict[str, str]:
        profile_or_404(agent_id)
        try:
            key = custom_key(body.name)
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        store.save_connection(agent_id, key, body.model_dump())
        return {"key": key, "name": body.name}

    @app.delete("/api/agents/{agent_id}/tools/{tool_key}", status_code=204)
    def disconnect_tool(agent_id: str, tool_key: str) -> None:
        profile_or_404(agent_id)
        store.delete_connection(agent_id, tool_key)

    def mcp_servers(agent_id: str) -> dict[str, McpServer]:
        servers = {}
        for key, values in store.connections(agent_id).items():
            if key in catalog or key.startswith(CUSTOM_PREFIX):
                config = server_config(key, values, catalog)
                servers[key] = McpServer(display_name(key, values, catalog), config)
        return servers

    @app.get("/api/chats/{chat_id}/messages")
    def list_messages(chat_id: str) -> list[dict[str, str | None]]:
        chat_or_404(chat_id)
        return store.list_messages(chat_id)

    @app.post("/api/chats/{chat_id}/messages")
    def send_message(chat_id: str, body: SendMessage) -> StreamingResponse:
        chat = chat_or_404(chat_id)
        if chat_id in busy:
            raise HTTPException(409, "Der Agent antwortet in diesem Chat noch")
        profile = profile_or_404(chat.agent_id)
        busy.add(chat_id)
        store.add_message(chat_id, "user", body.content)
        request = TurnRequest(
            profile=profile,
            workspace=prepare_workspace(settings.data_dir, profile),
            session_id=chat.session_id,
            resume=chat.started,
            message=body.content,
            mcp_servers=mcp_servers(profile.id),
            private_dir=settings.data_dir / "private",
        )
        return StreamingResponse(
            _stream_turn(holder["engine"], store, chat_id, request, busy),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    return app


async def _stream_turn(
    engine: AgentEngine, store: Store, chat_id: str, request: TurnRequest, busy: set[str]
) -> AsyncIterator[str]:
    """Run a turn, forward its events and store the answer, even if the client leaves."""
    answer: list[str] = []
    error: str | None = "Abgebrochen"
    try:
        async for event in engine.run(request):
            error = _apply(event, answer, error)
            if event.kind == "done":
                store.mark_started(chat_id)
            yield sse(event.kind, {"text": event.text})
            if event.kind in ("done", "error"):
                break
    except asyncio.CancelledError:
        error = "Abgebrochen"
        raise
    finally:
        store.add_message(chat_id, "assistant", "".join(answer), error)
        if error is not None and not request.resume:
            store.reset_session(chat_id)
        busy.discard(chat_id)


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
