"""Routes for a bot's skills: list them, save a workflow from a chat, delete it again."""

from collections.abc import Callable, Mapping
from pathlib import Path

from fastapi import APIRouter, HTTPException

from harness_api.agent_builder import AgentBuilder
from harness_api.own_skills import SkillDraft, delete_skill, save_skill
from harness_api.profiles import AgentProfile
from harness_api.store import Store
from harness_api.workspace import list_skills, prepare_workspace

# So viel Chat liest die KI für einen Entwurf. Bei längeren Chats zählt das Ende, dort steht die
# Fassung, mit der die Person zufrieden war.
TRANSCRIPT_LIMIT = 60_000


def skill_router(
    data_dir: Path,
    store: Store,
    profiles: Mapping[str, AgentProfile],
    builder: AgentBuilder,
    bot_name: Callable[[str], str],
) -> APIRouter:
    """Build the routes; `Permissions` lets only the bot's owner save and delete."""
    router = APIRouter()

    # Skills liegen im Ordner des Bots, deshalb brauchen ihn alle Wege hier.
    def workspace_of(agent_id: str) -> Path:
        if agent_id not in profiles:
            raise HTTPException(404, "Agent nicht gefunden")
        return prepare_workspace(data_dir, profiles[agent_id])

    # „own“ markiert Skills, die aus einem Chat entstanden sind. Nur sie lassen sich löschen.
    @router.get("/api/agents/{agent_id}/skills")
    def get_skills(agent_id: str) -> list[dict[str, object]]:
        workspace = workspace_of(agent_id)
        return [
            {
                "name": skill.name,
                "title": skill.title,
                "description": skill.description,
                "content": (workspace / skill.path.lstrip("/")).read_text(encoding="utf-8"),
                "own": skill.own,
            }
            for skill in list_skills(workspace)
        ]

    # Gespeichert wird hier noch nichts: Die Person prüft den Entwurf zuerst.
    @router.post("/api/chats/{chat_id}/skill-draft")
    def draft_skill(chat_id: str) -> SkillDraft:
        chat = store.get_chat(chat_id)
        if chat is None:
            raise HTTPException(404, "Chat nicht gefunden")
        messages = [item for item in store.list_messages(chat_id) if item["content"]]
        if not any(item["role"] == "assistant" for item in messages):
            raise HTTPException(409, "In diesem Chat steht noch kein Ablauf.")
        lines = [
            f"{'Person' if item['role'] == 'user' else 'Bot'}: {item['content']}"
            for item in messages
        ]
        return builder.draft_skill(bot_name(chat.agent_id), "\n\n".join(lines)[-TRANSCRIPT_LIMIT:])

    # Speichert den geprüften Vorschlag. Einen vorhandenen Skill überschreibt er nie.
    @router.post("/api/agents/{agent_id}/skills", status_code=201)
    def create_skill(agent_id: str, body: SkillDraft) -> dict[str, str]:
        name = save_skill(workspace_of(agent_id), body)
        if name is None:
            raise HTTPException(409, "Es gibt schon einen Skill mit diesem Namen.")
        return {"name": name}

    @router.delete("/api/agents/{agent_id}/skills/{name}", status_code=204)
    def remove_skill(agent_id: str, name: str) -> None:
        if not delete_skill(workspace_of(agent_id), name):
            raise HTTPException(404, "Skill nicht gefunden")

    return router
