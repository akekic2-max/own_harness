"""Daily time-triggered agent routines and the default Dreaming routine."""

import asyncio
import logging
import re
from collections.abc import Awaitable, Callable, Coroutine, Iterable, Mapping
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any, Protocol
from zoneinfo import ZoneInfo

from harness_api import dreaming
from harness_api import goals as goals_module
from harness_api.buffers import has_notes
from harness_api.config import DEFAULT_HEARTBEAT_TIME, Settings
from harness_api.goals import Goal
from harness_api.profiles import AgentProfile
from harness_api.store import Chat, Routine, Store
from harness_api.workspace import prepare_workspace

logger = logging.getLogger(__name__)

BERLIN = ZoneInfo("Europe/Berlin")
TIME_PATTERN = r"^([01]\d|2[0-3]):[0-5]\d$"
_TIME_RE = re.compile(TIME_PATTERN)
DREAMING_NAME = "Dreaming"
DREAMING_KIND = "dreaming"
CUSTOM_KIND = "custom"
HEARTBEAT_NAME = "Heartbeat"
HEARTBEAT_KIND = "heartbeat"
ROUTINE_TITLE_PREFIX = "Routine: "
DREAMING_PROMPT = (
    "Routine Dreaming: Nutze jetzt den Skill dreaming. Verdichte /memories/user/buffer.md in "
    "/memories/user/AGENTS.md, pflege jeden Projekt-Buffer unter /memories/user/projects/ in das "
    "passende Ziel unter /memories/user/goals/ ein und verschiebe Projektbezogenes aus AGENTS.md "
    "dorthin. "
    "Arbeite selbstständig ohne Rückfragen; es liest niemand mit."
)
HEARTBEAT_PROMPT_TEMPLATE = (
    "Heartbeat ({heute}): Treibe deine aktiven Ziele voran. Es liest gerade niemand mit; stelle "
    "keine Rückfragen im Chat. Für jedes Ziel mit status active in /memories/user/goals/: "
    "1) Erledige den Next step, wenn du ihn ohne die Person schaffst (interne Arbeit wie "
    "Recherche im Firmenwissen, Entwürfe, Pläne, Auswertungen). Lege Ergebnisse als Datei unter "
    "/entwuerfe/<name>.md ab (nicht unter /memories/), damit sie in deiner Bibliothek erscheinen, "
    "und nenne den Pfad. Versende, veröffentliche, buche oder ändere in dieser Phase nichts in "
    "verbundenen Apps. 2) Brauchst du eine Entscheidung, Freigabe oder "
    "Information der Person, erledige nichts Weiteres an diesem Ziel und setze Next step auf "
    "das, worauf du wartest. 3) Halte Erledigtes und Entscheidungen im Projekt-Buffer "
    "/memories/user/projects/<slug>.md fest. Aktualisiere Current state, Next step und updated "
    "in der Zieldatei; updated enthält nur das Datum ({heute}) ohne weiteren Text, das Format "
    "der Datei bleibt unverändert; status completed nur, wenn die Abschlusskriterien aus Desired "
    "outcome erfüllt sind. 4) Melde für jedes aktive Ziel genau einmal ziel_update mit dem, "
    "was du getan hast, "
    "dem aktuellen Stand und – falls nötig – was du von der Person brauchst. "
    "Schreibe so, dass die Person es auf einen Blick versteht, ohne den Chat zu kennen: "
    "Current state und 'stand' höchstens zwei kurze Sätze (was ist fertig, was fehlt noch), "
    "Next step ein kurzer Satz (wer tut als Nächstes was). 'getan' steht für die Person unter "
    "„Zuletzt erledigt“: höchstens drei einfache Sätze über das Ergebnis samt Dateipfad, nichts "
    "über die Pflege der Zieldatei. Dateipfade gehören nur in 'getan'. "
    "Sind Current state oder Next step in der Zieldatei länger, kürze sie jetzt, "
    "auch wenn sich sonst nichts geändert hat. "
    "'braucht_dich' nennt ausschließlich die offenen Entscheidungen oder Freigaben, "
    "jede in einer eigenen Zeile, die mit '- ' beginnt, ohne Einleitung und ohne Schlusssatz. "
    "5) Erst wenn alle Ziele gemeldet sind: Ist eine fertige Aktion in einer verbundenen App der "
    "nächste sinnvolle Schritt, rufe das Tool mit den endgültigen Angaben auf. Braucht sie eine "
    "Freigabe, wird sie automatisch angehalten, bis die Person entscheidet. "
    "Schließe mit einer kurzen Zusammenfassung für die Person."
)
# Zusatz für „Jetzt daran arbeiten“ und für Antworten: derselbe Auftrag, aber nur für ein Ziel.
SINGLE_GOAL_TEMPLATE = (
    "\n\nAusnahme für diesen Lauf: Bearbeite und melde nur das Ziel „{title}“ "
    "(/memories/user/goals/{slug}.md). Lass alle anderen Ziele unverändert."
)
ANSWER_TEMPLATE = (
    "\n\nDie Person hat deine Frage zum Ziel „{title}“ beantwortet. Arbeite damit weiter und "
    "frage nicht noch einmal danach. Halte die Entscheidung im Projekt-Buffer "
    "/memories/user/projects/{slug}.md fest.\nDeine Frage:\n{question}\nAntwort:\n{answer}"
)
APPROVAL_FIRST_MESSAGE = (
    "Entscheide zuerst über die offene Freigabe. Danach kann der Bot weiterarbeiten."
)
GOAL_WAIT_SECONDS = 1.0
DREAMING_DELETE_ERROR = "Die Dreaming-Routine kann nur deaktiviert werden."
HEARTBEAT_DELETE_ERROR = "Die Heartbeat-Routine kann nur deaktiviert werden."
EMPTY_BUFFER_MESSAGE = "Keine neuen Notizen – nichts zu verdichten."
NO_ACTIVE_GOALS_MESSAGE = "Keine aktiven Ziele."
WAITING_MESSAGE = "Wartet auf deine Freigabe."
MESSAGE_LIMIT = 300

