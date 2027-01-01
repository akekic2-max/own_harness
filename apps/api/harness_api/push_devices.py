"""The phones and browsers that get notifications, whose they are and which bots stay quiet."""

from dataclasses import dataclass
from pathlib import Path

from harness_api.database import open_database
from harness_api.people import People, Person

SCHEMA = """
CREATE TABLE IF NOT EXISTS push_devices (
    endpoint TEXT PRIMARY KEY,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    language TEXT NOT NULL,
    person_id TEXT NOT NULL,
    access TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS muted_bots (
    person_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    PRIMARY KEY (person_id, agent_id)
);
"""


@dataclass(frozen=True)
class PushDevice:
    """One browser; its push service delivers to `endpoint`, the keys encrypt the content."""

    endpoint: str
    p256dh: str
    auth: str
    language: str


class PushDevices:
    """Remember the devices of every person."""

    def __init__(self, path: Path, people: People) -> None:
        """Open the table."""
        self.path = path
        self.people = people
        with open_database(self.path) as db:
            db.executescript(SCHEMA)

    # „access“ hängt am Zugangscode. Wird jemand gesperrt oder bekommt einen neuen Code, etwa nach
    # einem verlorenen Handy, gehen an die alten Geräte keine Mitteilungen mehr.
    def add(self, person: Person, device: PushDevice) -> None:
        """Register a device; the same browser belongs to whoever registered it last."""
        with open_database(self.path) as db:
            db.execute(
                "INSERT OR REPLACE INTO push_devices VALUES (?, ?, ?, ?, ?, ?)",
                (
                    device.endpoint,
                    device.p256dh,
                    device.auth,
                    device.language,
                    person.id,
                    self.people.file_token(person),
                ),
            )

    def of(self, person: Person) -> list[PushDevice]:
        """Return the devices of a person that still have access."""
        with open_database(self.path) as db:
            rows = db.execute(
                "SELECT endpoint, p256dh, auth, language FROM push_devices "
                "WHERE person_id = ? AND access = ?",
                (person.id, self.people.file_token(person)),
            ).fetchall()
        return [PushDevice(*row) for row in rows]

    def remove(self, endpoint: str) -> None:
        """Forget a device; only its browser and the server know the address."""
        with open_database(self.path) as db:
            db.execute("DELETE FROM push_devices WHERE endpoint = ?", (endpoint,))

    # Gilt für alle Geräte der Person, sonst müsste sie jeden Bot auf jedem Handy neu stummschalten.
    def set_muted(self, person: Person, agent_id: str, muted: bool) -> None:
        """Turn the notifications of one bot off or on again for a person."""
        change = (
            "INSERT OR IGNORE INTO muted_bots VALUES (?, ?)"
            if muted
            else "DELETE FROM muted_bots WHERE person_id = ? AND agent_id = ?"
        )
        with open_database(self.path) as db:
            db.execute(change, (person.id, agent_id))

    def is_muted(self, person: Person, agent_id: str) -> bool:
        """Return whether a person turned the notifications of this bot off."""
        with open_database(self.path) as db:
            row = db.execute(
                "SELECT 1 FROM muted_bots WHERE person_id = ? AND agent_id = ?",
                (person.id, agent_id),
            ).fetchone()
        return row is not None
