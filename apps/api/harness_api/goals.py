"""What a goal is and how its Markdown file looks.

Where the files are and which bots work on a goal is only known to `goal_book.py`.
"""

import re
import unicodedata
from dataclasses import dataclass, replace
from datetime import date, datetime

import yaml
from pydantic import BaseModel, Field, field_validator

from harness_api.berlin_time import BERLIN

GOAL_STATUSES = ("active", "paused", "completed", "abandoned")
DEFAULT_STATUS = "active"
# Unter diesem Pfad kennt jeder Bot seine Ziele, siehe BASE_PROMPT. Wo sie wirklich liegen, weiß nur
# `goal_book.py`.
GOALS_PATH = "/ziele"
GOAL_FILE = "ziel.md"
# Hier liegt, was die Bots eines Ziels füreinander und für alle fertigstellen.
RESULTS = "ergebnisse"
# Woher ein Bericht kommt: aus einem Lauf, von der Prüfung oder weil die Prüfung ausgefallen ist.
WORKED, CHECKED, UNCHECKED = "heartbeat", "check", "unchecked"
NEW_GOAL_STATE = "Noch nicht begonnen."
_SECTION_KEYS = {
    "desired outcome": "desired_outcome",
    "abschlusskriterium": "desired_outcome",
    "current state": "current_state",
    "aktueller stand": "current_state",
    "next step": "next_step",
    "nächster schritt": "next_step",
    "notes": "notes",
    "notizen": "notes",
}
_ISO_DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
_LEGACY_STATUS_RE = re.compile(r"^Status:\s*(\S+)\s*$", flags=re.IGNORECASE | re.MULTILINE)


@dataclass(frozen=True)
class Goal:
    """One long-term goal of the company."""

    slug: str
    title: str
    status: str
    created: str
    updated: str
    desired_outcome: str
    current_state: str
    next_step: str
    notes: str = ""