# Runs one chat turn to completion and returns the stored answer and error text.
TurnRunner = Callable[[Chat, str, bool], Awaitable[tuple[str, str | None]]]


def today() -> str:
    """Return today's date in Europe/Berlin as an ISO date string."""
    return goals_module.today()


def heartbeat_prompt(day: str | None = None) -> str:
    """Return the fixed German heartbeat task for one day (default: today in Berlin)."""
    return HEARTBEAT_PROMPT_TEMPLATE.format(heute=day or today())


def ensure_default_routines(
    store: Store,
    agent_id: str,
    dreaming_time: str,
    heartbeat_time: str = DEFAULT_HEARTBEAT_TIME,
) -> Routine:
    """Ensure an agent has exactly one Dreaming and one Heartbeat routine; return Dreaming."""
    existing = store.list_routines(agent_id)
    dreaming = next((routine for routine in existing if routine.kind == DREAMING_KIND), None)
    if dreaming is None:
        dreaming = store.create_routine(
            agent_id,
            name=DREAMING_NAME,
            kind=DREAMING_KIND,
            prompt=DREAMING_PROMPT,
            time=dreaming_time,
            enabled=True,
        )
    heartbeat = next((routine for routine in existing if routine.kind == HEARTBEAT_KIND), None)
    if heartbeat is None:
        store.create_routine(
            agent_id,
            name=HEARTBEAT_NAME,
            kind=HEARTBEAT_KIND,
            prompt=heartbeat_prompt(),
            time=heartbeat_time,
            enabled=True,
        )
    return dreaming


# Der nächtliche Lauf kostet einen Modellaufruf und startet deshalb nur, wenn es etwas zu tun gibt.
# Ein geänderter Auftrag gilt auch für das vorhandene Gedächtnis: einmal neu sortieren.
def needs_dreaming(routine: Routine, workspace: Path) -> bool:
    """Return whether notes are new, the last run failed or the dreaming task itself changed."""
    return (
        has_notes(workspace) or routine.last_status == "error" or routine.prompt != DREAMING_PROMPT
    )


def _parse_time(value: str) -> tuple[int, int] | None:
    """Return hour and minute of a valid HH:MM time, or None."""
    match = _TIME_RE.fullmatch(value.strip())
    if match is None:
        return None
    hour, minute = value.strip().split(":")
    return int(hour), int(minute)


def _parse_datetime(value: str | None) -> datetime | None:
    """Parse an ISO timestamp; naive values are read as Europe/Berlin local time."""
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=BERLIN)


def _berlin(now: datetime) -> datetime:
    """Return a datetime in Europe/Berlin, treating naive values as local Berlin time."""
    return now.astimezone(BERLIN) if now.tzinfo else now.replace(tzinfo=BERLIN)


