"""HTTP API of the marketing harness."""

import asyncio
import json
from collections.abc import AsyncIterator
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from harness_api.config import Settings, load_settings
from harness_api.engine import AgentEngine, EngineEvent, TurnRequest
from harness_api.engine.claude_cli import ClaudeCliEngine
from harness_api.profiles import AgentProfile, load_profiles
from harness_api.store import Chat, Store


class SendMessage(BaseModel):
    """A message a person sends to an agent."""

    content: str = Field(min_length=1, max_length=20_000)


def make_engine(settings: Settings) -> AgentEngine:
    """Build the engine selected by `AGENT_ENGINE`."""
    if settings.engine == "claude_cli":
        return ClaudeCliEngine(settings.claude_bin, settings.claude_model)
    msg = f"AGENT_ENGINE={settings.engine} is not available yet; use claude_cli."
    raise ValueError(msg)


def agent_json(profile: AgentProfile) -> dict[str, object]:
    """Return what the frontend shows about an agent."""
    template = profile.template
    return {
        "id": profile.id,
        "name": profile.name,
        "owner": profile.owner,
        "template": {
            "key": template.key,
            "label": template.label,
            "tagline": template.tagline,
            "color": template.color,
            "suggestions": list(template.suggestions),
        },
    }


def prepare_workspace(data_dir: Path, profile: AgentProfile) -> Path:
    """Create the agent's working folder with its notes file on first use."""
    workspace = data_dir / "agents" / profile.id
    workspace.mkdir(parents=True, exist_ok=True)
    notes = workspace / "CLAUDE.md"
    if not notes.exists():
        notes.write_text(f"# Notizen von {profile.name}\n\n", encoding="utf-8")
    return workspace


def sse(event: str, data: dict[str, str]) -> str:
    """Format one server-sent event."""
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def create_app(settings: Settings | None = None, engine: AgentEngine | None = None) -> FastAPI:
    """Build the FastAPI app; tests pass their own settings and engine."""
    settings = settings or load_settings()
    profiles = load_profiles(settings.agents_file)
    store = Store(settings.data_dir / "harness.sqlite")
    engine = engine or make_engine(settings)
    busy: set[str] = set()

    app = FastAPI(title="Marketing Harness API")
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
        return {"status": "ok", "engine": settings.engine}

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
        )
        return StreamingResponse(
            _stream_turn(engine, store, chat_id, request, busy),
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
    import uvicorn

    uvicorn.run("harness_api.main:create_app", factory=True, host="127.0.0.1", port=8000)
