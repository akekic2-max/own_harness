"""Extract media references from tool results and save them into an agent's library."""

import base64
import binascii
import hashlib
import ipaddress
import json
import logging
import mimetypes
import re
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal
from urllib.parse import urljoin, urlsplit
from uuid import uuid4

import httpx

logger = logging.getLogger(__name__)

Kind = Literal["image", "video"]

MAX_MEDIA_BYTES = 200 * 1024 * 1024
DOWNLOAD_TIMEOUT = 60.0
MAX_REDIRECTS = 5
USER_AGENT = "marketing-harness/0.1"

IMAGE_EXTENSIONS: dict[str, str] = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/avif": "avif",
    "image/bmp": "bmp",
    "image/x-ms-bmp": "bmp",
    "image/x-icon": "ico",
    "image/vnd.microsoft.icon": "ico",
    "image/tiff": "tiff",
    "image/heic": "heic",
    "image/heif": "heif",
    "image/apng": "apng",
}
VIDEO_EXTENSIONS: dict[str, str] = {
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
    "video/x-m4v": "m4v",
    "video/ogg": "ogv",
    "video/x-matroska": "mkv",
    "video/x-msvideo": "avi",
}
# Inline base64 image blocks are limited to the common web formats.
INLINE_IMAGE_EXTENSIONS: dict[str, str] = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
}
IMAGE_SUFFIXES = {f".{ext}" for ext in IMAGE_EXTENSIONS.values()}
VIDEO_SUFFIXES = {f".{ext}" for ext in VIDEO_EXTENSIONS.values()}
IMAGE_SUFFIXES.update({".jpg", ".jpeg", ".tif"})
VIDEO_SUFFIXES.update({".m4v"})

MIME_KEYS = (
    "mime_type",
    "mimeType",
    "media_type",
    "mediaType",
    "mime",
    "content_type",
    "contentType",
)
URL_KEYS = {
    "url",
    "imageurl",
    "videourl",
    "downloadurl",
    "src",
    "thumbnail",
    "thumbnails",
    "thumbnailurl",
    "thumburl",
    "output",
    "outputs",
    "result",
    "results",
    "uri",
    "href",
    "fileurl",
    "asseturl",
    "previewurl",
    "mediaurl",
    "link",
    "image",
    "video",
    "file",
}
THUMB_KEYS = {"thumbnail", "thumbnails", "thumbnailurl", "thumburl"}
# „input“ und „recipe“ wiederholen nur den Auftrag, samt Vorlagen, die schon da waren.
SKIP_KEYS = {
    "type",
    "id",
    "base64",
    "blob",
    "mimetype",
    "mediatype",
    "contenttype",
    "input",
    "recipe",
}

HTTPS_URL_RE = re.compile(r"https://[^\s\"'<>\\]+")
MARKDOWN_IMAGE_RE = re.compile(
    r"!\[[^\]]*\]\(\s*<?(https://[^\s)>]+)>?(?:\s+[\"'][^)]*[\"'])?\s*\)"
)
OFFLOAD_RE = re.compile(r"/large_tool_results/([A-Za-z0-9_.\-]+)")

# Diese Tools zeigen nur, was schon da ist. Ihre Bilder hat der Bot also nicht erstellt.
FILE_TOOLS = {"ls", "glob", "grep", "read_file"}
SEARCH_TOOL_RE = re.compile(r"(?:^|[_.\-])(?:search|find|list|browse)", re.IGNORECASE)


@dataclass(frozen=True)
class MediaRef:
    """One media item found in a tool result: inline bytes or a remote URL."""

    url: str | None = None
    data: bytes | None = None
    mime: str | None = None
    kind: Kind | None = None
    name: str | None = None
    thumbnail: bool = False


@dataclass(frozen=True)
class SavedMedia:
    """A media file stored below `<workspace>/generated`."""

    path: str
    kind: Kind
    name: str
    mime: str

    def public(self) -> dict[str, str]:
        """Return the fields announced in the chat stream."""
        return {"path": self.path, "kind": self.kind, "name": self.name}


