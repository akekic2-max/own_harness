"""Who works on a goal, and whether it has been started.

Only stores and answers this; what follows from it is decided elsewhere. People and bots are plain
ids here, so this module knows nothing about either.
"""

from collections.abc import Callable
from dataclasses import dataclass, replace
from pathlib import Path
from typing import NamedTuple

from harness_api.database import open_database

SCHEMA = """
CREATE TABLE IF NOT EXISTS goal_bots (
    slug TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    task TEXT NOT NULL DEFAULT '',
    leads INTEGER NOT NULL DEFAULT 0,
    consent TEXT NOT NULL DEFAULT 'yes',
    PRIMARY KEY (slug, agent_id)
);
CREATE TABLE IF NOT EXISTS goal_proposals (
    slug TEXT PRIMARY KEY,
    person_id TEXT NOT NULL,
    started INTEGER NOT NULL DEFAULT 0
);
"""
ASKED, YES, NO = "asked", "yes", "no"
TASK_MAX_CHARS = 600


@dataclass(frozen=True)
class GoalBot:
    """One bot on a goal; `consent` says whether its owner lets it take part.

    `leads` is who coordinates right now, `should_lead` who was chosen for it.
    """

    agent_id: str
    task: str = ""
    leads: bool = False
    consent: str = YES
    should_lead: bool = False


class Origin(NamedTuple):
    """Where a new goal comes from: `proposed_by` is None when nobody has to start it."""

    proposed_by: str | None = None
    consent: str = YES


