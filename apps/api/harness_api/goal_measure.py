"""The number a goal is measured by: where it started, where it should get and where it is."""

from pathlib import Path

from pydantic import BaseModel, Field

from harness_api.database import open_database

SCHEMA = """
CREATE TABLE IF NOT EXISTS goal_measures (
    slug TEXT PRIMARY KEY,
    unit TEXT NOT NULL,
    start REAL NOT NULL,
    target REAL NOT NULL,
    current REAL NOT NULL,
    reported_at TEXT,
    reported_by TEXT
);
"""


class MeasureInput(BaseModel):
    """What the person sets: the unit, the value today and the value to reach."""

    unit: str = Field(default="", max_length=30)
    start: float = Field(allow_inf_nan=False)
    target: float = Field(allow_inf_nan=False)


class Measure(MeasureInput):
    """The measured value with the bot that reported it last."""

    current: float
    reported_at: str | None = None
    reported_by: str | None = None


# Die Zahl steht nicht in der Zieldatei. Dort könnte sie ein Bot beim Umschreiben verlieren oder im
# falschen Format eintragen.
class GoalMeasures:
    """Remember at most one measured value per goal."""

    def __init__(self, path: Path) -> None:
        """Open the table in the harness database."""
        self.path = path
        with open_database(path) as db:
            db.executescript(SCHEMA)

    def get(self, slug: str) -> Measure | None:
        """Return the value of a goal, or None when it is not measured."""
        with open_database(self.path) as db:
            row = db.execute(
                "SELECT unit, start, target, current, reported_at, reported_by "
                "FROM goal_measures WHERE slug = ?",
                (slug,),
            ).fetchone()
        if row is None:
            return None
        names = ("unit", "start", "target", "current", "reported_at", "reported_by")
        return Measure(**dict(zip(names, row, strict=True)))

    # Wer nur das Ziel ändert, soll den gemessenen Stand nicht verlieren. Ein neuer Startwert
    # beginnt dagegen von vorn.
    def set(self, slug: str, wanted: MeasureInput | None) -> None:
        """Set, change or remove what a goal is measured by."""
        before = self.get(slug)
        self.forget(slug)
        if wanted is None:
            return
        kept = before if before is not None and before.start == wanted.start else None
        with open_database(self.path) as db:
            db.execute(
                "INSERT INTO goal_measures VALUES (?, ?, ?, ?, ?, ?, ?)",
                (
                    slug,
                    wanted.unit.strip(),
                    wanted.start,
                    wanted.target,
                    kept.current if kept else wanted.start,
                    kept.reported_at if kept else None,
                    kept.reported_by if kept else None,
                ),
            )

    def report(self, slug: str, value: float, agent_id: str, when: str) -> None:
        """Store the value a bot measured."""
        with open_database(self.path) as db:
            db.execute(
                "UPDATE goal_measures SET current = ?, reported_by = ?, reported_at = ? "
                "WHERE slug = ?",
                (value, agent_id, when, slug),
            )

    def forget(self, slug: str) -> None:
        """Drop the value of a deleted goal."""
        with open_database(self.path) as db:
            db.execute("DELETE FROM goal_measures WHERE slug = ?", (slug,))