def media_key(ref: MediaRef) -> str:
    """Return a stable deduplication key for a media reference."""
    if ref.url:
        return f"url:{ref.url}"
    if ref.data is not None:
        return f"data:{hashlib.sha256(ref.data).hexdigest()}"
    return ""


def is_public_https_url(url: str) -> bool:
    """Return whether `url` is https and does not point at a local or private host."""
    try:
        parts = urlsplit(url.strip())
    except ValueError:
        return False
    if parts.scheme.lower() != "https" or not parts.hostname:
        return False
    host = parts.hostname.lower().rstrip(".")
    if not host or host == "localhost" or host.endswith(".localhost"):
        return False
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        address = None
    if address is not None and (
        address.is_private
        or address.is_loopback
        or address.is_link_local
        or address.is_reserved
        or address.is_unspecified
        or address.is_multicast
    ):
        return False
    return "." in host or ":" in host


# Der Dateityp ohne Zusätze, z. B. „image/png; charset=…“ als „image/png“.
def _normalize_mime(mime: str) -> str:
    normalized = mime.split(";", 1)[0].strip().lower()
    return "image/jpeg" if normalized == "image/jpg" else normalized


# Bild, Video oder nichts von beidem, nach dem Dateityp.
def _kind_from_mime(mime: str | None) -> Kind | None:
    if not mime:
        return None
    if mime.startswith("image/"):
        return "image"
    if mime.startswith("video/"):
        return "video"
    return None


# Nennt die App keinen Typ, hilft die Endung in der Adresse.
def _kind_from_url(url: str) -> Kind | None:
    try:
        path = urlsplit(url).path.lower()
    except ValueError:
        return None
    if path.endswith(tuple(IMAGE_SUFFIXES)):
        return "image"
    if path.endswith(tuple(VIDEO_SUFFIXES)):
        return "video"
    return None


# Jede App schreibt ihre Felder anders. So gelten „image_url“ und „imageUrl“ als dasselbe.
def _norm_key(key: str) -> str:
    return re.sub(r"[^a-z0-9]", "", key.lower())


# Der erste gefüllte Text unter mehreren möglichen Feldnamen.
def _first_str(mapping: dict[object, object], keys: tuple[str, ...]) -> str | None:
    lowered = {key.lower().replace("_", ""): key for key in mapping if isinstance(key, str)}
    for candidate in keys:
        key = lowered.get(candidate.lower().replace("_", ""))
        if key is not None:
            value = mapping[key]
            if isinstance(value, str) and value.strip():
                return value
    return None


# Entfernt Satzzeichen, die beim Herauslösen aus einem Text an der Adresse hängen bleiben.
def _clean_url(raw: str) -> str:
    url = raw.strip().strip("<>").strip()
    url = url.rstrip(".,;:!?*'\"`")
    return url.rstrip(")")


class _Collector:
    """Collect unique media references, preferring full-size items over thumbnails."""

    # Gesammelt wird nach Inhalt oder Adresse, damit jedes Bild nur einmal vorkommt.
    def __init__(self) -> None:
        self._items: dict[str, MediaRef] = {}

    def add(self, ref: MediaRef | None) -> None:
        """Add one reference when it is complete, public and new."""
        if ref is None:
            return
        if ref.url is not None and not is_public_https_url(ref.url):
            return
        if ref.data is None and ref.url is None:
            return
        key = media_key(ref)
        existing = self._items.get(key)
        if existing is None or (existing.thumbnail and not ref.thumbnail):
            self._items[key] = ref

    def result(self) -> list[MediaRef]:
        """Return every collected reference, thumbnails included."""
        return list(self._items.values())


# Ohne die kleinen Vorschaubilder. Sie zählen nur, wenn es das große Bild nicht gibt.
def _full_size(refs: list[MediaRef]) -> list[MediaRef]:
    return [ref for ref in refs if not ref.thumbnail]


# Welche mitgeschickten Daten gespeichert werden dürfen, und mit welcher Endung.
def _inline_media_type(mime: str) -> tuple[Kind, str] | None:
    if mime in INLINE_IMAGE_EXTENSIONS:
        return "image", INLINE_IMAGE_EXTENSIONS[mime]
    if mime.startswith("video/"):
        return "video", _extension_for(mime, "video")
    return None


