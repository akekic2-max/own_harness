"""All goals of the company: where they are stored and which bots work on them.

This is the only module that knows both. Everyone else asks `GoalBook` and gets `Goal` objects.

Each goal has a folder `<data_dir>/ziele/<slug>/` with the file `ziel.md`. It belongs to no bot;
the table `goal_bots` says who works on it. A bot sees the folders of its own goals under
`/ziele/<slug>/` (see `folders`) and edits the file there itself.
"""

import re
import shutil
from collections.abc import Callable, Iterable
from datetime import datetime
from pathlib import Path
from threading import RLock

from harness_api import goals as goal_format
from harness_api.berlin_time import BERLIN
from harness_api.buffers import delete_project_buffer, project_buffers, rename_project_buffer
from harness_api.database import open_database
from harness_api.goals import GOAL_FILE, Goal, GoalCreate, GoalUpdate
from harness_api.store import Store

SCHEMA = """
CREATE TABLE IF NOT EXISTS goal_bots (
    slug TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    PRIMARY KEY (slug, agent_id)
);
"""
_SLUG = re.compile(r"[a-z0-9_-]+")


# Wer beteiligt ist, steht mit Absicht nicht in der Zieldatei: Die bearbeiten die Bots selbst, und
# ein Bot könnte sich oder andere sonst hinzufügen und so fremde Ziele lesen.
class GoalBook:
    """Read, create, change and delete goals; a bot only ever gets the goals it works on."""

    def __init__(self, data_dir: Path, store: Store, is_working: Callable[[str], bool]) -> None:
        """Use the data folder; `is_working` tells whether a bot is in the middle of a turn."""
        self.data_dir = data_dir
        self.store = store
        self.is_working = is_working
        # Mehrere Anfragen der Oberfläche laufen gleichzeitig. Ohne Sperre könnten zwei davon
        # dieselbe Datei umziehen oder denselben Namen vergeben.
        self._lock = RLock()
        with open_database(store.path) as db:
            db.executescript(SCHEMA)

    # --- Lesen ---

    # Lesen räumt dabei auch auf: Es holt neue Zieldateien des Bots ab und berichtigt ihr Format.
    # So braucht es dafür keinen eigenen Anstoß, und niemand sieht ein Ziel zu spät.
    def of(self, agent_id: str) -> list[Goal]:
        """Return the goals a bot works on, sorted by slug; first take in its new goal files."""
        with self._lock:
            self._collect(agent_id)
            return [self._read(slug) for slug in self._slugs(agent_id)]

    def get(self, agent_id: str, slug: str) -> Goal | None:
        """Return one goal, or None when the bot does not work on it."""
        return next((goal for goal in self.of(agent_id) if goal.slug == slug), None)

    def folders(self, agent_id: str) -> dict[str, Path]:
        """Return the real folder of each goal of a bot, by slug, for the bot's file tools."""
        return {goal.slug: self._folder(goal.slug) for goal in self.of(agent_id)}

    # --- Ändern ---

    def create(self, agent_id: str, wanted: GoalCreate) -> Goal:
        """Create a goal this bot works on."""
        with self._lock:
            goal = goal_format.new_goal(
                self._free_slug(goal_format.slugify(wanted.title)), **wanted.model_dump()
            )
            self._write(goal)
            self._add_bot(goal.slug, agent_id)
            return goal

    def change(self, agent_id: str, slug: str, changes: GoalUpdate) -> Goal | None:
        """Change the given fields; return None when the bot does not work on this goal."""
        with self._lock:
            current = self.get(agent_id, slug)
            if current is None:
                return None
            goal = goal_format.changed_goal(current, changes)
            self._write(goal)
            return goal

    # Räumt alles weg, was am Ziel hängt. Kommt später etwas dazu, etwa eine neue Tabelle, gehört
    # es auch hierher. Sonst bekäme ein neues Ziel mit demselben Namen die alten Reste.
    def delete(self, slug: str) -> None:
        """Delete a goal for all its bots, with its reports and their notes about it."""
        with self._lock:
            for agent_id in self._bots(slug):
                delete_project_buffer(self._workspace(agent_id), slug)
                self.store.delete_goal_updates(agent_id, slug)
            with open_database(self.store.path) as db:
                db.execute("DELETE FROM goal_bots WHERE slug = ?", (slug,))
            shutil.rmtree(self._folder(slug), ignore_errors=True)

    def forget_bot(self, agent_id: str) -> None:
        """Take a deleted bot off its goals; goals nobody else works on are deleted."""
        with self._lock:
            for slug in self._slugs(agent_id):
                if self._bots(slug) == [agent_id]:
                    self.delete(slug)
            with open_database(self.store.path) as db:
                db.execute("DELETE FROM goal_bots WHERE agent_id = ?", (agent_id,))
            shutil.rmtree(self._old_goals(agent_id), ignore_errors=True)

    # --- Ziele einsammeln, die noch im Ordner des Bots liegen ---

    # Das kommt aus zwei Gründen vor:
    # 1. Früher gehörte jedes Ziel einem Bot und lag unter memories/user/goals/.
    # 2. Legt ein Bot im Chat ein neues Ziel an, schreibt er /ziele/<slug>/ziel.md. Diesen Ordner
    #    gibt es bei den gemeinsamen Zielen noch nicht, deshalb landet die Datei zuerst bei ihm.
    #
    # Während der Bot arbeitet, bleibt alles liegen. Sonst wäre die Datei weg, die er gerade
    # angelegt hat und vielleicht gleich noch ändert.
    def _collect(self, agent_id: str) -> None:
        """Move goal files from the bot's own folder to the company's goals."""
        if self.is_working(agent_id):
            return
        workspace = self._workspace(agent_id)
        for path in _by_name((workspace / "memories" / "user" / "goals").glob("*.md")):
            self._adopt_old(agent_id, path)
        new = workspace / "ziele"
        for path in sorted(new.glob(f"*/{GOAL_FILE}")):
            self._adopt_new(agent_id, path.parent.name, path)
        # Manche Bots schreiben aus alter Gewohnheit /ziele/<slug>.md ohne Ordner.
        for path in _by_name(new.glob("*.md")):
            self._adopt_new(agent_id, path.stem, path)

    # Eine alte Datei ersetzt nie ein Ziel, das es hier schon gibt: Dessen Stand ist neuer. Hat der
    # Bot schon eines mit diesem Namen, wird sie ein eigenes, und Berichte und Notizen bleiben,
    # wo sie sind.
    def _adopt_old(self, agent_id: str, path: Path) -> None:
        """Move a goal from the time when each goal belonged to one bot, and keep a copy."""
        if not _has_text(path):
            return
        known = path.stem in self._slugs(agent_id)
        slug = self._slug_for(agent_id, path.stem)
        if not known:
            self._rename_belongings(agent_id, path.stem, slug)
        # Die Sicherung liegt außerhalb der Reichweite des Bots.
        kept = self._old_goals(agent_id) / path.name
        kept.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, kept)
        self._move_in(agent_id, slug, path)

    # Kennt der Bot schon ein Ziel mit diesem Namen, meint er dasselbe und die neue Fassung gilt.
    def _adopt_new(self, agent_id: str, name: str, path: Path) -> None:
        """Take over a goal the bot has just written in its own folder."""
        if not _has_text(path):
            return
        slug = name
        if name not in self._slugs(agent_id):
            slug = self._slug_for(agent_id, name)
            self._rename_belongings(agent_id, name, slug)
        self._move_in(agent_id, slug, path)

    # Die Datei zieht unverändert um. Stimmt ihr Format nicht, berichtigt das wie immer `_read`.
    def _move_in(self, agent_id: str, slug: str, path: Path) -> None:
        self._folder(slug).mkdir(parents=True, exist_ok=True)
        path.replace(self._folder(slug) / GOAL_FILE)
        self._add_bot(slug, agent_id)

    # Notizen gibt es auch zu Projekten ohne Ziel. Bekäme dieses Ziel deren Namen, würden seine
    # Notizen sie beim Umbenennen überschreiben.
    def _slug_for(self, agent_id: str, name: str) -> str:
        """Return the name for a goal file, numbered when it is taken."""
        slug = name if _SLUG.fullmatch(name) else goal_format.slugify(name)
        notes = project_buffers(self._workspace(agent_id))
        return self._free_slug(slug, {path.stem for path in notes} - {name})

    # Berichte und Notizen finden ihr Ziel nur über den Namen.
    def _rename_belongings(self, agent_id: str, name: str, slug: str) -> None:
        """Let the reports and notes of a goal follow it to its new name."""
        if slug != name:
            self.store.rename_goal_updates(agent_id, name, slug)
            rename_project_buffer(self._workspace(agent_id), name, slug)

    # --- Ablage ---

    def _folder(self, slug: str) -> Path:
        return self.data_dir / "ziele" / slug

    def _old_goals(self, agent_id: str) -> Path:
        return self.data_dir / "ziele-vorher" / agent_id

    def _workspace(self, agent_id: str) -> Path:
        return self.data_dir / "agents" / agent_id

    # Bots treffen das Format nicht immer genau. Berichtigt wird die Datei nur, wenn keiner ihrer
    # Bots gerade daran schreibt.
    def _read(self, slug: str) -> Goal:
        """Read a goal and put its file back in the right format when a bot got it wrong."""
        path = self._folder(slug) / GOAL_FILE
        text = path.read_text(encoding="utf-8")
        goal = goal_format.parse_goal(slug, text, _modified(path))
        # Speichert ein Bot gerade, ist die Datei kurz leer. Sie jetzt zu schreiben, würde das Ziel
        # löschen.
        repairable = text.strip() and not goal_format.is_canonical(text)
        if repairable and not any(self.is_working(bot) for bot in self._bots(slug)):
            self._write(goal)
        return goal

    def _write(self, goal: Goal) -> None:
        path = self._folder(goal.slug) / GOAL_FILE
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(goal_format.render_goal(goal), encoding="utf-8", newline="\n")

    def _free_slug(self, base: str, taken: Iterable[str] = ()) -> str:
        """Return the name, numbered when another goal of the company already has it."""
        slug, counter = base, 2
        while slug in taken or self._folder(slug).exists():
            slug, counter = f"{base}-{counter}", counter + 1
        return slug

    # --- Wer woran arbeitet ---

    def _add_bot(self, slug: str, agent_id: str) -> None:
        with open_database(self.store.path) as db:
            db.execute("INSERT OR IGNORE INTO goal_bots VALUES (?, ?)", (slug, agent_id))

    def _bots(self, slug: str) -> list[str]:
        with open_database(self.store.path) as db:
            rows = db.execute("SELECT agent_id FROM goal_bots WHERE slug = ?", (slug,)).fetchall()
        return [row[0] for row in rows]

    # Fehlt die Datei, etwa weil jemand sie von Hand gelöscht hat, zählt das Ziel nicht mehr.
    def _slugs(self, agent_id: str) -> list[str]:
        with open_database(self.store.path) as db:
            rows = db.execute("SELECT slug FROM goal_bots WHERE agent_id = ?", (agent_id,))
            slugs = [row[0] for row in rows.fetchall()]
        existing = [slug for slug in slugs if (self._folder(slug) / GOAL_FILE).is_file()]
        return sorted(existing, key=_numbered)


# „plan-10“ kommt nach „plan-2“.
def _numbered(slug: str) -> tuple[str, int]:
    """Sort by name, and numbered goals of the same name by their number."""
    match = re.fullmatch(r"(.+)-(\d+)", slug)
    return (match.group(1), int(match.group(2))) if match else (slug, 0)


# Namen, die schon passen, kommen zuerst dran. Sonst nähme „Plan.md“ dem Ziel „plan.md“ den Namen.
def _by_name(paths: Iterable[Path]) -> list[Path]:
    """Sort goal files by name, those that keep their name first."""
    return sorted(paths, key=lambda path: (not _SLUG.fullmatch(path.stem), path.name))


# Speichert ein Bot oder eine Person gerade, ist die Datei kurz leer.
def _has_text(path: Path) -> bool:
    return bool(path.read_text(encoding="utf-8").strip())


def _modified(path: Path) -> str:
    """Return the day a file was changed, for goals without a readable date."""
    return datetime.fromtimestamp(path.stat().st_mtime, tz=BERLIN).date().isoformat()
