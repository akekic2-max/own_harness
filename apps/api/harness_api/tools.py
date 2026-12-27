"""App catalog (remote MCP servers) and the per-agent connections built from it.

Every app is an official remote MCP server. Connecting means logging in via OAuth, or entering an
API key for apps with a `key_page`; the token or key is then sent as a bearer header.
Custom apps are added by URL: with OAuth if the server asks for it, otherwise with an optional
token.
"""

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import quote, urljoin, urlsplit

import httpx

from harness_api.i18n import Language

CUSTOM_PREFIX = "custom_"
ICON_PATHS = ("/apple-touch-icon.png", "/favicon.ico")
# Some sites (e.g. behind bot protection) refuse requests without a browser user agent.
ICON_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/140.0 Safari/537.36"
    ),
}


@dataclass(frozen=True)
class CatalogApp:
    """One entry of the app catalog."""

    key: str
    name: str
    description: str
    url: str
    domain: str
    icon: str | None = None
    """Official icon URL, for sites whose homepage blocks automated requests."""
    description_en: str = ""
    """English catalog description; empty falls back to the German one."""
    no_approval: tuple[str, ...] = ()
    """Tools that run without an approval card although the server does not mark them read-only."""
    key_page: str = ""
    """Where to create an API key; set for apps that are connected by key instead of a login."""
    key_check: str = ""
    """The app's own tool that reports whether the key is valid."""
    tools: tuple[str, ...] = ()
    """The only tools the agent gets; empty means all. Every tool costs tokens in each request."""
    library_tools: tuple[str, ...] = ()
    """The only tools whose media goes into the library; empty means every tool that creates."""
    hint: str = ""
    """What an agent needs to know before it uses the app, e.g. what costs money."""
    create_app: str = ""
    """Page that creates the team's own app; the manifest is appended. Set for apps that do not let
    programs register themselves."""
    manifest: dict[str, Any] = field(default_factory=dict)
    """Name, return addresses and permissions of the team's own app."""
    member_scopes: tuple[str, ...] = ()
    """What the team's own app also needs to add bots to the service as members. The login for an
    app connection does not ask for it."""

    # Die Rechte stehen nur im Manifest. So verlangt die Anmeldung genau das, was die App darf.
    @property
    def scopes(self) -> list[str]:
        """Return the permissions the login asks for."""
        return self.manifest["oauth_config"]["scopes"]["user"] if self.manifest else []

    @property
    def app_page(self) -> str:
        """Return the link that creates the team's own app, already filled in."""
        if not self.create_app:
            return ""
        config = self.manifest["oauth_config"]
        scopes = {"user": [*self.scopes, *self.member_scopes]}
        manifest = {**self.manifest, "oauth_config": {**config, "scopes": scopes}}
        return self.create_app + quote(json.dumps(manifest))

    def public(self, language: Language | str = "de") -> dict[str, str]:
        """Return what the frontend shows in the requested UI language."""
        description = (
            self.description_en if language == "en" and self.description_en else self.description
        )
        return {
            "key": self.key,
            "name": self.name,
            "description": description,
            "domain": self.domain,
            "url": self.url,
            "key_page": self.key_page,
            "app_page": self.app_page,
        }


def load_catalog(path: Path) -> dict[str, CatalogApp]:
    """Read the catalog file, keyed by app key."""
    data = json.loads(path.read_text(encoding="utf-8"))
    return {entry["key"]: CatalogApp(**entry) for entry in data["apps"]}


def custom_key(name: str) -> str:
    """Build a stable key for a custom app from its display name."""
    slug = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")[:40]
    if not slug:
        msg = "Bitte einen Namen für die App angeben"
        raise ValueError(msg)
    return CUSTOM_PREFIX + slug


def find_by_url(catalog: dict[str, CatalogApp], url: str) -> CatalogApp | None:
    """Return the catalog app with this MCP URL, ignoring a trailing slash."""
    wanted = url.rstrip("/")
    return next((app for app in catalog.values() if app.url.rstrip("/") == wanted), None)


