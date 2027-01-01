"""A bot's library: which files of its folder a person gets to see."""

import re
from datetime import UTC, datetime
from pathlib import Path

# Deep Agents keeps offloaded tool output and summarised history in these folders.
LIBRARY_EXCLUDED_TOP = {
    "skills",
    "subagents",
    "memories",
    "ziele",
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


def library_files(workspace: Path) -> list[dict[str, object]]:
    """Return the images, videos and documents of a bot's folder, newest first."""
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


# Der Pfad kommt aus dem Browser, deshalb wird streng geprüft, dass er im Ordner des Bots bleibt und
# nichts Verborgenes trifft.
def find_library_file(workspace: Path, path: str) -> Path | None:
    """Return the file a person asked for, or None if there is none they may open."""
    if "\x00" in path or "\\" in path or path.startswith("/") or Path(path).is_absolute():
        return None
    root = workspace.resolve()
    file = (root / path).resolve()
    if file == root or not file.is_relative_to(root) or not file.is_file():
        return None
    return None if library_excluded(file.relative_to(root)) else file
