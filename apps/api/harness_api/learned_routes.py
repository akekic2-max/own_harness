"""Routes for learned knowledge: reports of the bots, topics, and the curator with its changes."""

from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from harness_api.access import person_of
from harness_api.berlin_time import TIME_PATTERN
from harness_api.bots import Bots
from harness_api.config import Settings
from harness_api.curator import (
    CuratorRunner,
    RevertError,
    curator_settings,
    revert_knowledge_change,
    save_curator_settings,
)
from harness_api.i18n import Language, language_from, tr
from harness_api.knowledge import fachwissen_overview, fachwissen_text
from harness_api.knowledge_origin import KnowledgeOrigin, readable_source
from harness_api.people import People
from harness_api.store import KnowledgeChange, KnowledgeFlag, Store


class FlagUpdate(BaseModel):
    """A manual status change of one knowledge flag."""

    status: Literal["verworfen", "offen"]


class CuratorConfig(BaseModel):
    """Optional changes to the curator's daily schedule."""

    time: str | None = Field(default=None, pattern=TIME_PATTERN)
    enabled: bool | None = None


def learned_router(
    settings: Settings,
    store: Store,
    people: People,
    bots: Bots,
    runner: CuratorRunner,
) -> APIRouter:
    """Build the routes; `runner` is the curator that maintains the topics every night."""
    router = APIRouter()

    # Meldungen kommen von den Bots über das Tool wissen_melden (flagging.py).
    def flag_json(flag: KnowledgeFlag, language: Language | str = "de") -> dict[str, object]:
        return {
            "id": flag.id,
            "agent_id": flag.agent_id,
            "agent_name": tr(bots.name(flag.agent_id), language),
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
    @router.get("/api/knowledge/flags")
    def list_knowledge_flags(
        request: Request,
        status: str | None = Query(default=None, pattern=r"^(offen|erledigt|verworfen)$"),
    ) -> list[dict[str, object]]:
        return [flag_json(flag, language_from(request)) for flag in store.list_flags(status)]

    # Der Admin verwirft eine Meldung oder öffnet sie wieder. „Erledigt“ setzt nur der Curator.
    @router.patch("/api/knowledge/flags/{flag_id}")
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
            {"id": bot_id, "name": tr(bots.name(bot_id), language)}
            for bot_id in bot_ids
            if person.is_admin or people.may_use(person, bot_id)
        ]

    # Fachwissen sind Themen-Dateien, die der Curator aus Meldungen und Chats pflegt.
    @router.get("/api/knowledge/fachwissen")
    def list_fachwissen(request: Request) -> list[dict[str, object]]:
        origin = knowledge_origin()
        topics = fachwissen_overview(settings.data_dir)
        for topic in topics:
            topic["agents"] = origin_bots(request, origin.bots(topic["path"], topic.pop("text")))
        return topics

    # Der Text eines Themas.
    @router.get("/api/knowledge/fachwissen/{name}")
    def get_fachwissen(name: str) -> dict[str, str]:
        content = fachwissen_text(settings.data_dir, name)
        if content is None:
            raise HTTPException(404, "Thema nicht gefunden")
        return {"path": f"fachwissen/{name}.md", "content": content}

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
            "running": runner.running,
            "last_run": last_run,
            "open_flags": store.count_flags("offen"),
        }

    @router.get("/api/knowledge/curator")
    def get_curator(request: Request) -> dict[str, object]:
        return curator_payload(language_from(request))

    # Uhrzeit und An/Aus des nächtlichen Laufs.
    @router.put("/api/knowledge/curator")
    def update_curator(request: Request, body: CuratorConfig) -> dict[str, object]:
        save_curator_settings(store, settings.curator_time, time=body.time, enabled=body.enabled)
        return curator_payload(language_from(request))

    # Startet den Curator sofort, aber nie zweimal gleichzeitig.
    @router.post("/api/knowledge/curator/run", status_code=202)
    async def run_curator() -> dict[str, str]:
        if not runner.start():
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
    @router.get("/api/knowledge/changes")
    def list_knowledge_changes(
        request: Request,
        limit: int = Query(default=100, ge=1, le=1000),
    ) -> list[dict[str, object]]:
        origin = knowledge_origin()
        changes = store.list_knowledge_changes(limit)
        return [change_json(request, change, origin) for change in changes]

    # Macht eine Änderung des Curators rückgängig.
    @router.post("/api/knowledge/changes/{change_id}/revert")
    def revert_change(request: Request, change_id: int) -> dict[str, object]:
        try:
            change = revert_knowledge_change(store, settings.data_dir, change_id)
        except RevertError as error:
            raise HTTPException(error.status_code, str(error)) from error
        return change_json(request, change, knowledge_origin())

    return router