def _inline_ref(raw: str, mime: str | None, *, name: str | None = None) -> MediaRef | None:
    """Decode a base64 string or data URL into an inline media reference."""
    text = raw.strip()
    effective = mime
    if text.startswith("data:"):
        header, _, payload = text.partition(",")
        if not payload:
            return None
        data_mime = header[5:].split(";", 1)[0].strip()
        effective = effective or data_mime
        text = payload
    if not effective:
        return None
    normalized = _normalize_mime(effective)
    media = _inline_media_type(normalized)
    if media is None:
        return None
    compact = "".join(text.split())
    if not compact or len(compact) > MAX_MEDIA_BYTES * 4 // 3 + 16:
        return None
    padded = compact + "=" * (-len(compact) % 4)
    try:
        data = base64.b64decode(padded, validate=True)
    except (binascii.Error, ValueError):
        try:
            data = base64.urlsafe_b64decode(padded)
        except (binascii.Error, ValueError):
            return None
    if not data or len(data) > MAX_MEDIA_BYTES:
        return None
    kind, _ = media
    return MediaRef(data=data, mime=normalized, kind=kind, name=name)


# Nimmt eine Adresse auf, wenn sie öffentlich ist und nach Bild oder Video aussieht. „allow_any“
# gilt für Felder wie „url“, deren Inhalt auch ohne Endung ein Bild sein kann. Den Typ zeigt dann
# das Herunterladen.
def _add_url(
    raw: str,
    collector: _Collector,
    *,
    thumbnail: bool = False,
    mime: str | None = None,
    expected_kind: Kind | None = None,
    allow_any: bool = False,
) -> None:
    url = _clean_url(raw)
    if not url.startswith("https://") or not is_public_https_url(url):
        return
    normalized_mime = _normalize_mime(mime) if mime else None
    kind = expected_kind or _kind_from_mime(normalized_mime) or _kind_from_url(url)
    if kind is None and not allow_any:
        return
    collector.add(MediaRef(url=url, mime=normalized_mime, kind=kind, thumbnail=thumbnail))


# Der Inhalt eines Adress-Felds: eingebettete Daten, eine einzelne Adresse oder ein Text mit
# Adressen.
def _handle_url_value(
    value: str,
    collector: _Collector,
    *,
    thumbnail: bool,
    mime: str | None,
    expected_kind: Kind | None,
) -> None:
    text = value.strip()
    if not text:
        return
    if text.startswith("data:"):
        collector.add(_inline_ref(text, None))
        return
    if text.startswith("https://") and not any(ch.isspace() or ch in "\"'<>" for ch in text):
        _add_url(
            text,
            collector,
            thumbnail=thumbnail,
            mime=mime,
            expected_kind=expected_kind,
            allow_any=True,
        )
        return
    _walk_string(text, collector, thumbnail=thumbnail, allow_any=True)


# Ein Adress-Feld enthält je nach App einen Text, eine Liste oder ein weiteres Objekt.
def _walk_url_field(
    value: object,
    collector: _Collector,
    *,
    thumbnail: bool,
    mime: str | None,
    expected_kind: Kind | None,
) -> None:
    if isinstance(value, str):
        _handle_url_value(
            value,
            collector,
            thumbnail=thumbnail,
            mime=mime,
            expected_kind=expected_kind,
        )
    elif isinstance(value, (list, tuple)):
        for item in value:
            if isinstance(item, str):
                _handle_url_value(
                    item,
                    collector,
                    thumbnail=thumbnail,
                    mime=mime,
                    expected_kind=expected_kind,
                )
            else:
                _walk_content(item, collector, thumbnail=thumbnail)
    elif isinstance(value, dict):
        _walk_dict(value, collector, thumbnail=thumbnail)