def is_due(routine: Routine, now: datetime) -> bool:
    """Return whether a routine is enabled and due at `now` without having run today."""
    local_now = _berlin(now)
    if not routine.enabled:
        return False
    parsed = _parse_time(routine.time)
    if parsed is None:
        return False
    hour, minute = parsed
    scheduled = local_now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if local_now < scheduled:
        return False
    today: date = local_now.date()
    last = _parse_datetime(routine.last_run_at)
    if last is None:
        # Never ran: only due once its time has passed after it was created, so a routine
        # created in the evening for 09:00 waits until the next morning.
        created = _parse_datetime(routine.created_at)
        return created is None or _berlin(created) < scheduled
    return _berlin(last).date() < today


def due_routines(routines: Iterable[Routine], now: datetime) -> list[Routine]:
    """Return the enabled routines that are due at `now`, in the order given."""
    return [routine for routine in routines if is_due(routine, now)]


class RoutineRunner:
    """Run routines, remember their results and tick due ones on a schedule."""

    def __init__(
        self,
        store: Store,
        settings: Settings,
        profiles: Mapping[str, AgentProfile],
        is_answering: Callable[[str], bool],
        execute_turn: TurnRunner,
        now: Callable[[], datetime] | None = None,
        is_resting: Callable[[str], bool] = lambda _: False,
    ) -> None:
        """Connect the runner to the store, profiles and turn executor.

        `is_answering` tells whether a bot answers in a chat right now, `is_resting` tells which
        bots must not start their scheduled runs.
        """
        self.is_resting = is_resting
        self.store = store
        self.settings = settings
        self.profiles = profiles
        self.is_answering = is_answering
        self.execute_turn = execute_turn
        self.now = now or (lambda: datetime.now(UTC))
        self.running: set[str] = set()
        self.goal_runs: set[tuple[str, str]] = set()
        self.goal_errors: dict[tuple[str, str], str] = {}
        self._tasks: set[asyncio.Task[Any]] = set()

    def _current_time(self) -> datetime:
        """Return the current time, always timezone-aware."""
        current = self.now()
        return current if current.tzinfo else current.replace(tzinfo=UTC)

    def reserve(self, routine_id: str) -> bool:
        """Mark a routine as running; return False when it already is."""
        if routine_id in self.running:
            return False
        self.running.add(routine_id)
        return True

    def start(self, routine: Routine) -> bool:
        """Start a routine as a background task; return False when it already runs."""
        if not self.reserve(routine.id):
            return False
        self._spawn(self.run_routine(routine, reserved=True))
        return True

    def _spawn(self, work: Coroutine[Any, Any, Any]) -> None:
        """Run work in the background and keep a reference until it is done."""
        task = asyncio.create_task(work)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    # Ein einzelnes Ziel sofort bearbeiten. Das läuft im selben Chat wie der tägliche Lauf, zählt
    # aber nicht als dieser: Der Lauf um 08:00 findet trotzdem statt.
    def start_goal(self, routine: Routine, workspace: Path, goal: Goal) -> bool:
        """Work on one goal in the background; return False when that already happens."""
        key = (routine.agent_id, goal.slug)
        if key in self.goal_runs:
            return False
        # The answer is read now: a daily run that is still going may report over it.
        message = (
            heartbeat_prompt()
            + SINGLE_GOAL_TEMPLATE.format(title=goal.title, slug=goal.slug)
            + self._answers(routine.agent_id, [goal])
        )
        self.goal_errors.pop(key, None)
        self.goal_runs.add(key)
        self._spawn(self._run_goal(routine, workspace, key, message))
        return True

    # Der tägliche Lauf und das Dreaming schreiben in alle Ziele des Bots.
    def writes_goal(self, agent_id: str, slug: str) -> bool:
        """Return whether a run that may write this goal is going on or waiting to start."""
        return (agent_id, slug) in self.goal_runs or any(
            routine.id in self.running or self._routine_busy(routine)
            for routine in self.store.list_routines(agent_id)
            if routine.kind in (HEARTBEAT_KIND, DREAMING_KIND)
        )

    async def _run_goal(
        self, routine: Routine, workspace: Path, key: tuple[str, str], message: str
    ) -> None:
        """Wait for the bot's current run, then work on one goal and remember a failure."""
        try:
            while self._routine_busy(routine) or not self.reserve(routine.id):
                await asyncio.sleep(GOAL_WAIT_SECONDS)
            try:
                error = await self._goal_turn(routine, workspace, message)
            finally:
                self.running.discard(routine.id)
        except Exception as failure:  # noqa: BLE001 - shown at the goal instead of raised
            logger.warning("Goal run %s failed", key, exc_info=True)
            error = str(failure).strip() or type(failure).__name__
        finally:
            self.goal_runs.discard(key)
        if error:
            self.goal_errors[key] = error[:MESSAGE_LIMIT]

    async def _goal_turn(self, routine: Routine, workspace: Path, message: str) -> str | None:
        """Run one goal turn in the heartbeat chat and return its error, if any."""
        current = self.store.get_routine(routine.id) or routine
        # Eine neue Nachricht würde offene Freigabe-Karten verwerfen, deshalb haben sie Vorrang.
        if current.chat_id and self._awaits_approval(current.chat_id):
            return APPROVAL_FIRST_MESSAGE
        _, error = await self._turn(self._routine_chat(current), workspace, message, True)
        return error

    def _routine_busy(self, routine: Routine) -> bool:
        """Return whether the routine's chat is answering right now."""
        current = self.store.get_routine(routine.id)
        return bool(current and current.chat_id and self.is_answering(current.chat_id))

    def _awaits_approval(self, chat_id: str) -> bool:
        """Return whether a chat has an undecided approval card."""
        return any(item["chat_id"] == chat_id for item in self.store.pending_approvals())

    # Antworten, zu denen der Bot noch nichts Neues gemeldet hat, stehen im nächsten Auftrag.
    def _answers(self, agent_id: str, goals: Iterable[Goal]) -> str:
        """Return the answers the bot has not worked with yet, as prompt text."""
        latest = self.store.latest_goal_updates()
        parts = []
        for goal in goals:
            update = latest.get((agent_id, goal.slug))
            if update is not None and update.answer:
                parts.append(
                    ANSWER_TEMPLATE.format(
                        title=goal.title,
                        slug=goal.slug,
                        question=update.needs_user,
                        answer=update.answer,
                    )
                )
        return "".join(parts)

    async def run_routine(self, routine: Routine, *, reserved: bool = False) -> Routine:
        """Run one routine, store its result and never raise to the scheduler."""
        if not reserved and not self.reserve(routine.id):
            return routine
        try:
            return await self._run(routine)
        except Exception as error:  # noqa: BLE001 - a routine must never break the scheduler
            logger.warning("Routine %s failed", routine.id, exc_info=True)
            text = str(error).strip() or type(error).__name__
            return self._record(routine, "error", text)
        finally:
            self.running.discard(routine.id)

    async def tick(self) -> list[Routine]:
        """Run every due routine once, one after another; failures never stop the tick."""
        try:
            routines = self.store.list_routines()
        except Exception:  # noqa: BLE001 - keep the scheduler alive
            logger.exception("Could not load routines")
            return []
        results: list[Routine] = []
        for routine in due_routines(routines, self._current_time()):
            current = self.store.get_routine(routine.id)
            if current is None or not is_due(current, self._current_time()):
                continue
            if self.is_resting(current.agent_id):
                continue
            try:
                results.append(await self.run_routine(current))
            except Exception:  # noqa: BLE001 - belt and braces around run_routine
                logger.exception("Routine %s crashed", routine.id)
        return results

    async def _run(self, routine: Routine) -> Routine:
        """Execute one routine through its own chat and record the outcome."""
        profile = self.profiles.get(routine.agent_id)
        if profile is None:
            return self._record(routine, "error", "Agent nicht gefunden")
        workspace = prepare_workspace(self.settings.data_dir, profile)
        if routine.kind == HEARTBEAT_KIND:
            goals = goals_module.list_goals(workspace)
            active = [goal for goal in goals if goal.status == "active"]
            if not active:
                return self._record(routine, "skipped", NO_ACTIVE_GOALS_MESSAGE)
            message = heartbeat_prompt()
            if message != routine.prompt:
                updated = self.store.update_routine(routine.id, prompt=message)
                if updated is not None:
                    routine = updated
            message += self._answers(routine.agent_id, active)
        else:
            if routine.kind == DREAMING_KIND and not needs_dreaming(routine, workspace):
                return self._record(routine, "skipped", EMPTY_BUFFER_MESSAGE)
            message = DREAMING_PROMPT if routine.kind == DREAMING_KIND else routine.prompt
        chat = self._routine_chat(routine)
        if self.is_answering(chat.id):
            return routine
        if routine.kind != HEARTBEAT_KIND:
            self.store.reset_thread(chat.id, force=True)
            # Neu laden, sonst liefe die Routine im alten Thread und ihre Freigabe-Karte
            # gehörte zu einer anderen als der im Chat gespeicherten.
            chat = self.store.get_chat(chat.id) or chat
        entries = dreaming.entries(workspace)
        answer, error = await self._turn(chat, workspace, message, routine.kind == HEARTBEAT_KIND)
        if routine.kind == DREAMING_KIND:
            error = await self._finish_dreaming(chat, workspace, entries, error)
        if error:
            return self._record(routine, "error", error)
        if message != routine.prompt and routine.kind == DREAMING_KIND:
            self.store.update_routine(routine.id, prompt=message)
        if self._awaits_approval(chat.id):
            return self._record(routine, "ok", WAITING_MESSAGE)
        return self._record(routine, "ok", answer)

    # Das Modell übersieht gelegentlich einen Eintrag oder lässt Projektbezogenes in AGENTS.md. Es
    # bekommt beides einmal zurück; was es dann bewusst weglässt, bleibt im Archiv nachlesbar.
    async def _finish_dreaming(
        self, chat: Chat, workspace: Path, before: list[str], error: str | None
    ) -> str | None:
        """Let the bot correct its run once, then archive what is missing and empty the buffers."""
        lost = dreaming.missing(before, dreaming.kept_texts(workspace))
        message = dreaming.follow_up(lost, dreaming.project_mentions(workspace))
        remembered = [*before, *dreaming.entries(workspace)]
        if message and not error:
            current = self.store.get_chat(chat.id) or chat
            _, error = await self._turn(current, workspace, message, False)
        kept = dreaming.kept_texts(workspace)
        # Nach einem Fehler bleiben die Buffer stehen und kommen beim nächsten Lauf wieder dran.
        if error:
            kept += dreaming.entries(workspace)
        dropped = dreaming.missing(remembered, kept)
        if dropped:
            dreaming.archive(workspace, list(dict.fromkeys(dropped)), today())
        if not error:
            dreaming.clear_goal_buffers(workspace, before, today())
        return error

    async def _turn(
        self, chat: Chat, workspace: Path, message: str, heartbeat: bool
    ) -> tuple[str, str | None]:
        """Send one task to the bot and return its answer and error text."""
        self.store.add_message(chat.id, "user", message)
        answer, error = await self.execute_turn(chat, message, heartbeat)
        if heartbeat:
            # Keep goal files in the spec format even if the model added notes to a date.
            goals_module.normalize_goal_files(workspace)
        return answer, error

    def _routine_chat(self, routine: Routine) -> Chat:
        """Return the routine's own chat, creating it again when it is missing."""
        chat = self.store.get_chat(routine.chat_id) if routine.chat_id else None
        if chat is None or chat.agent_id != routine.agent_id:
            chat = self.store.create_chat(routine.agent_id)
            self.store.rename_chat(chat.id, f"{ROUTINE_TITLE_PREFIX}{routine.name}")
            self.store.set_routine_chat(routine.id, chat.id)
        return chat

    def _record(self, routine: Routine, status: str, message: str | None) -> Routine:
        """Store the run time, status and truncated message, returning the updated routine."""
        text = (message or "").strip()[:MESSAGE_LIMIT]
        run_at = self._current_time().astimezone(UTC).isoformat()
        self.store.set_routine_result(routine.id, run_at=run_at, status=status, message=text)
        updated = self.store.get_routine(routine.id)
        return updated if updated is not None else routine


class SchedulerWorker(Protocol):
    """Anything the scheduler ticks besides routines, e.g. the curator."""

    async def tick(self) -> object:
        """Run whatever is due now."""
        ...


async def run_scheduler(
    runner: RoutineRunner, interval: float, curator: SchedulerWorker | None = None
) -> None:
    """Tick routines and the curator immediately, then every `interval` seconds until cancelled."""
    while True:
        try:
            await runner.tick()
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 - the scheduler loop must keep running
            logger.exception("Routine scheduler tick failed")
        if curator is not None:
            try:
                await curator.tick()
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - the scheduler loop must keep running
                logger.exception("Curator scheduler tick failed")
        await asyncio.sleep(interval)
