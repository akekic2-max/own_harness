"""When a bot continues with a goal by itself, and how often it did so today."""

from datetime import UTC, date, datetime
from pathlib import Path

from harness_api.database import open_database

SCHEMA = """
CREATE TABLE IF NOT EXISTS goal_schedule (
    slug TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    next_at TEXT,
    day TEXT NOT NULL DEFAULT '',
    runs INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (slug, agent_id)
);
"""


# Der Termin steht in der Datenbank und nicht nur im Speicher. Sonst bliebe ein Ziel nach einem
# Neustart oder Update liegen.
class GoalSchedule:
    """Remember one next run per bot and goal. A new time replaces the old one."""

    def __init__(self, path: Path) -> None:
        """Open the table in the harness database."""
        self.path = path
        with open_database(path) as db:
            db.executescript(SCHEMA)

    def plan(self, slug: str, agent_id: str, when: datetime | None) -> None:
        """Set when the bot continues; None means not by itself."""
        text = when.astimezone(UTC).isoformat(timespec="seconds") if when else None
        with open_database(self.path) as db:
            db.execute(
                "INSERT INTO goal_schedule (slug, agent_id, next_at) VALUES (?, ?, ?) "
                "ON CONFLICT (slug, agent_id) DO UPDATE SET next_at = excluded.next_at",
                (slug, agent_id, text),
            )

    def plan_by(self, slug: str, agent_id: str, when: datetime) -> None:
        """Let the bot continue at this time, unless it does so earlier anyway."""
        planned = self.next_at(slug, agent_id)
        if planned is None or when < datetime.fromisoformat(planned):
            self.plan(slug, agent_id, when)

    def next_at(self, slug: str, agent_id: str) -> str | None:
        """Return when the bot continues, as an ISO time."""
        with open_database(self.path) as db:
            row = db.execute(
                "SELECT next_at FROM goal_schedule WHERE slug = ? AND agent_id = ?",
                (slug, agent_id),
            ).fetchone()
        return row[0] if row else None

    # Alle Zeiten stehen in UTC und gleich lang in der Tabelle, darum lassen sie sich als Text
    # vergleichen.
    def due(self, now: datetime) -> list[tuple[str, str]]:
        """Return the slug and bot of every run whose time has come, the oldest first."""
        text = now.astimezone(UTC).isoformat(timespec="seconds")
        with open_database(self.path) as db:
            rows = db.execute(
                "SELECT slug, agent_id FROM goal_schedule WHERE next_at <= ? ORDER BY next_at",
                (text,),
            ).fetchall()
        return [(slug, agent_id) for slug, agent_id in rows]

    def runs_on(self, slug: str, agent_id: str, day: date) -> int:
        """Return how often the bot started by itself for this goal on a day."""
        with open_database(self.path) as db:
            row = db.execute(
                "SELECT runs FROM goal_schedule WHERE slug = ? AND agent_id = ? AND day = ?",
                (slug, agent_id, day.isoformat()),
            ).fetchone()
        return row[0] if row else 0

    def count_run(self, slug: str, agent_id: str, day: date) -> None:
        """Count a run the bot starts now and clear its time."""
        runs = self.runs_on(slug, agent_id, day) + 1
        with open_database(self.path) as db:
            db.execute(
                "UPDATE goal_schedule SET next_at = NULL, day = ?, runs = ? "
                "WHERE slug = ? AND agent_id = ?",
                (day.isoformat(), runs, slug, agent_id),
            )

    def forget(self, slug: str) -> None:
        """Drop the times of a deleted goal."""
        with open_database(self.path) as db:
            db.execute("DELETE FROM goal_schedule WHERE slug = ?", (slug,))

    def forget_bot(self, agent_id: str) -> None:
        """Drop the times of a deleted bot."""
        with open_database(self.path) as db:
            db.execute("DELETE FROM goal_schedule WHERE agent_id = ?", (agent_id,))
