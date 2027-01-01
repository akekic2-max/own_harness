"""The people who use this agent server, and which bots, chats and groups belong to whom."""

import hashlib
import hmac
import secrets
import sqlite3
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from harness_api.database import open_database

ADMIN_ID = "admin"
# So heißt der Admin für die Bots, bis er in der Einrichtung seinen Namen sagt.
UNNAMED = "die Person"

SCHEMA = """
CREATE TABLE IF NOT EXISTS people (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code_hash TEXT UNIQUE,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS owners (
    kind TEXT NOT NULL,
    item_id TEXT NOT NULL,
    person_id TEXT NOT NULL,
    PRIMARY KEY (kind, item_id)
);
CREATE TABLE IF NOT EXISTS finished_setups (
    person_id TEXT PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS admin_name (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS phone_code (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    code TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_code (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    replaced_hash TEXT NOT NULL,
    code_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shared_bots (
    agent_id TEXT NOT NULL,
    person_id TEXT NOT NULL,
    PRIMARY KEY (agent_id, person_id)
);
"""


@dataclass(frozen=True)
class Person:
    """Someone who uses the bots."""

    id: str
    # Wer jemand ist, entscheidet nur die id. Der Name kann sich während einer Antwort ändern, und
    # wer zum Admin ernannt wird, behält die eigenen Bots.
    name: str = field(compare=False)
    appointed: bool = field(default=False, compare=False)

    # Ernannte Admins haben dieselben Rechte. Einiges gehört aber nur der Person, die den Server
    # eingerichtet hat, etwa alles ohne eigenen Besitzer.
    @property
    def is_host(self) -> bool:
        """Whether this person set up the server."""
        return self.id == ADMIN_ID

    @property
    def is_admin(self) -> bool:
        """Whether this person set up the server or was made admin."""
        return self.is_host or self.appointed


def hash_code(code: str) -> str:
    """Return what is stored instead of an access code."""
    return hashlib.sha256(code.encode()).hexdigest()


def new_access_code() -> str:
    """Return a code nobody can guess."""
    return secrets.token_urlsafe(24)


# Das Einlösen einer Einladung (invitations.py) braucht das in derselben Transaktion, darum kommt
# die offene Datenbank von außen.
def set_code_hash(db: sqlite3.Connection, person_id: str, value: str | None) -> None:
    """Let a person in with a new code, or lock them out with None."""
    db.execute("UPDATE people SET code_hash = ? WHERE id = ?", (value, person_id))