def _walk_string(
    text: str, collector: _Collector, *, thumbnail: bool = False, allow_any: bool = False
) -> None:
    """Extract media links from free text, JSON text and data URLs."""
    stripped = text.strip()
    if not stripped:
        return
    if stripped.startswith("data:") and "," in stripped:
        collector.add(_inline_ref(stripped, None))
        return
    if stripped[0] in "[{":
        try:
            parsed = json.loads(stripped)
        except (ValueError, RecursionError):
            parsed = None
        if isinstance(parsed, (dict, list)):
            _walk_content(parsed, collector, thumbnail=thumbnail)
            return
    normalized = text.replace("\\/", "/").replace("\\u0026", "&")
    for match in MARKDOWN_IMAGE_RE.finditer(normalized):
        _add_url(match.group(1), collector, thumbnail=thumbnail, allow_any=True)
    for match in HTTPS_URL_RE.finditer(normalized):
        _add_url(match.group(0), collector, thumbnail=thumbnail, allow_any=allow_any)


# Apps haben kein gemeinsames Format für Ergebnisse. Deshalb wird die Antwort ganz durchsucht,
# statt je App einen eigenen Leser zu bauen. Das hält diese Datei unabhängig von einzelnen Apps.
def _walk_dict(
    mapping: dict[object, object], collector: _Collector, *, thumbnail: bool = False
) -> None:
    block_type = mapping.get("type")
    block_name = block_type.lower() if isinstance(block_type, str) else ""
    expected_kind: Kind | None = None
    if block_name in ("image", "image_url"):
        expected_kind = "image"
    elif block_name in ("video", "video_url"):
        expected_kind = "video"
    mime = _first_str(mapping, MIME_KEYS)
    name = mapping.get("name")
    raw = _first_str(mapping, ("base64", "data", "blob"))
    if raw is not None and mime is not None and block_name != "text":
        collector.add(_inline_ref(raw, mime, name=name if isinstance(name, str) else None))
    for key, value in mapping.items():
        if not isinstance(key, str):
            continue
        norm = _norm_key(key)
        if norm in SKIP_KEYS:
            continue
        if norm == "data" and isinstance(value, str):
            continue
        child_thumb = thumbnail or norm in THUMB_KEYS
        if norm in URL_KEYS:
            _walk_url_field(
                value,
                collector,
                thumbnail=child_thumb,
                mime=mime,
                expected_kind=expected_kind,
            )
        elif isinstance(value, str):
            _walk_string(value, collector, thumbnail=child_thumb)
        elif isinstance(value, (dict, list, tuple)):
            _walk_content(value, collector, thumbnail=child_thumb)


# Geht Text, Listen und Objekte durch, so tief sie auch verschachtelt sind.
def _walk_content(value: object, collector: _Collector, *, thumbnail: bool = False) -> None:
    if isinstance(value, str):
        _walk_string(value, collector, thumbnail=thumbnail)
    elif isinstance(value, bytes):
        _walk_string(value.decode("utf-8", errors="ignore"), collector, thumbnail=thumbnail)
    elif isinstance(value, (list, tuple)):
        for item in value:
            _walk_content(item, collector, thumbnail=thumbnail)
    elif isinstance(value, dict):
        _walk_dict(value, collector, thumbnail=thumbnail)


def extract_media(content: object) -> list[MediaRef]:
    """Extract inline and linked image/video references from a tool result's content.

    Accepts a plain string, a list of content blocks or a parsed JSON value. Inline
    base64 blocks are decoded directly; https URLs are taken from media paths and from
    common JSON fields, skipping thumbnails when a full-size item exists.
    """
    if not isinstance(content, (str, bytes, list, tuple, dict)) and hasattr(content, "content"):
        content = content.content
    collector = _Collector()
    _walk_content(content, collector)
    refs = collector.result()
    return _full_size(refs) or refs


# Alle Texte einer Antwort, aber ohne eingebettete Bilddaten, denn die sind riesig.
def _iter_text(value: object) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, (list, tuple)):
        for item in value:
            yield from _iter_text(item)
    elif isinstance(value, dict):
        for key, item in value.items():
            if isinstance(key, str) and _norm_key(key) in {"base64", "data", "blob"}:
                continue
            yield from _iter_text(item)


