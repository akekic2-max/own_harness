"""Routes for what lies in a bot's folder: instructions, memory and library."""

import mimetypes
import shutil
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from harness_api.bots import Bots
from harness_api.conversations import Conversations
from harness_api.copied_rules import customised_sections
from harness_api.knowledge import read_bot_memory, reset_bot_memory, write_bot_memory
from harness_api.library import file_kind, find_library_file, library_files


class Instructions(BaseModel):
    """The agent's instructions.md content."""

    content: str = Field(max_length=100_000)


class Memory(BaseModel):
    """The agent's learned-memory file content."""

    content: str = Field(max_length=100_000)


def workspace_router(
    data_dir: Path,
    bots: Bots,
    conversations: Conversations,
) -> APIRouter:
    """Build the routes; nothing is reset while the bot is answering."""
    router = APIRouter()

    # Zu den eigenen Anweisungen gehören die Grundregeln aller Bots, so wie der Bot sie liest.
    def instructions_view(agent_id: str, content: str) -> dict[str, object]:
        return {
            "content": content,
            "base_rules": bots.get(agent_id).system_prompt(),
            "customised_sections": customised_sections(content),
        }

    # Anweisungen und Gedächtnis sind Textdateien im Ordner des Bots.
    @router.get("/api/agents/{agent_id}/instructions")
    def get_instructions(agent_id: str) -> dict[str, object]:
        path = bots.workspace(agent_id) / "instructions.md"
        content = path.read_text(encoding="utf-8") if path.is_file() else ""
        return instructions_view(agent_id, content)

    # Der Bot selbst darf seine Anweisungen nur lesen, ändern kann sie nur die Person.
    @router.put("/api/agents/{agent_id}/instructions")
    def save_instructions(agent_id: str, body: Instructions) -> dict[str, object]:
        workspace = bots.workspace(agent_id)
        (workspace / "instructions.md").write_text(body.content, encoding="utf-8", newline="\n")
        return instructions_view(agent_id, body.content)

    # Was der Bot über die Person und seine Arbeit gelernt hat (memories/user/AGENTS.md).
    @router.get("/api/agents/{agent_id}/memory")
    def get_memory(agent_id: str) -> dict[str, str]:
        return {"content": read_bot_memory(bots.workspace(agent_id), bots.get(agent_id).name)}

    # Die Person darf das Gelernte berichtigen.
    @router.put("/api/agents/{agent_id}/memory")
    def save_memory(agent_id: str, body: Memory) -> dict[str, str]:
        write_bot_memory(bots.workspace(agent_id), body.content)
        return {"content": body.content}

    # Leert nur das Gedächtnis. Anweisungen und Dateien bleiben, anders als bei reset_memory.
    @router.delete("/api/agents/{agent_id}/memory", status_code=204)
    def clear_memory(agent_id: str) -> None:
        reset_bot_memory(bots.workspace(agent_id), bots.get(agent_id).name)

    # Setzt den Bot zurück. Bei Bots aus team.toml wird der ganze Ordner gelöscht und neu aus der
    # Vorlage kopiert. Eigene Bots haben keine Vorlage, bei ihnen wird nur das Gedächtnis geleert.
    @router.post("/api/agents/{agent_id}/memory/reset", status_code=204)
    def reset_memory(agent_id: str) -> None:
        profile = bots.get(agent_id)
        if conversations.bot_is_answering(agent_id):
            raise HTTPException(409, "Der Agent arbeitet gerade")
        if not profile.custom:
            shutil.rmtree(data_dir / "agents" / agent_id, ignore_errors=True)
        reset_bot_memory(bots.workspace(agent_id), profile.name)

    # Zeigt Bilder, Videos und Dokumente aus dem Ordner des Bots, aber keine Arbeitsnotizen.
    @router.get("/api/agents/{agent_id}/library")
    def list_library(agent_id: str) -> list[dict[str, object]]:
        return library_files(bots.workspace(agent_id))

    # Bilder und Videos zeigt der Browser direkt, alles andere lädt er herunter.
    @router.get("/api/agents/{agent_id}/library/file", response_model=None)
    def library_file(
        agent_id: str, path: str = Query(min_length=1, max_length=500)
    ) -> FileResponse:
        workspace = bots.workspace(agent_id)
        file = find_library_file(workspace, path)
        if file is None:
            raise HTTPException(404, "Datei nicht gefunden")
        kind = file_kind(file.relative_to(workspace.resolve()))
        media_type = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
        inline = kind == "image" or (kind == "media" and media_type.startswith("video/"))
        return FileResponse(
            file,
            media_type=media_type,
            filename=file.name,
            content_disposition_type="inline" if inline else "attachment",
            headers={"X-Content-Type-Options": "nosniff"},
        )

    return router
