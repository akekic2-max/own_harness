"""Who is asking, and may they do this? Checked on the server for every single request."""

import re
from urllib.parse import parse_qs

from fastapi import HTTPException, Request
from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from harness_api.i18n import tr
from harness_api.people import People, Person
from harness_api.store import Store

_FILE_PATHS = re.compile(
    r"^/api/(agents/[^/]+/(avatar|library/file)|tools/[^/]+/icon|knowledge/documents/[^/]+/file"
    r"|goals/[^/]+/results/file)$"
)
_OPEN_PATHS = {"/api/health", "/api/pair", "/api/join"}


class PersonMiddleware:
    """Find out who sends a request; without a valid access code it ends here."""

    def __init__(self, app: ASGIApp, people: People) -> None:
        """Wrap the app."""
        self.app = app
        self.people = people

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Note the person for the request, or answer 401."""
        if scope["type"] != "http" or scope["path"] in _OPEN_PATHS:
            await self.app(scope, receive, send)
            return
        person = self._person(scope)
        if person is None:
            language = Headers(scope=scope).get("x-ui-language")
            detail = tr("Der Zugangscode stimmt nicht.", language)
            await JSONResponse({"detail": detail}, status_code=401)(scope, receive, send)
            return
        scope["person"] = person
        await self.app(scope, receive, send)

    # Findet heraus, wer anfragt: über den Zugangscode oder, bei Bildern und Dateien, über einen
    # Schlüssel in der Adresse, weil der Browser dort keinen Code mitschicken kann.
    def _person(self, scope: Scope) -> Person | None:
        headers = Headers(scope=scope)
        # Auf dem eigenen Gerät braucht es keinen Code, dort ist jede Anfrage die des Besitzers.
        # Kommt sie vom Handy, schickt Tailscale immer diese Angabe mit. Dann gilt das nicht.
        if self.people.admin_hash is None and "x-forwarded-for" not in headers:
            return self.people.admin
        header = headers.get("authorization", "")
        if header.startswith("Bearer "):
            return self.people.by_code(header.removeprefix("Bearer "))
        if scope["method"] in ("GET", "HEAD") and _FILE_PATHS.match(scope["path"]):
            query = parse_qs(scope["query_string"].decode("latin-1"))
            return self.people.by_file_token(query.get("file_token", [""])[0])
        return None


def person_of(request: Request) -> Person:
    """Return who sends this request."""
    return request.scope["person"]


# Was der Admin für alle regelt. Lesen dürfen es alle, außer den Listen unter _ADMIN_READS: Dort
# stehen Hinweise aus fremden Chats, wer welchen Bot nutzen darf und die Geräte im Tailscale-Netz.
_ADMIN_WRITES = ("/api/knowledge/", "/api/providers/", "/api/setup/", "/api/tools/", "/api/update")
_ADMIN_READS = (
    "/api/people",
    "/api/pcs/nearby",
    "/api/knowledge/flags",
    "/api/knowledge/changes",
    "/api/knowledge/curator",
)
# Ausnahmen davon: Dokumente beitragen und die eigene Einrichtung abschließen.
_MEMBER_WRITES = {("POST", "/api/knowledge/documents"), ("PUT", "/api/setup/finished")}
# Was jemand an einem freigeschalteten Bot darf: chatten, Ziele vorschlagen und die eigenen
# Mitteilungen einstellen. Rolle, Gedächtnis, Apps, Modell, Löschen und die Arbeit an Zielen bleiben
# beim Besitzer.
_SHARED_WRITES = re.compile(r"^/api/(agents/[^/]+/(chats|goals(/assist)?)|push/agents/[^/]+)$")


class Permissions:
    """Runs before every route and looks at the bot, chat or group named in its address."""

    def __init__(self, people: People, store: Store) -> None:
        """Use these people and chats."""
        self.people = people
        self.store = store

    def __call__(self, request: Request) -> None:
        """Let the request pass, or raise 403 or 404.

        A foreign bot, chat or group answers 404, so nobody learns that it exists.
        """
        path = request.url.path
        if path in _OPEN_PATHS:
            return
        person = person_of(request)
        reads = request.method in ("GET", "HEAD")
        if not person.is_admin and self._admin_only(request.method, path, reads):
            raise HTTPException(403, "Das darf nur der Admin.")
        ids = request.path_params
        if "chat_id" in ids and not self.sees_chat(person, ids["chat_id"]):
            raise HTTPException(404, "Chat nicht gefunden")
        if "group_id" in ids and self.people.group_owner(ids["group_id"]) != person:
            raise HTTPException(404, "Gruppenchat nicht gefunden")
        if "agent_id" in ids:
            self._check_bot(person, ids["agent_id"], path, reads)

    def sees_chat(self, person: Person, chat_id: str) -> bool:
        """Whether this is the person's own chat with a bot they may still use."""
        chat = self.store.get_chat(chat_id)
        return (
            chat is not None
            and self.people.chat_person(chat.id, chat.agent_id) == person
            and self.people.may_use(person, chat.agent_id)
        )

    # Was nur der Admin darf: bestimmte Bereiche ganz, beim gemeinsamen Wissen nur das Ändern.
    @staticmethod
    def _admin_only(method: str, path: str, reads: bool) -> bool:
        if path.startswith(_ADMIN_READS):
            return True
        return not reads and path.startswith(_ADMIN_WRITES) and (method, path) not in _MEMBER_WRITES

    # Ein fremder Bot wirkt wie nicht vorhanden. Ein freigeschalteter lässt sich nutzen, aber nicht
    # ändern.
    def _check_bot(self, person: Person, agent_id: str, path: str, reads: bool) -> None:
        # Das Bild gehört zur Karte eines Bots, die alle im Team sehen (`AgentView.card`).
        if reads and path.endswith("/avatar"):
            return
        if not self.people.may_use(person, agent_id):
            raise HTTPException(404, "Agent nicht gefunden")
        owns = self.people.bot_owner(agent_id) == person
        if not (owns or reads or _SHARED_WRITES.match(path)):
            raise HTTPException(403, "Das darf nur, wem der Bot gehört.")