def app_name_from_url(url: str) -> str:
    """Guess a readable name from a server URL, e.g. mcp.example.com -> Example."""
    host = urlsplit(url).hostname or url
    parts = [p for p in host.split(".") if p not in {"mcp", "api", "www"}]
    return (parts[-2] if len(parts) >= 2 else parts[0]).capitalize()


def server_config(values: dict[str, Any]) -> dict[str, Any]:
    """Return the remote server config (`url` and `headers`) for a stored connection."""
    token = values.get("access_token") or values.get("token")
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return {"url": values["url"], "headers": headers}


async def fetch_icon(domain: str, target: Path, icon_url: str | None = None) -> Path | None:
    """Download the app's icon from its own website once and cache it.

    Prefers the icons declared in the homepage's ``<link rel="icon">`` tags
    (biggest first) and falls back to the usual icon paths. An explicit
    ``icon_url`` from the catalog is tried before anything else.
    """
    for cached in target.parent.glob(target.name + ".*"):
        return cached
    async with httpx.AsyncClient(
        timeout=10.0, follow_redirects=True, headers=ICON_HEADERS
    ) as client:
        if icon_url and (found := await _download(client, icon_url)):
            return _store_icon(target, *found)
        hosts = (domain, f"www.{domain}")
        declared: list[str] = []
        for host in hosts:
            declared.extend(await _declared_icons(client, f"https://{host}/"))
        fallbacks = [f"https://{host}{path}" for host in hosts for path in ICON_PATHS]
        for url in [*declared, *fallbacks]:
            found = await _download(client, url)
            if found:
                return _store_icon(target, *found)
    return None


# Ablegen, damit das Logo beim nächsten Mal nicht wieder aus dem Netz kommt.
def _store_icon(target: Path, data: bytes, content_type: str) -> Path:
    file = target.with_name(f"{target.name}.{_suffix(content_type)}")
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_bytes(data)
    return file


_LINK_TAG = re.compile(r"<link\b[^>]*>", re.IGNORECASE)
_ATTR = re.compile(r'([a-zA-Z-]+)\s*=\s*("([^"]*)"|\'([^\']*)\'|([^\s>]+))')
_SUFFIXES = {"image/png": "png", "image/svg+xml": "svg", "image/jpeg": "jpg", "image/webp": "webp"}


def declared_icons(html: str, base_url: str) -> list[str]:
    """Return absolute icon URLs from ``<link rel="...icon...">`` tags, biggest first."""
    icons: list[tuple[int, str]] = []
    for tag in _LINK_TAG.findall(html):
        attrs = {m[0].lower(): m[2] or m[3] or m[4] for m in _ATTR.findall(tag)}
        if "icon" not in attrs.get("rel", "").lower() or not attrs.get("href"):
            continue
        size = re.match(r"(\d+)", attrs.get("sizes", ""))
        icons.append((int(size.group(1)) if size else 0, urljoin(base_url, attrs["href"])))
    return [url for _, url in sorted(icons, key=lambda item: -item[0])]


# Ist die Seite nicht erreichbar, gibt es keine Treffer. Dann folgen die üblichen Pfade.
async def _declared_icons(client: httpx.AsyncClient, page_url: str) -> list[str]:
    try:
        response = await client.get(page_url, headers={"accept": "text/html"})
    except httpx.HTTPError:
        return []
    if response.status_code != 200:
        return []
    return declared_icons(response.text, str(response.url))


def _suffix(content_type: str) -> str:
    return _SUFFIXES.get(content_type.split(";")[0].strip(), "ico")


# Manche Seiten schicken statt des Logos eine Fehlerseite. Deshalb zählt nur, was wirklich ein Bild
# ist.
async def _download(client: httpx.AsyncClient, url: str) -> tuple[bytes, str] | None:
    try:
        response = await client.get(url)
    except httpx.HTTPError:
        return None
    content_type = response.headers.get("content-type", "")
    if response.status_code == 200 and content_type.startswith("image/"):
        return response.content, content_type
    return None
