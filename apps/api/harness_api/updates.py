"""Is there a newer version, and how far is an update? The update itself runs outside the agent."""

import json
import os
import re
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from time import monotonic, time
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException, Request

from harness_api.i18n import language_from, localize_message

REPO = "akekic2-max/own_harness"
# So viele Sekunden gilt eine Antwort von GitHub. Kurz, damit „Nach Updates suchen“ wirklich sucht.
_ASK_AGAIN_AFTER = 5
# Ein Update, das so lange nichts mehr meldet, wurde unterbrochen, etwa durch einen Neustart.
_STALE_AFTER = 45 * 60
# Der Wächter nimmt einen Wunsch nach wenigen Sekunden an. Bleibt er liegen, läuft kein Wächter.
_PICKED_UP_AFTER = 2 * 60
NOT_PICKED_UP = "Das Update beginnt nicht. Starte das Gerät neu, auf dem die Harness läuft."

Latest = Callable[[str], dict[str, str]]


@dataclass(frozen=True)
class UpdateFiles:
    """The two files through which the agent and the updater talk to each other."""

    request: Path
    status: Path
    ref: str = "main"


# Der Agent kann sich nicht selbst austauschen, während er läuft. Auf dem eigenen Gerät macht das
# der Wächter (apps/device), auf einem Server ein Dienst des Systems (apps/update.sh). Fehlen die
# Angaben, läuft die Harness aus dem Projektordner, und es gibt nichts zu aktualisieren.
def update_files() -> UpdateFiles | None:
    """Read from the environment where the updater listens."""
    env = os.environ.get
    request, status = env("HARNESS_UPDATE_REQUEST"), env("HARNESS_UPDATE_STATUS")
    if not request or not status:
        return None
    return UpdateFiles(Path(request), Path(status), env("HARNESS_REF") or "main")


# Der Feed statt der GitHub-API: Die erlaubt nur 60 Anfragen pro Stunde für alle Geräte hinter
# demselben Internetanschluss zusammen. Der Wächter liest denselben Feed in
# apps/device/harness_device/releases.py. Er ist ein eigenes Programm.
def latest_on_github(ref: str) -> dict[str, str]:
    """Return version and date of the newest state."""
    response = httpx.get(f"https://github.com/{REPO}/commits/{ref}.atom", timeout=10)
    response.raise_for_status()
    return newest_in(response.text)


def newest_in(feed: str) -> dict[str, str]:
    """Return version and date of the first commit in a GitHub feed."""
    commit = re.search(r"Grit::Commit/([0-9a-f]{40}).*?<updated>([^<]+)", feed, re.DOTALL)
    if commit is None:
        msg = "GitHub feed without a commit"
        raise ValueError(msg)
    return {"version": commit[1], "date": commit[2]}


def _age(file: Path) -> float:
    """Return how many seconds ago a file was written."""
    return time() - file.stat().st_mtime


class Updates:
    """Looks for new versions and passes the wish to update on."""

    def __init__(self, files: UpdateFiles | None, latest: Latest = latest_on_github) -> None:
        """Use these files; tests pass their own answer for GitHub."""
        self.files = files
        self._latest = latest
        self._answer: dict[str, str] | None = None
        self._asked_at = 0.0

    def status(self) -> dict[str, Any]:
        """Return everything the interface shows."""
        if self.files is None:
            return {"managed": False}
        current = self._current()
        newest = self._newest() if current["phase"] == "idle" else None
        return {
            "managed": True,
            **current,
            "latest_date": newest["date"] if newest else None,
            "available": newest["version"] != current["version"] if newest else None,
        }

    # Der Wächter löscht den Wunsch, sobald er anfängt. Bis dahin gilt das Update als begonnen.
    def _current(self) -> dict[str, Any]:
        status = json.loads(self.files.status.read_text(encoding="utf-8"))
        if self.files.request.exists():
            if _age(self.files.request) > _PICKED_UP_AFTER:
                return status | {"phase": "idle", "error": NOT_PICKED_UP}
            return status | {"phase": "preparing", "error": None}
        stale = _age(self.files.status) > _STALE_AFTER
        if status["phase"] != "idle" and stale:
            return status | {"phase": "idle", "error": "Das Update wurde unterbrochen."}
        return status

    def _newest(self) -> dict[str, str] | None:
        if self._answer is None or monotonic() - self._asked_at > _ASK_AGAIN_AFTER:
            try:
                self._answer = self._latest(self.files.ref)
                self._asked_at = monotonic()
            except (httpx.HTTPError, ValueError):
                return None
        return self._answer

    def request(self) -> None:
        """Ask the updater to begin."""
        if self.files is None:
            raise HTTPException(409, "Diese Harness lässt sich hier nicht aktualisieren.")
        if self._current()["phase"] != "idle":
            raise HTTPException(409, "Das Update läuft schon.")
        self.files.request.touch()


def update_router(updates: Updates) -> APIRouter:
    """Build the routes behind the update button."""
    router = APIRouter()

    @router.get("/api/update")
    def status(request: Request) -> dict[str, Any]:
        return localize_message(updates.status(), language_from(request))

    @router.put("/api/update", status_code=202)
    def start() -> dict[str, str]:
        updates.request()
        return {"status": "started"}

    return router
