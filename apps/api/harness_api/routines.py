"""Routines: a stored task that goes to a bot every day at a fixed time."""

import asyncio
import logging
from collections.abc import Awaitable, Callable, Coroutine, Iterable, Mapping
from datetime import UTC, date, datetime
from typing import Any, Protocol

from harness_api.berlin_time import BERLIN, parse_time, to_berlin
from harness_api.config import Settings
from harness_api.profiles import AgentProfile
from harness_api.routine_task import Ask, NothingToDoError, RoutineTask
from harness_api.store import Chat, Routine, Store
from harness_api.workspace import prepare_workspace

logger = logging.getLogger(__name__)

CUSTOM_KIND = "custom"
ROUTINE_TITLE_PREFIX = "Routine: "
WAITING_MESSAGE = "Wartet auf deine Freigabe."
MESSAGE_LIMIT = 300

# Runs one chat turn to completion and returns the stored answer and error text.
TurnRunner = Callable[[Chat, str, bool], Awaitable[tuple[str, str | None]]]


def _parse_datetime(value: str | None) -> datetime | None:
    """Parse an ISO timestamp; naive values are read as Europe/Berlin local time."""
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=BERLIN)


def is_due(routine: Routine, now: datetime) -> bool:
    """Return whether a routine is enabled and due at `now` without having run today."""
    local_now = to_berlin(now)
    if not routine.enabled:
        return False
    parsed = parse_time(routine.time)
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
        return created is None or to_berlin(created) < scheduled
    return to_berlin(last).date() < today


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
        tasks: Mapping[str, RoutineTask],
        now: Callable[[], datetime] | None = None,
        is_resting: Callable[[str], bool] = lambda _: False,
    ) -> None:
        """Connect the runner to the store, profiles and turn executor.

        `is_answering` tells whether a bot answers in a chat right now, `is_resting` tells which
        bots must not start their scheduled runs. `tasks` holds the special tasks by routine kind;
        any other routine hands its own text to the bot.
        """
        self.tasks = tasks
        self.is_resting = is_resting
        self.store = store
        self.settings = settings
        self.profiles = profiles
        self.is_answering = is_answering
        self.execute_turn = execute_turn
        self.now = now or (lambda: datetime.now(UTC))
        self.running: set[str] = set()
        self._background: set[asyncio.Task[Any]] = set()

    def _current_time(self) -> datetime:
        """Return the current time, always timezone-aware."""
        current = self.now()
        return current if current.tzinfo else current.replace(tzinfo=UTC)

    # Im Chat einer Routine darf immer nur ein Lauf arbeiten, sonst kämen sich zwei in die Quere.
    def is_running(self, routine: Routine) -> bool:
        """Return whether the routine runs or its chat is answering right now."""
        current = self.store.get_routine(routine.id)
        answering = current and current.chat_id and self.is_answering(current.chat_id)
        return routine.id in self.running or bool(answering)

    def reserve(self, routine_id: str) -> bool:
        """Mark a routine as running; return False when it already is."""
        if routine_id in self.running:
            return False
        self.running.add(routine_id)
        return True

    def release(self, routine_id: str) -> None:
        """Allow the next run of a routine."""
        self.running.discard(routine_id)

    def start(self, routine: Routine) -> bool:
        """Start a routine as a background task; return False when it already runs."""
        if not self.reserve(routine.id):
            return False
        self.spawn(self.run_routine(routine, reserved=True))
        return True

    def spawn(self, work: Coroutine[Any, Any, Any]) -> None:
        """Run work in the background and keep a reference until it is done."""
        task = asyncio.create_task(work)
        self._background.add(task)
        task.add_done_callback(self._background.discard)

    def awaits_approval(self, chat_id: str) -> bool:
        """Return whether a chat has an undecided approval card."""
        return any(item["chat_id"] == chat_id for item in self.store.pending_approvals())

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
            self.release(routine.id)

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
        task = self.tasks.get(routine.kind) or RoutineTask()
        try:
            message = task.message(routine, workspace)
        except NothingToDoError as reason:
            return self._record(routine, "skipped", str(reason))
        chat = self.routine_chat(routine)
        if self.is_answering(chat.id):
            return routine
        if task.fresh_thread:
            self.store.reset_thread(chat.id, force=True)
        answer, error = await task.run(routine, workspace, message, self.ask_in(chat, task))
        if error:
            return self._record(routine, "error", error)
        if self.awaits_approval(chat.id):
            return self._record(routine, "ok", WAITING_MESSAGE)
        return self._record(routine, "ok", answer)

    def ask_in(self, chat: Chat, task: RoutineTask) -> Ask:
        """Return how a task talks to the bot in this chat."""

        # Den Chat jedes Mal neu laden, sonst liefe die Nachricht im alten Thread und eine
        # Freigabe-Karte gehörte zu einem anderen als dem im Chat gespeicherten.
        async def ask(message: str) -> tuple[str, str | None]:
            self.store.add_message(chat.id, "user", message)
            current = self.store.get_chat(chat.id) or chat
            return await self.execute_turn(current, message, task.reports_goals)

        return ask

    def routine_chat(self, routine: Routine) -> Chat:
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
