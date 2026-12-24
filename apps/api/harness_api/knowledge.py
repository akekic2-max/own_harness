"""Shared company knowledge and per-bot memory stored under the data directory.

Organization rules live in `wissen/organization_memory.md`, uploaded documents in
`wissen/dokumente/` with their extracted text beside them, and the index in
`wissen/index.json`. Each bot's learned memory lives in
`agents/<id>/memories/user/AGENTS.md`; the legacy per-owner memory in
`users/<owner-slug>/user_memory.md` is only read when a bot memory is seeded.
"""

import json
import re
import secrets
import unicodedata
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
from typing import Any

from docx import Document
from pypdf import PdfReader

RULES_HEADER = "# Unternehmensregeln\n"
USER_MEMORY_PREFIX = "# Gelernt über "
BOT_MEMORY_PREFIX = "# Gedächtnis von "
LEGACY_MEMORY_HEADER = "# Gelernt"
MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MAX_TEXT_CHARS = 200_000
ALLOWED_SUFFIXES = {".pdf", ".docx", ".txt", ".md"}
DOCUMENT_TYPES = ("pdf", "docx", "txt", "md")
DEFAULT_AGENT_COLOR = "#525252"
RULE_ITEM_LIMIT = 50
LATEST_DOCUMENTS_LIMIT = 5

_RULE_ITEM_RE = re.compile(r"^(?:[-*+]|\d+[.)])\s+(.+?)\s*$")


class KnowledgeError(ValueError):
    """A user-facing problem while storing or extracting a knowledge document."""

    def __init__(self, message: str, status_code: int = 422) -> None:
        """Store the German message and the HTTP status the API should return."""
        super().__init__(message)
        self.status_code = status_code


def _slugify(value: str, fallback: str) -> str:
    """Turn arbitrary text into a lowercase ASCII slug with a fallback."""
    normalized = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "-", normalized.lower()).strip("-")
    return slug[:60].strip("-") or fallback


def owner_slug(owner: str) -> str:
    """Return the folder-safe slug used for a team member's storage."""
    return _slugify(owner, "team")


def rules_path(data_dir: Path) -> Path:
    """Return the organization rules file."""
    return data_dir / "wissen" / "organization_memory.md"


