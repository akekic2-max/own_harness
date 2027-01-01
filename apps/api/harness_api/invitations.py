"""Invitation links: one link brings a new person from Tailscale to their own workspace."""

import re
import secrets
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import urlencode

from harness_api.database import open_database
from harness_api.people import hash_code, new_access_code

VALID_DAYS = 7
# Auch jemand ohne Tailscale muss die Seite öffnen können. Darum liegt sie im offenen Internet und
# nicht auf dem Server der Firma. Ihr Inhalt steht in apps/invite.
PAGE = "https://akekic2-max.github.io/own_harness/einladung/"
# So erkennt die Oberfläche einen Einladungscode, wenn ihn jemand von Hand einträgt.
PREFIX = "inv_"

_SHARE_LINK = re.compile(r"https://login\.tailscale\.com/[\w/-]+", re.ASCII)
_SCHEMA = """
CREATE TABLE IF NOT EXISTS invitations (
    person_id TEXT PRIMARY KEY,
    code_hash TEXT UNIQUE NOT NULL,
    expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tailscale_share (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    link TEXT NOT NULL
);
"""


def is_share_link(link: str) -> bool:
    """Whether this is a link with which Tailscale lets someone in."""
    return _SHARE_LINK.fullmatch(link) is not None


# Der Link gilt nur einmal und nur ein paar Tage. Erst wer ihn einlöst, bekommt einen eigenen
# Zugangscode. So nützt ein alter Link in einem Postfach niemandem mehr etwas.
class Invitations:
    """Remember who was invited, and the Tailscale link that lets them reach this server."""

    def __init__(self, path: Path) -> None:
        """Open the tables in the database of the people."""
        self.path = path
        with open_database(path) as db:
            db.executescript(_SCHEMA)

    @property
    def share_link(self) -> str | None:
        """The Tailscale link every invitation carries."""
        with open_database(self.path) as db:
            row = db.execute("SELECT link FROM tailscale_share").fetchone()
        return row[0] if row else None

    def save_share_link(self, link: str) -> None:
        """Replace the Tailscale link; an empty one removes it."""
        with open_database(self.path) as db:
            db.execute("DELETE FROM tailscale_share")
            if link:
                db.execute("INSERT INTO tailscale_share (id, link) VALUES (1, ?)", (link,))

    # Was hinter „#“ steht, schickt der Browser nie mit. So erfährt auch der Anbieter der Seite
    # weder die Adresse des Servers noch den Code.
    def link_for(self, person_id: str, server: str) -> str:
        """Return a new link for this person; an earlier one stops working."""
        code = PREFIX + secrets.token_urlsafe(24)
        until = datetime.now(UTC) + timedelta(days=VALID_DAYS)
        with open_database(self.path) as db:
            db.execute(
                "INSERT OR REPLACE INTO invitations VALUES (?, ?, ?)",
                (person_id, hash_code(code), until.isoformat()),
            )
        parts = {"server": server, "code": code}
        if share_link := self.share_link:
            parts["tailscale"] = share_link
        return f"{PAGE}#{urlencode(parts)}"

    # Einlösen und Freischalten passieren in einem Schritt. So kommen zwei gleichzeitige Anfragen
    # nicht beide hinein, und wer gerade gesperrt wird, ist danach auch wirklich gesperrt.
    def redeem(self, code: str) -> str | None:
        """Give the invited person an access code and return it, once."""
        access_code = new_access_code()
        with open_database(self.path) as db:
            row = db.execute(
                "DELETE FROM invitations WHERE code_hash = ? AND expires_at > ?"
                " RETURNING person_id",
                (hash_code(code), datetime.now(UTC).isoformat()),
            ).fetchone()
            if row is None:
                return None
            db.execute(
                "UPDATE people SET code_hash = ? WHERE id = ?", (hash_code(access_code), row[0])
            )
        return access_code

    def withdraw(self, person_id: str) -> None:
        """Make this person's link useless."""
        with open_database(self.path) as db:
            db.execute("DELETE FROM invitations WHERE person_id = ?", (person_id,))

    def invited(self) -> set[str]:
        """Return everyone whose link still works."""
        with open_database(self.path) as db:
            now = datetime.now(UTC).isoformat()
            rows = db.execute("SELECT person_id FROM invitations WHERE expires_at > ?", (now,))
            return {row[0] for row in rows}