def _offloaded_texts(content: object, workspace: Path) -> list[str]:
    """Return the full tool results that Deep Agents offloaded to disk."""
    names = dict.fromkeys(
        match.group(1) for text in _iter_text(content) for match in OFFLOAD_RE.finditer(text)
    )
    texts: list[str] = []
    for name in names:
        path = workspace / "large_tool_results" / name
        try:
            if path.is_file():
                texts.append(path.read_text(encoding="utf-8", errors="replace"))
        except OSError:
            continue
    return texts


def extract_tool_media(content: object, workspace: Path) -> list[MediaRef]:
    """Extract all media from a tool result, thumbnails and offloaded files included."""
    collector = _Collector()
    # Ausgelagertes nur aus der ganzen Datei lesen: Der gekürzte Auszug in der Nachricht ist kein
    # gültiges JSON mehr, dort sind Vorschaubilder nicht als solche erkennbar.
    offloaded = _offloaded_texts(content, workspace)
    for source in offloaded or [content]:
        _walk_content(source, collector)
    return collector.result()


def created_media(refs: list[MediaRef], tool: str, *, read_only: bool) -> list[MediaRef]:
    """Return the media a tool result delivers as a work result, not merely as a search hit.

    Read-only tools still count in general, because exports and finished generations are often
    fetched with them. Their thumbnails only show something that already exists.
    """
    if tool in FILE_TOOLS or (read_only and SEARCH_TOOL_RE.search(tool)):
        return []
    full_size = _full_size(refs)
    return full_size if full_size or read_only else refs


# Die passende Dateiendung. Ist der Typ unbekannt, wird ein üblicher angenommen.
def _extension_for(mime: str, kind: Kind) -> str:
    table = IMAGE_EXTENSIONS if kind == "image" else VIDEO_EXTENSIONS
    if mime in table:
        return table[mime]
    guessed = mimetypes.guess_extension(mime) or ""
    if guessed:
        extension = guessed.lstrip(".")
        return {"jpe": "jpg", "jfif": "jpg"}.get(extension, extension)
    return "png" if kind == "image" else "mp4"


# Prüft den Typ, den der Server beim Herunterladen meldet. SVG bleibt draußen, weil es Skripte
# enthalten kann.
def _download_media_type(content_type: str) -> tuple[Kind, str, str] | None:
    mime = _normalize_mime(content_type)
    if not mime:
        return None
    if mime.startswith("image/"):
        if "svg" in mime:
            return None
        kind: Kind = "image"
    elif mime.startswith("video/"):
        kind = "video"
    else:
        return None
    return kind, mime, _extension_for(mime, kind)


# Dasselbe Ergebnis kann mehrmals ankommen, etwa aus dem Chat und von der Nachfrage im Hintergrund.
def _already_saved(workspace: Path, digest: str, extension: str) -> Path | None:
    """Return the library file with exactly this content, if there is one."""
    for path in (workspace / "generated").glob(f"*-{digest[:8]}*.{extension}"):
        with path.open("rb") as file:
            if hashlib.file_digest(file, "sha256").hexdigest() == digest:
                return path
    return None


def _generated_target(workspace: Path, digest: str, extension: str) -> Path:
    folder = workspace / "generated"
    folder.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
    base = f"{stamp}-{digest[:8]}"
    target = folder / f"{base}.{extension}"
    counter = 2
    while target.exists():
        target = folder / f"{base}-{counter}.{extension}"
        counter += 1
    return target


# Speichert Bilder, die die App direkt mitschickt statt als Adresse.
def _save_inline(ref: MediaRef, workspace: Path) -> SavedMedia | None:
    if ref.data is None or not ref.mime:
        return None
    normalized = _normalize_mime(ref.mime)
    media = _inline_media_type(normalized)
    if media is None:
        logger.warning("Skipping inline media with unsupported mime type %s", ref.mime)
        return None
    if not ref.data or len(ref.data) > MAX_MEDIA_BYTES:
        logger.warning("Skipping inline media with unsupported size %d", len(ref.data))
        return None
    kind, extension = media
    digest = hashlib.sha256(ref.data).hexdigest()
    target = _already_saved(workspace, digest, extension)
    if target is None:
        target = _generated_target(workspace, digest, extension)
        target.write_bytes(ref.data)
    return SavedMedia(path=f"generated/{target.name}", kind=kind, name=target.name, mime=normalized)