# Der Admin steht nicht in der Tabelle der Personen: Sein Code kommt aus der Einrichtung des
# Servers, sein Name von dort oder aus der Oberfläche. Auf dem eigenen Gerät gibt es nur ihn und
# keinen Code.
#
# Was keinen Eintrag in „owners“ hat, gehört dem Admin (Bots, Gruppen) oder dem Besitzer des Bots
# (Chats). So gehören auch alle Daten aus der Zeit vor den Benutzern der richtigen Person.
class People:
    """Know the people, their codes, their bots and what the admin shared with them."""

    def __init__(self, path: Path, admin_name: str | None, admin_code: str | None) -> None:
        """Open the tables; `admin_name` counts until the admin enters a name themselves."""
        self.path = path
        self.admin_hash = hash_code(admin_code) if admin_code else None
        with open_database(self.path) as db:
            db.executescript(SCHEMA)
            if "admin" not in {row[1] for row in db.execute("PRAGMA table_info(people)")}:
                db.execute("ALTER TABLE people ADD COLUMN admin INTEGER NOT NULL DEFAULT 0")
            row = db.execute("SELECT name FROM admin_name").fetchone()
            phone = db.execute("SELECT code FROM phone_code").fetchone()
            # Ein in der App erneuerter Code gilt, solange in den Einstellungen des Servers noch der
            # alte steht. Wer sich aussperrt, trägt dort einen neuen ein.
            renewed = db.execute(
                "SELECT code_hash FROM admin_code WHERE replaced_hash = ?", (self.admin_hash,)
            ).fetchone()
        self._configured_hash = self.admin_hash
        if renewed:
            self.admin_hash = renewed[0]
        # Der Code, mit dem Handys auf den Agent am eigenen Gerät kommen. Er bleibt lesbar, damit
        # sich später noch ein Handy verbinden lässt.
        self.phone_code: str | None = phone[0] if phone and not admin_code else None
        name = row[0] if row else admin_name
        self.named = bool(name)
        self.admin = Person(ADMIN_ID, name or UNNAMED)

    def name_admin(self, name: str) -> None:
        """Save what the admin wants to be called; every bot uses it from now on."""
        with open_database(self.path) as db:
            db.execute("INSERT OR REPLACE INTO admin_name (id, name) VALUES (1, ?)", (name,))
        self.named = True
        self.admin = Person(ADMIN_ID, name)

    # Der Name der Person, die den Server eingerichtet hat, steht woanders als die der anderen.
    def rename(self, person: Person, name: str) -> None:
        """Save what a person wants to be called."""
        if person.is_host:
            self.name_admin(name)
            return
        with open_database(self.path) as db:
            db.execute("UPDATE people SET name = ? WHERE id = ?", (name, person.id))

    # --- Personen und Codes ---

    def new_phone_code(self) -> None:
        """Replace the code for phones; the ones connected so far are locked out."""
        self.phone_code = new_access_code()
        with open_database(self.path) as db:
            db.execute("INSERT OR REPLACE INTO phone_code VALUES (1, ?)", (self.phone_code,))

    # Auf einem Server haben alle Geräte einer Person denselben Code. Erneuert sie ihn, kommen die
    # anderen nicht mehr herein, etwa ein verlorenes Handy.
    def renew_code(self, person: Person) -> str:
        """Replace the code of a person on a server and return the new one."""
        if not person.is_host:
            return self.new_code(person.id)
        code = new_access_code()
        self.admin_hash = hash_code(code)
        with open_database(self.path) as db:
            db.execute(
                "INSERT OR REPLACE INTO admin_code VALUES (1, ?, ?)",
                (self._configured_hash, self.admin_hash),
            )
        return code

    def _admin_key(self) -> str | None:
        """Return the hash of the code with which the admin comes in from another device."""
        return self.admin_hash or (hash_code(self.phone_code) if self.phone_code else None)

    def by_code(self, code: str) -> Person | None:
        """Return who this access code belongs to."""
        given = hash_code(code)
        admin_key = self._admin_key()
        if admin_key and hmac.compare_digest(given, admin_key):
            return self.admin
        with open_database(self.path) as db:
            row = db.execute(
                "SELECT id, name, admin FROM people WHERE code_hash = ?", (given,)
            ).fetchone()
        return Person(row[0], row[1], bool(row[2])) if row else None

    # Bilder und Downloads öffnet der Browser über eine einfache Adresse. Damit dort nie der
    # Zugangscode steht, gibt es einen abgeleiteten Schlüssel, der nur Dateien öffnet.
    def file_token(self, person: Person) -> str:
        """Return the key that only opens this person's images and downloads."""
        stored = self._admin_key() if person.is_host else self._hashes().get(person.id)
        return hmac.new(stored.encode(), b"files", hashlib.sha256).hexdigest() if stored else ""

    def by_file_token(self, token: str) -> Person | None:
        """Return who a file key belongs to."""
        for person in [self.admin, *self.members()]:
            own = self.file_token(person)
            if own and hmac.compare_digest(own.encode(), token.encode()):
                return person
        return None

    def members(self) -> list[Person]:
        """Return everyone the admin invited, oldest first."""
        with open_database(self.path) as db:
            rows = db.execute("SELECT id, name, admin FROM people ORDER BY created_at").fetchall()
        return [Person(person_id, name, bool(admin)) for person_id, name, admin in rows]

    def member(self, person_id: str) -> Person | None:
        """Return an invited person."""
        return next((person for person in self.members() if person.id == person_id), None)

    # Wer den Server eingerichtet hat, steht nicht in der Tabelle und bleibt immer Admin. So kann
    # sich niemand versehentlich selbst aussperren.
    def set_admin(self, person_id: str, *, admin: bool) -> None:
        """Give an invited person the rights of an admin, or take them away."""
        with open_database(self.path) as db:
            db.execute("UPDATE people SET admin = ? WHERE id = ?", (admin, person_id))

    def name_of(self, person_id: str) -> str:
        """Return the name of a person."""
        return self._person(person_id).name

    # Davon hängt ab, ob ein Abo antworten darf.
    def is_alone(self) -> bool:
        """Whether nobody but the admin can use this agent right now."""
        return all(person_id == ADMIN_ID for person_id in self._hashes())

    def has_access(self, person_id: str) -> bool:
        """Whether this person's code still works."""
        return person_id in self._hashes()

    def add(self, name: str) -> Person:
        """Add a person who has no access yet."""
        person = Person(uuid.uuid4().hex, name)
        with open_database(self.path) as db:
            db.execute(
                "INSERT INTO people (id, name, created_at) VALUES (?, ?, ?)",
                (person.id, person.name, datetime.now(UTC).isoformat()),
            )
        return person

    def invite(self, name: str) -> tuple[Person, str]:
        """Add a person; the code is returned once and only its hash is kept."""
        person = self.add(name)
        return person, self.new_code(person.id)

    def new_code(self, person_id: str) -> str:
        """Replace a person's code; the old one stops working."""
        code = new_access_code()
        self._set_hash(person_id, hash_code(code))
        return code

    # Das merkt sich der Server und nicht der Browser. So kommt die Einrichtung auch in einem neuen
    # Fenster, einem anderen Browser oder nach einem Update nicht noch einmal.
    def finish_setup(self, person: Person) -> None:
        """Remember that this person has been through the onboarding."""
        with open_database(self.path) as db:
            db.execute("INSERT OR IGNORE INTO finished_setups VALUES (?)", (person.id,))

    def finished_setup(self, person: Person) -> bool:
        """Whether this person has been through the onboarding."""
        with open_database(self.path) as db:
            row = db.execute("SELECT 1 FROM finished_setups WHERE person_id = ?", (person.id,))
            return row.fetchone() is not None

    # Sperren statt löschen: Bots und Chats der Person bleiben liegen und niemand anderes sieht
    # sie. Mit einem neuen Code kann sie weitermachen.
    def lock(self, person_id: str) -> None:
        """Take a person's access away without touching their data."""
        self._set_hash(person_id, None)

    # Gespeichert ist nie der Zugangscode selbst, nur seine Prüfsumme. Gesperrte Personen haben
    # keine.
    def _hashes(self) -> dict[str, str]:
        with open_database(self.path) as db:
            rows = db.execute("SELECT id, code_hash FROM people WHERE code_hash IS NOT NULL")
            hashes = dict(rows.fetchall())
        return {**hashes, ADMIN_ID: self.admin_hash} if self.admin_hash else hashes

    # „None“ sperrt die Person, ein neuer Wert ersetzt ihren alten Code.
    def _set_hash(self, person_id: str, value: str | None) -> None:
        with open_database(self.path) as db:
            set_code_hash(db, person_id, value)

    # --- Wem was gehört ---

    def assign(self, kind: str, item_id: str, person: Person) -> None:
        """Make a person the owner of a new bot, chat or group."""
        with open_database(self.path) as db:
            db.execute(
                "INSERT OR REPLACE INTO owners (kind, item_id, person_id) VALUES (?, ?, ?)",
                (kind, item_id, person.id),
            )

    # Wem ein Bot, Chat oder Gruppenchat gehört. Ohne Eintrag ist es der Admin, siehe _person.
    def _owner_id(self, kind: str, item_id: str) -> str | None:
        with open_database(self.path) as db:
            row = db.execute(
                "SELECT person_id FROM owners WHERE kind = ? AND item_id = ?", (kind, item_id)
            ).fetchone()
        return row[0] if row else None

    # Was niemandem zugeordnet ist, gehört dem Admin. Das gilt auch für alles aus der Zeit vor dem
    # Team.
    def _person(self, person_id: str | None) -> Person:
        return next((item for item in self.members() if item.id == person_id), self.admin)

    def bot_owner(self, agent_id: str) -> Person:
        """Return whose bot this is."""
        return self._person(self._owner_id("bot", agent_id))

    # Nur die täglichen Läufe ruhen. Wem der Bot freigeschaltet ist, kann ihn weiter nutzen.
    def is_resting(self, agent_id: str) -> bool:
        """Whether the bot's owner is locked, so it must not start work by itself."""
        owner = self.bot_owner(agent_id)
        return not owner.is_host and not self.has_access(owner.id)

    def chat_person(self, chat_id: str, agent_id: str) -> Person:
        """Return whose chat this is; chats of daily runs belong to the bot's owner."""
        owner = self._owner_id("chat", chat_id)
        return self._person(owner) if owner else self.bot_owner(agent_id)

    def group_owner(self, group_id: str) -> Person:
        """Return whose group chat this is."""
        return self._person(self._owner_id("group", group_id))

    def may_use(self, person: Person, agent_id: str) -> bool:
        """Whether the bot belongs to this person or the admin shared it with them."""
        return self.bot_owner(agent_id) == person or person.id in self.shared_with(agent_id)

    def shared_with(self, agent_id: str) -> list[str]:
        """Return the ids of everyone the admin shared this bot with."""
        with open_database(self.path) as db:
            rows = db.execute("SELECT person_id FROM shared_bots WHERE agent_id = ?", (agent_id,))
            return [row[0] for row in rows]

    def share(self, agent_id: str, person_ids: list[str]) -> None:
        """Set who may use this bot besides its owner."""
        with open_database(self.path) as db:
            db.execute("DELETE FROM shared_bots WHERE agent_id = ?", (agent_id,))
            db.executemany(
                "INSERT INTO shared_bots (agent_id, person_id) VALUES (?, ?)",
                [(agent_id, person_id) for person_id in dict.fromkeys(person_ids)],
            )

    def forget_bot(self, agent_id: str) -> None:
        """Drop owner and sharing of a deleted bot."""
        self.share(agent_id, [])
        with open_database(self.path) as db:
            db.execute("DELETE FROM owners WHERE kind = 'bot' AND item_id = ?", (agent_id,))