def ensure_rules(data_dir: Path) -> Path:
    """Create the rules file with its header when missing and return its path."""
    path = rules_path(data_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        path.write_text(RULES_HEADER, encoding="utf-8", newline="\n")
    return path


def read_rules(data_dir: Path) -> str:
    """Return the current organization rules text."""
    return ensure_rules(data_dir).read_text(encoding="utf-8")


def write_rules(data_dir: Path, content: str) -> None:
    """Replace the organization rules text."""
    path = rules_path(data_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")


def user_memory_path(data_dir: Path, owner: str) -> Path:
    """Return the legacy per-owner memory file used to seed new bot memories."""
    return data_dir / "users" / owner_slug(owner) / "user_memory.md"


def bot_memory_header(name: str) -> str:
    """Return the header line of a bot's own learned memory."""
    return f"{BOT_MEMORY_PREFIX}{name}\n"


def bot_memory_path(workspace: Path) -> Path:
    """Return a bot's learned-memory file inside its workspace."""
    return workspace / "memories" / "user" / "AGENTS.md"


def ensure_bot_memory(workspace: Path, name: str) -> Path:
    """Create a bot's memory file with its header when missing."""
    path = bot_memory_path(workspace)
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        path.write_text(bot_memory_header(name), encoding="utf-8", newline="\n")
    return path


def read_bot_memory(workspace: Path, name: str) -> str:
    """Return a bot's learned memory text."""
    return ensure_bot_memory(workspace, name).read_text(encoding="utf-8")


def write_bot_memory(workspace: Path, content: str) -> None:
    """Replace a bot's learned memory text."""
    path = bot_memory_path(workspace)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")


def reset_bot_memory(workspace: Path, name: str) -> None:
    """Clear a bot's learned memory back to its header."""
    path = bot_memory_path(workspace)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(bot_memory_header(name), encoding="utf-8", newline="\n")


def append_bot_memory(workspace: Path, name: str, text: str) -> None:
    """Append a block of learned notes to a bot's memory."""
    piece = text.strip()
    if not piece:
        return
    path = ensure_bot_memory(workspace, name)
    current = path.read_text(encoding="utf-8")
    header = bot_memory_header(name)
    if current.strip() == header.strip():
        combined = f"{header}\n{piece}\n"
    else:
        combined = current.rstrip("\n") + "\n" + piece + "\n"
    path.write_text(combined, encoding="utf-8", newline="\n")


def _without_header(content: str, prefix: str) -> str:
    """Return the content without its leading header line when it starts with prefix."""
    lines = content.splitlines()
    if lines and lines[0].startswith(prefix):
        lines = lines[1:]
    return "\n".join(lines).strip()


def migrate_bot_memory(data_dir: Path, workspace: Path, owner: str, name: str) -> None:
    """Seed a missing bot memory from the owner's legacy memory, then migrate learned notes."""
    path = bot_memory_path(workspace)
    if not path.exists():
        header = bot_memory_header(name)
        content = header
        legacy = user_memory_path(data_dir, owner)
        if legacy.is_file():
            body = _without_header(legacy.read_text(encoding="utf-8"), USER_MEMORY_PREFIX)
            if body:
                content = f"{header}\n{body}\n"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8", newline="\n")
    migrate_legacy_memory(workspace, name)


def migrate_legacy_memory(workspace: Path, name: str) -> None:
    """Move a workspace's legacy `memories/gelernt.md` into the bot memory once.

    The legacy file is renamed to `gelernt.migrated.md` afterwards so running this
    again is a no-op, even when the old file only contained its header.
    """
    legacy = workspace / "memories" / "gelernt.md"
    if not legacy.is_file():
        return
    content = legacy.read_text(encoding="utf-8")
    lines = content.splitlines()
    body = "\n".join(lines[1:]) if lines and lines[0].strip() == LEGACY_MEMORY_HEADER else content
    if body.strip():
        append_bot_memory(workspace, name, body)
    target = legacy.with_name("gelernt.migrated.md")
    if target.exists():
        target.unlink()
    legacy.rename(target)


def ensure_knowledge(data_dir: Path) -> None:
    """Create the shared knowledge folders when missing."""
    ensure_rules(data_dir)
    documents_dir(data_dir).mkdir(parents=True, exist_ok=True)


def documents_dir(data_dir: Path) -> Path:
    """Return the folder holding uploaded originals and extracted text."""
    return data_dir / "wissen" / "dokumente"


def fachwissen_dir(data_dir: Path) -> Path:
    """Return the folder holding curator-maintained topic files."""
    return data_dir / "wissen" / "fachwissen"


def fachwissen_overview(data_dir: Path) -> list[dict[str, Any]]:
    """List the curated fachwissen topic files with title, size and modification time."""
    folder = fachwissen_dir(data_dir)
    if not folder.is_dir():
        return []
    entries: list[dict[str, Any]] = []
    for path in sorted(folder.glob("*.md")):
        if not path.is_file():
            continue
        try:
            stat = path.stat()
            text = path.read_text(encoding="utf-8")
        except OSError:
            continue
        heading = next(
            (line[2:].strip() for line in text.splitlines() if line.startswith("# ")), ""
        )
        entries.append(
            {
                "path": f"fachwissen/{path.name}",
                "title": heading or path.stem,
                "updated_at": datetime.fromtimestamp(stat.st_mtime, UTC).isoformat(),
                "size": stat.st_size,
            }
        )
    return entries


def fachwissen_text(data_dir: Path, name: str) -> str | None:
    """Return a fachwissen topic's content for a valid kebab-case name, or None."""
    if not re.fullmatch(r"[a-z0-9-]+", name):
        return None
    path = fachwissen_dir(data_dir) / f"{name}.md"
    if not path.is_file():
        return None
    return path.read_text(encoding="utf-8")


def index_path(data_dir: Path) -> Path:
    """Return the knowledge document index file."""
    return data_dir / "wissen" / "index.json"


def load_index(data_dir: Path) -> list[dict[str, Any]]:
    """Read the document index; a missing or unreadable file is an empty list."""
    path = index_path(data_dir)
    if not path.is_file():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    if not isinstance(data, list):
        return []
    return [item for item in data if isinstance(item, dict)]


def save_index(data_dir: Path, entries: list[dict[str, Any]]) -> None:
    """Write the document index."""
    path = index_path(data_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(entries, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n"
    )


def list_documents(data_dir: Path) -> list[dict[str, Any]]:
    """Return the indexed documents, newest first."""
    ordered = sorted(
        enumerate(load_index(data_dir)),
        key=lambda pair: (str(pair[1].get("uploaded_at", "")), pair[0]),
        reverse=True,
    )
    return [entry for _, entry in ordered]


def _display_name(raw: str) -> str:
    """Keep only the base name of an uploaded file, bounded to 200 characters."""
    return raw.replace("\\", "/").split("/")[-1].strip()[:200]


def _extract_pdf(data: bytes) -> tuple[str, int]:
    """Extract text and page count from a PDF, rejecting scans without text."""
    if not data.startswith(b"%PDF"):
        msg = "Die Datei ist kein gültiges PDF."
        raise KnowledgeError(msg)
    try:
        reader = PdfReader(BytesIO(data))
        pages = len(reader.pages)
        parts = [(page.extract_text() or "").strip() for page in reader.pages]
    except Exception as error:  # noqa: BLE001 - corrupt uploads are a user-facing error
        msg = "Die PDF-Datei konnte nicht gelesen werden."
        raise KnowledgeError(msg) from error
    text = "\n\n".join(part for part in parts if part).strip()
    if not text:
        msg = "Kein Text gefunden – gescannte PDFs werden noch nicht unterstützt."
        raise KnowledgeError(msg)
    return text, pages


def _extract_docx(data: bytes) -> str:
    """Extract paragraphs and table cells from a Word document."""
    if not data.startswith(b"PK\x03\x04"):
        msg = "Die Datei ist kein gültiges Word-Dokument."
        raise KnowledgeError(msg)
    try:
        document = Document(BytesIO(data))
        lines = [paragraph.text for paragraph in document.paragraphs]
        for table in document.tables:
            for row in table.rows:
                lines.append(" | ".join(cell.text.strip() for cell in row.cells))
    except Exception as error:  # noqa: BLE001 - corrupt uploads are a user-facing error
        msg = "Die Word-Datei konnte nicht gelesen werden."
        raise KnowledgeError(msg) from error
    text = "\n".join(line for line in lines if line.strip()).strip()
    if not text:
        msg = "Kein Text gefunden – die Datei enthält keinen lesbaren Text."
        raise KnowledgeError(msg)
    return text


def _extract_plain(data: bytes) -> str:
    """Decode a plain text or Markdown file as UTF-8, falling back to Latin-1."""
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("latin-1")
    text = text.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not text:
        msg = "Kein Text gefunden – die Datei ist leer."
        raise KnowledgeError(msg)
    return text


def add_document(
    data_dir: Path, name: str, data: bytes, uploaded_by: str | None = None
) -> dict[str, Any]:
    """Validate, extract and store one knowledge document, returning its index entry."""
    base_name = _display_name(name)
    if not base_name:
        msg = "Die Datei hat keinen Namen."
        raise KnowledgeError(msg)
    suffix = Path(base_name).suffix.lower()
    if suffix not in ALLOWED_SUFFIXES:
        msg = "Nur PDF, DOCX, TXT oder MD werden unterstützt."
        raise KnowledgeError(msg)
    if len(data) > MAX_UPLOAD_BYTES:
        msg = "Die Datei ist größer als 20 MB."
        raise KnowledgeError(msg, status_code=413)
    pages: int | None
    if suffix == ".pdf":
        extracted, pages = _extract_pdf(data)
    elif suffix == ".docx":
        extracted, pages = _extract_docx(data), None
    else:
        extracted, pages = _extract_plain(data), None

    folder = documents_dir(data_dir)
    folder.mkdir(parents=True, exist_ok=True)
    entries = load_index(data_dir)
    taken = {str(entry.get("id", "")) for entry in entries}
    stem = Path(base_name).stem
    while True:
        slug = f"{_slugify(stem, 'dokument')}-{secrets.token_hex(3)}"
        original_name = f"{slug}{suffix}"
        if slug not in taken and not (folder / original_name).exists():
            break
    text_name = f"{slug}.md"
    (folder / original_name).write_bytes(data)
    (folder / text_name).write_text(
        f"# {base_name}\n\n{extracted}\n", encoding="utf-8", newline="\n"
    )
    entry: dict[str, Any] = {
        "id": slug,
        "name": base_name,
        "original": original_name,
        "text": text_name,
        "size": len(data),
        "pages": pages,
        "uploaded_at": datetime.now(UTC).isoformat(),
        "uploaded_by": uploaded_by,
    }
    entries.append(entry)
    save_index(data_dir, entries)
    return entry


def _entry(data_dir: Path, doc_id: str) -> dict[str, Any] | None:
    """Find one indexed document by its id."""
    return next((entry for entry in load_index(data_dir) if entry.get("id") == doc_id), None)


def _stored_file(data_dir: Path, filename: str) -> Path | None:
    """Resolve a stored document filename, refusing anything outside the folder."""
    if not filename:
        return None
    folder = documents_dir(data_dir).resolve()
    path = (folder / filename).resolve()
    if not path.is_relative_to(folder) or not path.is_file():
        return None
    return path


def document_file(data_dir: Path, doc_id: str) -> tuple[Path, dict[str, Any]] | None:
    """Return the stored original path and index entry for a document."""
    entry = _entry(data_dir, doc_id)
    if entry is None:
        return None
    path = _stored_file(data_dir, str(entry.get("original", "")))
    return (path, entry) if path is not None else None


def document_text(data_dir: Path, doc_id: str) -> str | None:
    """Return up to `MAX_TEXT_CHARS` of a document's extracted text."""
    entry = _entry(data_dir, doc_id)
    if entry is None:
        return None
    path = _stored_file(data_dir, str(entry.get("text", "")))
    if path is None:
        return None
    return path.read_text(encoding="utf-8")[:MAX_TEXT_CHARS]


def delete_document(data_dir: Path, doc_id: str) -> bool:
    """Delete a document's files and index entry; return False when unknown."""
    entries = load_index(data_dir)
    entry = _entry(data_dir, doc_id)
    if entry is None:
        return False
    for key in ("original", "text"):
        path = _stored_file(data_dir, str(entry.get(key, "")))
        if path is not None:
            path.unlink(missing_ok=True)
    save_index(data_dir, [item for item in entries if item.get("id") != doc_id])
    return True


def _body_lines(content: str) -> list[str]:
    """Return the non-empty lines below a leading Markdown heading."""
    lines = content.splitlines()
    if lines and lines[0].lstrip().startswith("#"):
        lines = lines[1:]
    return [line for line in lines if line.strip()]


def _rule_items(content: str) -> list[str]:
    """Return every top-level bullet or numbered line of the rules without its marker."""
    items: list[str] = []
    for line in _body_lines(content):
        match = _RULE_ITEM_RE.match(line)
        if match:
            items.append(match.group(1).strip())
    return items


def document_type(name: str) -> str:
    """Return a document's lowercase file extension without the dot."""
    return Path(name).suffix.lower().lstrip(".")


def rules_overview(data_dir: Path) -> dict[str, Any]:
    """Summarize the organization rules for the knowledge dashboard."""
    path = ensure_rules(data_dir)
    content = path.read_text(encoding="utf-8")
    items = _rule_items(content)
    has_body = bool(_body_lines(content))
    updated_at = datetime.fromtimestamp(path.stat().st_mtime, UTC).isoformat() if has_body else None
    return {
        "items": items[:RULE_ITEM_LIMIT],
        "count": len(items),
        "updated_at": updated_at,
    }


def documents_overview(data_dir: Path) -> dict[str, Any]:
    """Summarize indexed documents, their file volume and file types."""
    entries = list_documents(data_dir)
    by_type = {key: 0 for key in DOCUMENT_TYPES}
    total_size = 0
    total_pages = 0
    for entry in entries:
        kind = document_type(str(entry.get("name", "")))
        if kind in by_type:
            by_type[kind] += 1
        size = entry.get("size")
        if isinstance(size, int) and not isinstance(size, bool):
            total_size += size
        pages = entry.get("pages")
        if isinstance(pages, int) and not isinstance(pages, bool):
            total_pages += pages
    return {
        "count": len(entries),
        "total_size": total_size,
        "total_pages": total_pages,
        "by_type": by_type,
        "latest": entries[:LATEST_DOCUMENTS_LIMIT],
    }


def _memory_owner(content: str, fallback: str) -> str:
    """Return the bot name named in a memory header, or the folder name as fallback."""
    lines = content.splitlines()
    if lines and lines[0].startswith(BOT_MEMORY_PREFIX):
        owner = lines[0][len(BOT_MEMORY_PREFIX) :].strip()
        if owner:
            return owner
    return fallback


# Namen fremder Bots gehen niemanden etwas an, deshalb zählen nur die übergebenen.
def memories_overview(data_dir: Path, agent_ids: set[str]) -> list[dict[str, Any]]:
    """Summarize the learned-memory files of the given bots."""
    folder = data_dir / "agents"
    if not folder.is_dir():
        return []
    memories: list[dict[str, Any]] = []
    for path in folder.glob("*/memories/user/AGENTS.md"):
        if not path.is_file() or path.parents[2].name not in agent_ids:
            continue
        content = path.read_text(encoding="utf-8")
        body = [line for line in _body_lines(content) if not line.lstrip().startswith("#")]
        memories.append(
            {
                "owner": _memory_owner(content, path.parents[2].name),
                "entries": len(body),
                "updated_at": datetime.fromtimestamp(path.stat().st_mtime, UTC).isoformat(),
            }
        )
    memories.sort(key=lambda item: str(item["owner"]).casefold())
    return memories


def knowledge_overview(data_dir: Path, agents: list[dict[str, str]]) -> dict[str, Any]:
    """Build the complete knowledge dashboard payload for the given agents."""
    from harness_api.brand import brand_summary

    return {
        "rules": rules_overview(data_dir),
        "documents": documents_overview(data_dir),
        "brand": brand_summary(data_dir),
        "memories": memories_overview(data_dir, {agent["id"] for agent in agents}),
        "agents": agents,
    }
