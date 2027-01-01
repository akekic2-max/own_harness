"""All goals of the company: where they are stored and which bots work on them.

This is the only module that knows where they are. Everyone else asks `GoalBook` and gets `Goal`
objects. Its parts `teams`, `schedule` and `measures` may be used directly; they know no files.

Each goal has a folder `<data_dir>/ziele/<slug>/` with the file `ziel.md` and the shared results in
`ergebnisse/`. It belongs to no bot; `teams` says who works on it. A bot sees the folders of its
own goals under `/ziele/<slug>/` (see `folders`) and edits the files there itself.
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
from harness_api.goal_measure import GoalMeasures
from harness_api.goal_schedule import GoalSchedule
from harness_api.goal_team import YES, GoalBot, GoalTeams, Origin
from harness_api.goals import GOAL_FILE, RESULTS, Goal, GoalCreate, GoalUpdate
from harness_api.store import Store

_SLUG = re.compile(r"[a-z0-9_-]+")


class GoalBook:
    """Read, create, change and delete goals; a bot only ever gets the goals it works on."""

    def __init__(
        self,
        data_dir: Path,
        store: Store,
        is_working: Callable[[str], bool],
        origin: Callable[[str], Origin] = lambda _: Origin(),
        is_off: Callable[[str], bool] = lambda _: False,
    ) -> None:
        """Use the data folder; `is_working` tells whether a bot is in the middle of a turn.

        `origin` says who stands behind a goal the bot wrote itself, `is_off` whether a bot does not
        work by itself at the moment.
        """
        self.data_dir = data_dir
        self.store = store
        self.is_working = is_working
        self.origin = origin
        self.teams = GoalTeams(store.path, is_off)
        self.schedule = GoalSchedule(store.path)
        self.measures = GoalMeasures(store.path)
        # Mehrere Anfragen der Oberfläche laufen gleichzeitig. Ohne Sperre könnten zwei davon
        # dieselbe Datei umziehen oder denselben Namen vergeben.
        self._lock = RLock()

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

    def find(self, slug: str) -> Goal | None:
        """Return any goal of the company, or None when there is none with this name."""
        with self._lock:
            known = _SLUG.fullmatch(slug) and (self._folder(slug) / GOAL_FILE).is_file()
            return self._read(slug) if known else None

    def all(self, agent_ids: Iterable[str]) -> list[Goal]:
        """Return every goal of the company once; first take in new goal files of these bots."""
        with self._lock:
            for agent_id in agent_ids:
                self._collect(agent_id)
            paths = (self.data_dir / "ziele").glob(f"*/{GOAL_FILE}")
            return [self._read(path.parent.name) for path in sorted(paths)]

    def open_for_work(self, agent_id: str) -> list[Goal]:
        """Return the goals a bot may work on by itself: active and started."""
        return [
            goal
            for goal in self.of(agent_id)
            if goal.status == "active" and self.teams.is_started(goal.slug)
        ]

    def led_by(self, agent_id: str) -> list[Goal]:
        """Return the goals whose file this bot keeps up to date."""
        return [goal for goal in self.of(agent_id) if self.leads(agent_id, goal.slug)]

    def led_slugs(self, agent_id: str) -> frozenset[str]:
        """Return the names of the goals this bot coordinates."""
        return frozenset(goal.slug for goal in self.led_by(agent_id))

    def partners(self, agent_id: str) -> set[str]:
        """Return the bots that work on the same open goals."""
        return {
            bot.agent_id
            for goal in self.open_for_work(agent_id)
            for bot in self.teams.bots(goal.slug)
            if bot.consent == YES and bot.agent_id != agent_id
        }

    def leads(self, agent_id: str, slug: str) -> bool:
        """Return whether this bot coordinates the goal and so writes its file."""
        bot = self.teams.bot(slug, agent_id)
        return bot is not None and bot.leads

    def results(self, slug: str) -> list[str]:
        """Return the names of the shared results of a goal, newest first."""
        files = [path for path in (self._folder(slug) / RESULTS).glob("*") if path.is_file()]
        files.sort(key=lambda path: path.stat().st_mtime, reverse=True)
        return [path.name for path in files if not path.name.startswith(".")]

    # Der Name kommt aus dem Browser. Er zählt nur, wenn er genau so in der Liste steht. So lässt
    # sich über „..“ nichts anderes öffnen.
    def result_file(self, slug: str, name: str) -> Path | None:
        """Return one shared result, or None when the goal has none with this name."""
        if self.find(slug) is None or name not in self.results(slug):
            return None
        return self._folder(slug) / RESULTS / name

    def folders(self, agent_id: str) -> dict[str, Path]:
        """Return the real folder of each goal of a bot, by slug, for the bot's file tools."""
        found = {goal.slug: self._folder(goal.slug) for goal in self.of(agent_id)}
        for folder in found.values():
            (folder / RESULTS).mkdir(exist_ok=True)
        return found

    # --- Ändern ---

    def create(
        self,
        agent_id: str,
        wanted: GoalCreate,
        *,
        proposed_by: str | None = None,
        consent: str = YES,
    ) -> Goal:
        """Create a goal for this bot; with `proposed_by` it waits until somebody starts it."""
        with self._lock:
            goal = goal_format.new_goal(
                self._free_slug(goal_format.slugify(wanted.title)), **wanted.model_dump()
            )
            self._write(goal)
            self._join(goal.slug, agent_id, Origin(proposed_by, consent))
            return goal

    def change(self, slug: str, changes: GoalUpdate) -> Goal | None:
        """Change the given fields; return None when there is no such goal."""
        with self._lock:
            current = self.find(slug)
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
            for bot in self.teams.bots(slug):
                delete_project_buffer(self._workspace(bot.agent_id), slug)
            self.store.delete_goal_updates(slug)
            for part in (self.teams, self.schedule, self.measures):
                part.forget(slug)
            shutil.rmtree(self._folder(slug), ignore_errors=True)

    def forget_bot(self, agent_id: str) -> None:
        """Take a deleted bot off its goals; goals nobody else works on are deleted."""
        with self._lock:
            for goal in self.all([]):
                bots = [bot.agent_id for bot in self.teams.bots(goal.slug)]
                if bots == [agent_id]:
                    self.delete(goal.slug)
                elif agent_id in bots:
                    self.teams.remove_bot(goal.slug, agent_id)
            self.schedule.forget_bot(agent_id)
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
        self._keep(agent_id, path)
        self._move_in(slug, path)
        self.teams.set_bots(slug, [GoalBot(agent_id, leads=True)])

    # Kennt der Bot schon ein Ziel mit diesem Namen, meint er dasselbe und die neue Fassung gilt.
    def _adopt_new(self, agent_id: str, name: str, path: Path) -> None:
        """Take over a goal the bot has just written in its own folder."""
        if not _has_text(path):
            return
        slug = name
        known = name in self._slugs(agent_id) or self.teams.is_draft_of(name, agent_id)
        if not known:
            slug = self._slug_for(agent_id, name)
            self._rename_belongings(agent_id, name, slug)
            self._join(slug, agent_id, self.origin(agent_id))
        elif not self.leads(agent_id, slug):
            # Die Zieldatei schreibt nur, wer koordiniert. Die Fassung eines anderen Bots wird
            # aufgehoben, ersetzt den gemeinsamen Stand aber nicht.
            self._keep(agent_id, path)
            path.unlink()
            return
        self._move_in(slug, path)

    # Die Sicherung liegt außerhalb der Reichweite des Bots.
    def _keep(self, agent_id: str, path: Path) -> None:
        """Copy a goal file to the backups."""
        kept = self._old_goals(agent_id) / path.name
        kept.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, kept)

    # Die Datei zieht unverändert um. Stimmt ihr Format nicht, berichtigt das wie immer `_read`.
    def _move_in(self, slug: str, path: Path) -> None:
        self._folder(slug).mkdir(parents=True, exist_ok=True)
        path.replace(self._folder(slug) / GOAL_FILE)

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
        bots = self.teams.bots(slug)
        if repairable and not any(self.is_working(bot.agent_id) for bot in bots):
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

    # Ein neues Ziel hat zuerst nur diesen Bot. Alte Ziele laufen hier nicht durch, denn an ihnen
    # wurde schon gearbeitet und niemand muss sie noch einmal starten.
    def _join(self, slug: str, agent_id: str, origin: Origin) -> None:
        """Make this bot the first on a new goal, and propose it when somebody must start it."""
        self.teams.set_bots(slug, [GoalBot(agent_id, leads=True, consent=origin.consent)])
        if origin.proposed_by is not None:
            self.teams.propose(slug, origin.proposed_by)

    # Fehlt die Datei, etwa weil jemand sie von Hand gelöscht hat, zählt das Ziel nicht mehr.
    def _slugs(self, agent_id: str) -> list[str]:
        slugs = self.teams.slugs(agent_id)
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