# Wer beteiligt ist, steht mit Absicht nicht in der Zieldatei: Die bearbeiten die Bots selbst, und
# ein Bot könnte sich oder andere sonst hinzufügen und so fremde Ziele lesen.
class GoalTeams:
    """Remember the bots of every goal and who proposed it."""

    def __init__(self, path: Path, is_off: Callable[[str], bool] = lambda _: False) -> None:
        """Open the tables in the harness database; a bot that `is_off` does not work by itself."""
        self.path = path
        self.is_off = is_off
        with open_database(path) as db:
            db.executescript(SCHEMA)

    # --- Bots eines Ziels ---

    # Wer koordinieren soll, kann das erst, wenn seine Person zugestimmt hat. Bis dahin und nach
    # einer Absage springt der erste Bot mit einem Ja ein, ebenso wenn der koordinierende nicht mehr
    # von selbst arbeitet. Sonst dürfte niemand die Zieldatei schreiben und der Stand bliebe stehen.
    # Alle anderen Module sehen nur das Ergebnis.
    def bots(self, slug: str) -> list[GoalBot]:
        """Return all bots of a goal, the coordinating one first; exactly one coordinates."""
        team = self._chosen(slug)
        leader = self._leader(team)
        team.sort(key=lambda item: item is not leader)
        return [replace(item, leads=item is leader, should_lead=item.leads) for item in team]

    def _leader(self, team: list[GoalBot]) -> GoalBot | None:
        """Return who coordinates; in `team` the chosen one comes first."""
        agreed = [item for item in team if item.consent == YES]
        if len(agreed) > 1:
            working = [item for item in agreed if not self.is_off(item.agent_id)]
            agreed = working or agreed
        return next(iter(agreed or team), None)

    def _chosen(self, slug: str) -> list[GoalBot]:
        """Return the bots as they were chosen, the one meant to coordinate first."""
        with open_database(self.path) as db:
            rows = db.execute(
                "SELECT agent_id, task, leads, consent FROM goal_bots WHERE slug = ? "
                "ORDER BY leads DESC, rowid",
                (slug,),
            ).fetchall()
        return [GoalBot(agent_id, task, bool(leads), ok) for agent_id, task, leads, ok in rows]

    def bot(self, slug: str, agent_id: str) -> GoalBot | None:
        """Return one bot of a goal, or None when it is not part of it."""
        return next((item for item in self.bots(slug) if item.agent_id == agent_id), None)

    def slugs(self, agent_id: str) -> list[str]:
        """Return the goals a bot takes part in; without its owner's yes it does not."""
        with open_database(self.path) as db:
            rows = db.execute(
                "SELECT slug FROM goal_bots WHERE agent_id = ? AND consent = ?", (agent_id, YES)
            ).fetchall()
        return [row[0] for row in rows]

    # Die Zieldatei darf nur ein Bot schreiben. Gäbe es zwei oder keinen, würden sie sich ihre
    # Änderungen überschreiben oder der Stand bliebe stehen. Deshalb zählt nur der erste, der
    # koordinieren soll, und ohne einen koordiniert der erste Bot.
    def set_bots(self, slug: str, bots: list[GoalBot]) -> None:
        """Replace the bots of a goal; exactly one of them coordinates."""
        leader = next((item for item in bots if item.leads), bots[0]).agent_id if bots else ""
        with open_database(self.path) as db:
            db.execute("DELETE FROM goal_bots WHERE slug = ?", (slug,))
            db.executemany(
                "INSERT OR IGNORE INTO goal_bots (slug, agent_id, task, leads, consent) "
                "VALUES (?, ?, ?, ?, ?)",
                [
                    (slug, item.agent_id, item.task, item.agent_id == leader, item.consent)
                    for item in bots
                ],
            )

    def answer(self, slug: str, agent_id: str, *, agreed: bool) -> None:
        """Store whether the owner lets a bot take part."""
        with open_database(self.path) as db:
            db.execute(
                "UPDATE goal_bots SET consent = ? WHERE slug = ? AND agent_id = ?",
                (YES if agreed else NO, slug, agent_id),
            )

    def assign(self, slug: str, agent_id: str, task: str) -> None:
        """Give a bot of the goal a new task."""
        with open_database(self.path) as db:
            db.execute(
                "UPDATE goal_bots SET task = ? WHERE slug = ? AND agent_id = ?",
                (task, slug, agent_id),
            )

    def remove_bot(self, slug: str, agent_id: str) -> None:
        """Take a bot off a goal; another one coordinates when it did."""
        self.set_bots(slug, [item for item in self._chosen(slug) if item.agent_id != agent_id])

    # --- Vorschlagen und starten ---

    # Ziele ohne Eintrag gelten als gestartet. So laufen alle aus der Zeit davor einfach weiter.
    def propose(self, slug: str, person_id: str) -> None:
        """Mark a goal as proposed; no bot works on it until it is started."""
        with open_database(self.path) as db:
            db.execute(
                "INSERT OR IGNORE INTO goal_proposals (slug, person_id) VALUES (?, ?)",
                (slug, person_id),
            )

    def start(self, slug: str) -> None:
        """Let the bots work on a proposed goal."""
        with open_database(self.path) as db:
            db.execute("UPDATE goal_proposals SET started = 1 WHERE slug = ?", (slug,))

    def is_started(self, slug: str) -> bool:
        """Return whether the bots may work on this goal."""
        with open_database(self.path) as db:
            row = db.execute(
                "SELECT started FROM goal_proposals WHERE slug = ?", (slug,)
            ).fetchone()
        return row is None or bool(row[0])

    # Diesen Entwurf darf der Bot im Chat noch überarbeiten, obwohl sein Besitzer noch nicht Ja
    # gesagt hat. Sonst entstünde bei jeder Änderung ein zweites Ziel.
    def is_draft_of(self, slug: str, agent_id: str) -> bool:
        """Return whether this bot alone is on the goal and nobody agreed or started it yet."""
        team = [(item.agent_id, item.consent) for item in self._chosen(slug)]
        return team == [(agent_id, ASKED)] and not self.is_started(slug)

    def proposed_by(self, slug: str) -> str | None:
        """Return the person who proposed a goal, if somebody had to."""
        with open_database(self.path) as db:
            row = db.execute(
                "SELECT person_id FROM goal_proposals WHERE slug = ?", (slug,)
            ).fetchone()
        return row[0] if row else None

    def forget(self, slug: str) -> None:
        """Drop everything about a deleted goal."""
        with open_database(self.path) as db:
            db.execute("DELETE FROM goal_bots WHERE slug = ?", (slug,))
            db.execute("DELETE FROM goal_proposals WHERE slug = ?", (slug,))
