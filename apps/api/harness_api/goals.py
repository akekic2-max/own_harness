"""Long-term goals of a bot, stored as Markdown under `memories/user/goals/`."""

import re
import unicodedata
from dataclasses import dataclass, replace
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml
from pydantic import BaseModel, Field, field_validator

GOAL_STATUSES = ("active", "paused", "completed", "abandoned")
DEFAULT_STATUS = "active"
NEW_GOAL_STATE = "Noch nicht begonnen."
BERLIN = ZoneInfo("Europe/Berlin")
_SLUG_RE = re.compile(r"^[a-z0-9_-]+$")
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
    """One long-term goal of a bot."""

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


def goals_dir(workspace: Path) -> Path:
    """Return the folder holding a bot's goal files."""
    return workspace / "memories" / "user" / "goals"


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


def write_goal(
    workspace: Path,
    title: str,
    desired_outcome: str,
    next_step: str,
    current_state: str | None = None,
) -> Goal:
    """Create a new active goal file with a unique slug and return the goal."""
    clean_title = " ".join(title.split())
    clean_outcome = desired_outcome.strip()
    clean_step = next_step.strip()
    clean_state = (
        current_state.strip() if current_state and current_state.strip() else NEW_GOAL_STATE
    )
    folder = goals_dir(workspace)
    folder.mkdir(parents=True, exist_ok=True)
    base = slugify(clean_title)
    slug = base
    counter = 2
    while (folder / f"{slug}.md").exists():
        slug = f"{base}-{counter}"
        counter += 1
    created = today()
    goal = Goal(
        slug=slug,
        title=clean_title,
        status=DEFAULT_STATUS,
        created=created,
        updated=created,
        desired_outcome=clean_outcome,
        current_state=clean_state,
        next_step=clean_step,
    )
    (folder / f"{slug}.md").write_text(render_goal(goal), encoding="utf-8", newline="\n")
    return goal


def update_goal(
    workspace: Path,
    slug: str,
    *,
    title: str | None = None,
    status: str | None = None,
    desired_outcome: str | None = None,
    current_state: str | None = None,
    next_step: str | None = None,
) -> Goal | None:
    """Update only the given fields of a goal, keeping created and setting updated.

    Returns None when the slug is invalid or the goal does not exist.
    """
    if not _SLUG_RE.fullmatch(slug):
        return None
    path = goals_dir(workspace) / f"{slug}.md"
    if not path.is_file():
        return None
    if status is not None:
        candidate = status.strip().lower()
        if candidate not in GOAL_STATUSES:
            msg = f"Invalid goal status: {status}"
            raise ValueError(msg)
        status = candidate
    clean_title: str | None = None
    if title is not None:
        clean_title = " ".join(title.split())
        if not clean_title:
            msg = "title must not be empty"
            raise ValueError(msg)
    current = _parse_goal(slug, path.read_text(encoding="utf-8"), _mtime_date(path))
    goal = replace(
        current,
        title=clean_title if clean_title is not None else current.title,
        status=status if status is not None else current.status,
        desired_outcome=(
            desired_outcome.strip() if desired_outcome is not None else current.desired_outcome
        ),
        current_state=(
            current_state.strip() if current_state is not None else current.current_state
        ),
        next_step=next_step.strip() if next_step is not None else current.next_step,
        updated=today(),
    )
    path.write_text(render_goal(goal), encoding="utf-8", newline="\n")
    return goal


def list_goals(workspace: Path) -> list[Goal]:
    """Read all goal files in slug order, tolerating missing sections and unknown statuses."""
    folder = goals_dir(workspace)
    if not folder.is_dir():
        return []
    goals: list[Goal] = []
    for path in sorted(folder.glob("*.md"), key=_path_sort_key):
        try:
            text = path.read_text(encoding="utf-8")
            modified = _mtime_date(path)
        except OSError:
            continue
        goals.append(_parse_goal(path.stem, text, modified))
    return goals


def delete_goal(workspace: Path, slug: str) -> None:
    """Delete one goal file."""
    (goals_dir(workspace) / f"{slug}.md").unlink(missing_ok=True)


def goal_paths(workspace: Path) -> list[str]:
    """Return the virtual memory paths of all existing goal files, sorted."""
    folder = goals_dir(workspace)
    if not folder.is_dir():
        return []
    return [
        f"/memories/user/goals/{path.name}"
        for path in sorted(folder.glob("*.md"), key=_path_sort_key)
    ]


def migrate_goal_files(workspace: Path) -> None:
    """Convert legacy goal files without frontmatter to the canonical format."""
    folder = goals_dir(workspace)
    if not folder.is_dir():
        return
    for path in sorted(folder.glob("*.md")):
        try:
            text = path.read_text(encoding="utf-8")
        except OSError:
            continue
        # Speichert der Bot gerade, ist die Datei kurz leer. Sie jetzt umzuschreiben, würde das
        # Ziel löschen.
        if not text.strip():
            continue
        if _repair_header(text) == text and _has_frontmatter(text) and _canonical_dates(text):
            continue
        modified = _mtime_date(path)
        goal = _parse_goal(path.stem, text, modified)
        path.write_text(render_goal(goal), encoding="utf-8", newline="\n")


def normalize_goal_files(workspace: Path) -> None:
    """Rewrite goal files whose frontmatter drifted from the spec (e.g. text after a date)."""
    migrate_goal_files(workspace)


def _canonical_dates(text: str) -> bool:
    """Return whether created/updated in the frontmatter are plain ISO dates."""
    meta, _ = _split_frontmatter(text)
    return all(
        isinstance(meta.get(key), date)
        or (isinstance(meta.get(key), str) and _ISO_DATE_RE.fullmatch(str(meta.get(key)).strip()))
        for key in ("created", "updated")
    )


def _mtime_date(path: Path) -> str:
    """Return a file's modification date in Europe/Berlin as an ISO date string."""
    return datetime.fromtimestamp(path.stat().st_mtime, tz=BERLIN).date().isoformat()


def _path_sort_key(path: Path) -> tuple[str, int]:
    """Sort goals by their base slug, with numbered collision suffixes in numeric order."""
    stem = path.stem
    match = re.fullmatch(r"(.+)-(\d+)", stem)
    if match:
        return (match.group(1), int(match.group(2)))
    return (stem, 0)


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


def _parse_goal(slug: str, text: str, fallback_date: str) -> Goal:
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
