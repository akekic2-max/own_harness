"""Routes for the knowledge all bots share: brand, rules and documents."""

import mimetypes
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from harness_api.brand import (
    BrandProfileBuilder,
    edit_brand_profile,
    load_brand_profile,
    localize_brand_profile,
    refresh_brand_profile,
)
from harness_api.brand_edits import BrandChanges
from harness_api.i18n import language_from
from harness_api.knowledge import (
    KnowledgeError,
    document_file,
    document_text,
    list_documents,
    read_rules,
    write_rules,
)
from harness_api.shared_documents import SharedDocuments
from harness_api.uploads import decode_upload


class Rules(BaseModel):
    """The company rules every agent follows in each conversation."""

    content: str = Field(max_length=50_000)


class KnowledgeUpload(BaseModel):
    """A knowledge document sent by the browser, base64-encoded."""

    name: str = Field(min_length=1, max_length=200)
    data: str = Field(max_length=28_000_000)


def knowledge_router(
    data_dir: Path,
    brand_builder: BrandProfileBuilder,
) -> APIRouter:
    """Build the routes; `Permissions` lets only the admin change most of it."""
    router = APIRouter()

    documents = SharedDocuments(data_dir, brand_builder)

    # Gilt für alle Bots gemeinsam.
    @router.get("/api/knowledge/brand")
    def get_brand_profile(request: Request) -> dict[str, object]:
        return localize_brand_profile(load_brand_profile(data_dir), language_from(request))

    # Eigene Änderungen am Markenprofil. Sie bleiben, auch wenn die Dokumente neu gelesen werden.
    @router.patch("/api/knowledge/brand")
    def edit_brand(body: BrandChanges, request: Request) -> dict[str, object]:
        profile = edit_brand_profile(data_dir, body.sent())
        return localize_brand_profile(profile, language_from(request))

    # Liest das Markenprofil neu aus den Dokumenten. Das kostet eine KI-Anfrage.
    @router.post("/api/knowledge/brand/refresh")
    def refresh_brand(request: Request) -> dict[str, object]:
        profile = refresh_brand_profile(data_dir, brand_builder)
        return localize_brand_profile(profile, language_from(request))

    # Feste Vorgaben für jedes Gespräch. Die Bots lesen sie nur, ändern können sie der Admin und
    # der Curator.
    @router.get("/api/knowledge/rules")
    def get_rules() -> dict[str, str]:
        return {"content": read_rules(data_dir)}

    @router.put("/api/knowledge/rules")
    def save_rules(body: Rules) -> dict[str, str]:
        write_rules(data_dir, body.content)
        return {"content": body.content}

    # Übersicht der hochgeladenen Dokumente, ohne deren Text.
    @router.get("/api/knowledge/documents")
    def list_knowledge_documents() -> list[dict[str, object]]:
        return list_documents(data_dir)

    # Speichert Original und Text.
    @router.post("/api/knowledge/documents", status_code=201)
    def upload_knowledge_document(
        body: KnowledgeUpload, background_tasks: BackgroundTasks
    ) -> dict[str, object]:
        data = decode_upload(body.data)
        try:
            return documents.add(body.name, data, background_tasks.add_task)
        except KnowledgeError as error:
            raise HTTPException(error.status_code, str(error)) from error

    @router.delete("/api/knowledge/documents/{doc_id}", status_code=204)
    def remove_knowledge_document(doc_id: str, background_tasks: BackgroundTasks) -> None:
        if not documents.remove(doc_id, background_tasks.add_task):
            raise HTTPException(404, "Dokument nicht gefunden")

    # Das Original immer als Download, nie im Browser geöffnet: Eine Datei könnte Skripte
    # enthalten.
    @router.get("/api/knowledge/documents/{doc_id}/file", response_model=None)
    def download_knowledge_document(doc_id: str) -> FileResponse:
        found = document_file(data_dir, doc_id)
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
    @router.get("/api/knowledge/documents/{doc_id}/text")
    def knowledge_document_text(doc_id: str) -> dict[str, str]:
        text = document_text(data_dir, doc_id)
        if text is None:
            raise HTTPException(404, "Dokument nicht gefunden")
        return {"content": text}

    return router