class GoalInput(BaseModel):
    """A new goal from the agent builder or the API."""

    title: str = Field(min_length=1, max_length=120)
    desired_outcome: str = Field(min_length=1, max_length=1000)
    next_step: str = Field(min_length=1, max_length=500)

    # Diese Prüfungen räumen Eingaben auf, bevor daraus eine Ziel-Datei wird.
    @field_validator("title")
    @classmethod
    def _one_line(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if not cleaned:
            msg = "title must not be empty"
            raise ValueError(msg)
        return cleaned

    @field_validator("desired_outcome", "next_step")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            msg = "value must not be empty"
            raise ValueError(msg)
        return cleaned


class GoalCreate(GoalInput):
    """A new goal created through the API."""

    current_state: str | None = Field(default=None, max_length=1000)

    @field_validator("current_state")
    @classmethod
    def _strip_state(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None


class GoalUpdate(BaseModel):
    """Optional changes to an existing goal through the API."""

    title: str | None = Field(default=None, min_length=1, max_length=120)
    status: str | None = None
    desired_outcome: str | None = Field(default=None, min_length=1, max_length=1000)
    current_state: str | None = Field(default=None, max_length=1000)
    next_step: str | None = Field(default=None, min_length=1, max_length=500)

    # Beim Ändern gelten dieselben Regeln. „None“ heißt hier: Das Feld bleibt, wie es ist.
    @field_validator("title")
    @classmethod
    def _one_line(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.split())
        if not cleaned:
            msg = "title must not be empty"
            raise ValueError(msg)
        return cleaned

    # Einen unbekannten Status könnte die Oberfläche nicht anzeigen.
    @field_validator("status")
    @classmethod
    def _known_status(cls, value: str | None) -> str | None:
        if value is None:
            return None
        candidate = value.strip().lower()
        if candidate not in GOAL_STATUSES:
            msg = f"status must be one of {', '.join(GOAL_STATUSES)}"
            raise ValueError(msg)
        return candidate

    @field_validator("desired_outcome", "next_step")
    @classmethod
    def _not_blank(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            msg = "value must not be empty"
            raise ValueError(msg)
        return cleaned

    @field_validator("current_state")
    @classmethod
    def _strip_state(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None


def today() -> str:
    """Return today's date in Europe/Berlin as an ISO date string."""
    return datetime.now(BERLIN).date().isoformat()


def slugify(value: str, fallback: str = "ziel") -> str:
    """Turn a title into a lowercase ASCII file name with a fallback."""
    normalized = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "-", normalized.lower()).strip("-")
    return slug[:60].strip("-") or fallback


def goal_path(slug: str) -> str:
    """Return the path under which a bot sees a goal."""
    return f"{GOALS_PATH}/{slug}/{GOAL_FILE}"


# Nur hier steht, wie der gemeinsame Ordner aus Sicht eines Bots heißt.
def results_path(slug: str) -> str:
    """Return the folder a bot sees for the shared results of a goal."""
    return f"{GOALS_PATH}/{slug}/{RESULTS}/"


def render_goal(goal: Goal) -> str:
    """Render one goal in the canonical Markdown format with YAML frontmatter."""
    # Die Notizen sind der Buffer des Projekts. Ohne Notizen bleibt der Abschnitt weg.
    notes = f"\n## Notes\n{goal.notes}\n" if goal.notes else ""
    return (
        "---\n"
        f"status: {goal.status}\n"
        f"created: {goal.created}\n"
        f"updated: {goal.updated}\n"
        "---\n\n"
        f"# {goal.title}\n\n"
        f"## Desired outcome\n{goal.desired_outcome}\n\n"
        f"## Current state\n{goal.current_state}\n\n"
        f"## Next step\n{goal.next_step}\n"
        f"{notes}"
    )


def new_goal(
    slug: str, title: str, desired_outcome: str, next_step: str, current_state: str | None = None
) -> Goal:
    """Return a goal that starts today."""
    return Goal(
        slug=slug,
        title=" ".join(title.split()),
        status=DEFAULT_STATUS,
        created=today(),
        updated=today(),
        desired_outcome=desired_outcome.strip(),
        current_state=(current_state or "").strip() or NEW_GOAL_STATE,
        next_step=next_step.strip(),
    )


def changed_goal(goal: Goal, changes: GoalUpdate) -> Goal:
    """Return the goal with the given fields changed, updated today."""
    return replace(goal, **changes.model_dump(exclude_none=True), updated=today())


# Bots bearbeiten die Datei mit Textwerkzeugen und lassen dabei auch mal Teile weg oder schreiben
# etwas dazu. „parse_goal“ liest das trotzdem, aber beim nächsten Bot-Lauf soll es wieder stimmen.
def is_canonical(text: str) -> bool:
    """Return whether a goal file has the exact header the format asks for."""
    return _repair_header(text) == text and _has_frontmatter(text) and _canonical_dates(text)


def _canonical_dates(text: str) -> bool:
    """Return whether created/updated in the frontmatter are plain ISO dates."""
    meta, _ = _split_frontmatter(text)
    return all(
        isinstance(meta.get(key), date)
        or (isinstance(meta.get(key), str) and _ISO_DATE_RE.fullmatch(str(meta.get(key)).strip()))
        for key in ("created", "updated")
    )


# Bots schreiben das Ende des Dateikopfs manchmal in die letzte Zeile: „updated: 2026-12-23---“.
# Ohne Reparatur wären Status und Anlagedatum nicht mehr lesbar.
_GLUED_HEADER_END = re.compile(r"\A(---\n(?:\w+:[^\n]*\n)*\w+:[^\n]*?)[ \t]*---[ \t]*(?=\n|\Z)")


def _repair_header(text: str) -> str:
    """Put a glued closing line of the frontmatter back on its own line."""
    return _GLUED_HEADER_END.sub(r"\1\n---", text, count=1)


def _has_frontmatter(text: str) -> bool:
    """Return whether the text starts with a closed YAML frontmatter block."""
    lines = _repair_header(text).splitlines()
    if not lines or lines[0].strip() != "---":
        return False
    return any(line.strip() == "---" for line in lines[1:])


def _split_frontmatter(text: str) -> tuple[dict[str, object], str]:
    """Split a goal file into its YAML frontmatter mapping and Markdown body."""
    text = _repair_header(text)
    lines = text.splitlines()
    if lines and lines[0].strip() == "---":
        closing = next(
            (index for index in range(1, len(lines)) if lines[index].strip() == "---"), None
        )
        if closing is not None:
            try:
                # Alles als Text lesen: Ein unmögliches Datum wie 2026-02-30 darf nicht dazu führen,
                # dass sich kein Ziel mehr öffnen lässt.
                data = yaml.load("\n".join(lines[1:closing]), Loader=yaml.BaseLoader)
            except yaml.YAMLError:
                data = {}
            meta = data if isinstance(data, dict) else {}
            return meta, "\n".join(lines[closing + 1 :])
    return {}, text


def _date_or_none(value: object) -> str | None:
    """Normalize a frontmatter date value to an ISO date string."""
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, str):
        # Tolerate a trailing note after the date ("2026-12-21 (Entwurf erstellt)").
        match = _ISO_DATE_RE.match(value.strip())
        if match:
            try:
                return date.fromisoformat(match.group(0)).isoformat()
            except ValueError:
                return None
    return None


def _status_or_default(value: object) -> str:
    """Return a known goal status, falling back to active."""
    if isinstance(value, str):
        candidate = value.strip().lower()
        if candidate in GOAL_STATUSES:
            return candidate
    return DEFAULT_STATUS


def parse_goal(slug: str, text: str, fallback_date: str) -> Goal:
    """Parse one goal file tolerantly."""
    meta, body = _split_frontmatter(text)
    lines = body.splitlines()
    title = next((line[2:].strip() for line in lines if line.startswith("# ")), "") or slug
    status = _status_or_default(meta.get("status"))
    if "status" not in meta:
        legacy = _LEGACY_STATUS_RE.search(body)
        if legacy and legacy.group(1).lower() in GOAL_STATUSES:
            status = legacy.group(1).lower()
    sections: dict[str, list[str]] = {}
    current: str | None = None
    for line in lines:
        if line.startswith("## "):
            # Eigene Abschnitte des Bots wandern unter die Notizen, damit beim Speichern nichts
            # verloren geht. Aus demselben Grund zählt ein doppelter Abschnitt weiter.
            heading = line[3:].strip()
            current = _SECTION_KEYS.get(heading.casefold(), "own")
            own_heading = [f"### {heading}"] if current == "own" else []
            sections.setdefault(current, []).extend(own_heading)
            continue
        if current is not None:
            sections[current].append(line)

    def section(key: str) -> str:
        return "\n".join(sections.get(key, [])).strip()

    return Goal(
        slug=slug,
        title=title,
        status=status,
        created=_date_or_none(meta.get("created")) or fallback_date,
        updated=_date_or_none(meta.get("updated")) or fallback_date,
        desired_outcome=section("desired_outcome"),
        current_state=section("current_state") or NEW_GOAL_STATE,
        notes="\n\n".join(filter(None, (section("notes"), section("own")))),
        next_step=section("next_step"),
    )