def _make_client(transport: httpx.AsyncBaseTransport | None = None) -> httpx.AsyncClient:
    """Create the HTTP client used for media downloads."""
    return httpx.AsyncClient(
        timeout=httpx.Timeout(DOWNLOAD_TIMEOUT),
        follow_redirects=False,
        transport=transport,
    )


# Lädt eine Datei in die Bibliothek. Jede Weiterleitung wird neu geprüft, damit keine Adresse ins
# eigene Netz führt. Geschrieben wird zuerst in eine Zwischendatei, damit nie eine halbe Datei
# erscheint. Scheitert etwas, fehlt nur das Bild und der Chat läuft weiter.
async def _download_media(
    url: str,
    workspace: Path,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
) -> SavedMedia | None:
    folder = workspace / "generated"
    folder.mkdir(parents=True, exist_ok=True)
    temp = folder / f".{uuid4().hex}.part"
    headers = {"User-Agent": USER_AGENT}
    current = url
    try:
        async with _make_client(transport) as client:
            for _ in range(MAX_REDIRECTS + 1):
                if not is_public_https_url(current):
                    logger.warning("Skipping media URL outside the public web: %s", current)
                    return None
                async with client.stream("GET", current, headers=headers) as response:
                    if response.status_code in {301, 302, 303, 307, 308}:
                        location = response.headers.get("location")
                        if not location:
                            logger.warning("Skipping redirect without location: %s", current)
                            return None
                        current = urljoin(current, location)
                        continue
                    if response.status_code != 200:
                        logger.warning(
                            "Skipping media download (HTTP %s): %s",
                            response.status_code,
                            current,
                        )
                        return None
                    content_type = response.headers.get("content-type", "")
                    media = _download_media_type(content_type)
                    if media is None:
                        logger.warning(
                            "Skipping media download with content type %r: %s",
                            content_type,
                            current,
                        )
                        return None
                    kind, mime, extension = media
                    length = response.headers.get("content-length", "")
                    if length.isdigit() and int(length) > MAX_MEDIA_BYTES:
                        logger.warning("Skipping media download larger than limit: %s", current)
                        return None
                    digest = hashlib.sha256()
                    size = 0
                    with temp.open("wb") as handle:
                        async for chunk in response.aiter_bytes():
                            size += len(chunk)
                            if size > MAX_MEDIA_BYTES:
                                logger.warning(
                                    "Skipping media download larger than limit: %s", current
                                )
                                return None
                            digest.update(chunk)
                            handle.write(chunk)
                    if size == 0:
                        logger.warning("Skipping empty media download: %s", current)
                        return None
                    target = _already_saved(workspace, digest.hexdigest(), extension)
                    if target is None:
                        target = _generated_target(workspace, digest.hexdigest(), extension)
                        temp.replace(target)
                    return SavedMedia(
                        path=f"generated/{target.name}",
                        kind=kind,
                        name=target.name,
                        mime=mime,
                    )
        logger.warning("Skipping media URL with too many redirects: %s", url)
        return None
    finally:
        temp.unlink(missing_ok=True)


async def save_media(
    ref: MediaRef,
    workspace: Path,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
) -> SavedMedia | None:
    """Save one media reference below `<workspace>/generated`, or None on failure.

    Inline base64 data is written directly; remote URLs are downloaded with httpx,
    checking redirects, content type and the 200 MB size limit. Failures are logged
    and skipped so a tool result can never break the chat stream.
    """
    try:
        if ref.data is not None:
            return _save_inline(ref, workspace)
        if ref.url and is_public_https_url(ref.url):
            return await _download_media(ref.url, workspace, transport=transport)
        if ref.url:
            logger.warning("Skipping media URL outside the public web: %s", ref.url)
        return None
    except Exception:  # noqa: BLE001 - media failures must never break a chat turn
        logger.warning("Could not save media %s", ref.url or "inline", exc_info=True)
        return None
