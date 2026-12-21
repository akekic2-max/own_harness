"""Daily time-triggered agent routines and the default Dreaming routine."""

import asyncio
import logging
import re
from collections.abc import Awaitable, Callable, Iterable, Mapping
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Protocol
from zoneinfo import ZoneInfo

from harness_api.config import Settings
from harness_api.profiles import AgentProfile
from harness_api.store import Chat, Routine, Store
from harness_api.workspace import buffer_path, prepare_workspace

logger = logging.getLogger(__name__)

BERLIN = ZoneInfo("Europe/Berlin")
TIME_PATTERN = r"^([01]\d|2[0-3]):[0-5]\d$"
_TIME_RE = re.compile(TIME_PATTERN)
DREAMING_NAME = "Dreaming"
DREAMING_KIND = "dreaming"
CUSTOM_KIND = "custom"
DREAMING_PROMPT = (
    "Routine Dreaming: Nutze jetzt den Skill dreaming und verdichte /memories/user/buffer.md "
    "in /memories/user/AGENTS.md. Arbeite selbstständig ohne Rückfragen; es liest niemand mit."
)
DREAMING_DELETE_ERROR = "Die Dreaming-Routine kann nur deaktiviert werden."
EMPTY_BUFFER_MESSAGE = "Buffer leer – nichts zu verdichten."
MESSAGE_LIMIT = 300
BUFFER_HEADER_LINE = "# Memory Buffer"
BUFFER_DATE_PREFIX = "Zuletzt verdichtet:"

# Runs one chat turn to completion and returns the stored answer and error text.
TurnRunner = Callable[[Chat, str], Awaitable[tuple[str, str | None]]]


def ensure_default_routines(store: Store, agent_id: str, dreaming_time: str) -> Routine:
    """Ensure an agent has exactly one Dreaming routine and return it."""
    existing = next(
        (routine for routine in store.list_routines(agent_id) if routine.kind == DREAMING_KIND),
        None,
    )
    if existing is not None:
        return existing
    return store.create_routine(
        agent_id,
        name=DREAMING_NAME,
        kind=DREAMING_KIND,
        prompt=DREAMING_PROMPT,
        time=dreaming_time,
        enabled=True,
    )


def buffer_empty(workspace: Path) -> bool:
    """Return whether a bot's memory buffer holds only its header and optional date line."""
    path = buffer_path(workspace)
    if not path.is_file():
        return True
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line == BUFFER_HEADER_LINE or line.startswith(BUFFER_DATE_PREFIX):
            continue
        return False
    return True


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
        busy: set[str],
        execute_turn: TurnRunner,
        now: Callable[[], datetime] | None = None,
    ) -> None:
        """Connect the runner to the store, profiles, busy chats and turn executor."""
        self.store = store
        self.settings = settings
        self.profiles = profiles
        self.busy = busy
        self.execute_turn = execute_turn
        self.now = now or (lambda: datetime.now(UTC))
        self.running: set[str] = set()
        self._tasks: set[asyncio.Task[Routine]] = set()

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
        task = asyncio.create_task(self.run_routine(routine, reserved=True))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return True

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
        if routine.kind == DREAMING_KIND and buffer_empty(workspace):
            return self._record(routine, "skipped", EMPTY_BUFFER_MESSAGE)
        chat = self._routine_chat(routine)
        if chat.id in self.busy:
            return routine
        self.store.reset_session(chat.id, force=True)
        self.store.add_message(chat.id, "user", routine.prompt)
        answer, error = await self.execute_turn(chat, routine.prompt)
        if error:
            return self._record(routine, "error", error)
        return self._record(routine, "ok", answer)

    def _routine_chat(self, routine: Routine) -> Chat:
        """Return the routine's own chat, creating it again when it is missing."""
        chat = self.store.get_chat(routine.chat_id) if routine.chat_id else None
        if chat is None or chat.agent_id != routine.agent_id:
            chat = self.store.create_chat(routine.agent_id)
            self.store.rename_chat(chat.id, f"Routine: {routine.name}")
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
