"""The curator: a scheduled system agent that maintains company knowledge and rules.

Bots report gaps and errors with `wissen_melden`; the curator reviews the open reports and
all chats since its last successful run, updates `/wissen/fachwissen/` and
`/wissen/organization_memory.md` without asking, and records every file change so it can be
reverted individually. Documents and the brand profile stay untouched.
"""

import asyncio
import logging
import re
import shutil
import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from deepagents import FilesystemPermission, create_deep_agent
from deepagents.backends import CompositeBackend, FilesystemBackend
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, HumanMessage
from langchain_core.tools import BaseTool, StructuredTool
from pydantic import BaseModel, Field

from harness_api.chat_models import chat_model, default_model
from harness_api.config import DEFAULT_CURATOR_TIME, Settings
from harness_api.knowledge import ensure_knowledge, ensure_rules
from harness_api.model_access import ModelRef
from harness_api.routines import ROUTINE_TITLE_PREFIX
from harness_api.store import (
    CuratorRun,
    KnowledgeChange,
    KnowledgeFlag,
    Store,
)

logger = logging.getLogger(__name__)

BERLIN = ZoneInfo("Europe/Berlin")
TIME_PATTERN = r"^([01]\d|2[0-3]):[0-5]\d$"
_TIME_RE = re.compile(TIME_PATTERN)

CURATOR_TIME_KEY = "curator_time"
CURATOR_ENABLED_KEY = "curator_enabled"
CURATOR_CONFIGURED_KEY = "curator_configured_at"
CURATOR_SUBDIR = "curator"
PROTOCOL_NAME = "protokoll.md"
EINGANG_SUBDIR = "eingang"
MELDUNGEN_NAME = "meldungen.md"
CHATS_NAME = "chats.md"
FACHWISSEN_SUBDIR = "fachwissen"
INSTRUCTIONS_FILE = Path(__file__).parent / "curator" / "instructions.md"

MESSAGE_LIMIT = 3000
TRANSCRIPT_LIMIT = 200_000
SUMMARY_LIMIT = 1000
EMPTY_SUMMARY = "Nichts Neues – kein Lauf nötig."
NO_REASON = "ohne Angabe"
CHANGED_MESSAGE = "Die Datei wurde seitdem geändert."
REVERTED_MESSAGE = "Die Änderung wurde bereits rückgängig gemacht."
NOT_FOUND_MESSAGE = "Änderung nicht gefunden"

FLAG_STATUSES = ("erledigt", "verworfen")
CLOSE_TOOL_NAME = "meldung_abschliessen"
CURATOR_PROMPT = (
    "Bitte pflege jetzt das Firmenwissen anhand von /eingang/meldungen.md und "
    "/eingang/chats.md. Halte dich an deine Anweisungen und schließe jede offene Meldung mit "
    "meldung_abschliessen ab."
)

EMPTY_FLAGS_TEXT = "# Offene Meldungen\n\nKeine offenen Meldungen.\n"
EMPTY_CHATS_TEXT = "# Gespräche seit letztem erfolgreichen Lauf\n\nKeine neuen Gespräche.\n"
CHATS_INTRO = "# Gespräche seit letztem erfolgreichen Lauf\n\n"

ModelFactory = Callable[[str, str, str | None], BaseChatModel]
AgentName = Callable[[str], str]


@dataclass(frozen=True)
class CuratorSettings:
    """The stored curator schedule: daily time and whether it is enabled."""

    time: str
    enabled: bool


@dataclass(frozen=True)
class DetectedChange:
    """One file change between two knowledge snapshots."""

    path: str
    action: str
    reason: str
    source: str
    before: str | None
    after: str | None


@dataclass(frozen=True)
class _TranscriptItem:
    """One rendered chat message used to assemble `/eingang/chats.md`."""

    when: datetime
    chat_key: str
    header: str
    block: str


class RevertError(ValueError):
    """A user-facing problem while reverting a knowledge change."""

    def __init__(self, message: str, status_code: int = 409) -> None:
        """Store the German message and the HTTP status the API should return."""
        super().__init__(message)
        self.status_code = status_code


def _berlin(now: datetime) -> datetime:
    """Return a datetime in Europe/Berlin, treating naive values as local Berlin time."""
    return now.astimezone(BERLIN) if now.tzinfo else now.replace(tzinfo=BERLIN)


def _iso_utc(value: datetime) -> str:
    """Return a datetime as an aware UTC ISO string, treating naive values as UTC."""
    aware = value if value.tzinfo else value.replace(tzinfo=UTC)
    return aware.astimezone(UTC).isoformat()


def _parse_time(value: str) -> tuple[int, int] | None:
    """Return hour and minute of a valid HH:MM time, or None."""
    match = _TIME_RE.fullmatch(value.strip())
    if match is None:
        return None
    hour, minute = value.strip().split(":")
    return int(hour), int(minute)


def _parse_datetime(value: str | None) -> datetime | None:
    """Parse an ISO timestamp; naive values are read as UTC."""
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


def curator_settings(store: Store, default_time: str = DEFAULT_CURATOR_TIME) -> CuratorSettings:
    """Return the stored curator time and enabled flag, falling back to the default time."""
    raw_time = store.get_setting(CURATOR_TIME_KEY) or default_time
    time_value = raw_time.strip() if _parse_time(raw_time) else DEFAULT_CURATOR_TIME
    raw_enabled = store.get_setting(CURATOR_ENABLED_KEY)
    enabled = (
        True
        if raw_enabled is None
        else raw_enabled.strip().lower()
        not in (
            "0",
            "false",
            "off",
            "no",
        )
    )
    return CuratorSettings(time=time_value, enabled=enabled)


def ensure_curator_settings(
    store: Store,
    default_time: str = DEFAULT_CURATOR_TIME,
    *,
    now: datetime | None = None,
) -> CuratorSettings:
    """Create missing curator settings; the creation time anchors the first due check."""
    if store.get_setting(CURATOR_TIME_KEY) is None:
        store.set_setting(
            CURATOR_TIME_KEY, default_time if _parse_time(default_time) else DEFAULT_CURATOR_TIME
        )
    if store.get_setting(CURATOR_ENABLED_KEY) is None:
        store.set_setting(CURATOR_ENABLED_KEY, "1")
    if store.get_setting(CURATOR_CONFIGURED_KEY) is None:
        store.set_setting(CURATOR_CONFIGURED_KEY, _iso_utc(now or datetime.now(UTC)))
    return curator_settings(store, default_time)


def save_curator_settings(
    store: Store,
    default_time: str = DEFAULT_CURATOR_TIME,
    *,
    time: str | None = None,
    enabled: bool | None = None,
    now: datetime | None = None,
) -> CuratorSettings:
    """Update the curator schedule; a real change restarts the non-retroactive due anchor."""
    current = curator_settings(store, default_time)
    changed = False
    if time is not None and time != current.time:
        store.set_setting(CURATOR_TIME_KEY, time)
        changed = True
    if enabled is not None and enabled != current.enabled:
        store.set_setting(CURATOR_ENABLED_KEY, "1" if enabled else "0")
        changed = True
    if changed:
        store.set_setting(CURATOR_CONFIGURED_KEY, _iso_utc(now or datetime.now(UTC)))
    return curator_settings(store, default_time)


def curator_due(
    now: datetime,
    *,
    enabled: bool,
    time: str,
    last_started_at: str | None,
    configured_at: str | None,
) -> bool:
    """Return whether the curator is due at `now` without having started today yet.

    Like routines, a newly configured curator never fires retroactively: when it never ran
    and was configured after today's scheduled time, it waits until the next day.
    """
    local_now = _berlin(now)
    if not enabled:
        return False
    parsed = _parse_time(time)
    if parsed is None:
        return False
    hour, minute = parsed
    scheduled = local_now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if local_now < scheduled:
        return False
    last = _parse_datetime(last_started_at)
    if last is None:
        configured = _parse_datetime(configured_at)
        return configured is None or _berlin(configured) < scheduled
    return _berlin(last).date() < local_now.date()


def curator_dir(data_dir: Path) -> Path:
    """Return the curator's own workspace folder."""
    return data_dir / CURATOR_SUBDIR


def eingang_dir(data_dir: Path) -> Path:
    """Return the folder prepared as read-only `/eingang/` for a curator run."""
    return curator_dir(data_dir) / EINGANG_SUBDIR


def ensure_curator_workspace(data_dir: Path) -> Path:
    """Create the curator workspace, its input folder and the knowledge folders."""
    ensure_knowledge(data_dir)
    workspace = curator_dir(data_dir)
    (workspace / EINGANG_SUBDIR).mkdir(parents=True, exist_ok=True)
    (data_dir / "wissen" / FACHWISSEN_SUBDIR).mkdir(parents=True, exist_ok=True)
    return workspace


def protocol_path(data_dir: Path) -> Path:
    """Return the curator's change protocol file inside its workspace."""
    return curator_dir(data_dir) / PROTOCOL_NAME


def clear_protocol(data_dir: Path) -> None:
    """Empty `/protokoll.md` before a curator run so only this run's lines remain."""
    ensure_curator_workspace(data_dir)
    protocol_path(data_dir).write_text("", encoding="utf-8", newline="\n")


def read_protocol(data_dir: Path) -> str:
    """Return the curator's protocol text, or an empty string when it is missing."""
    path = protocol_path(data_dir)
    return path.read_text(encoding="utf-8") if path.is_file() else ""


def load_instructions() -> str:
    """Return the curator's central system instructions."""
    return INSTRUCTIONS_FILE.read_text(encoding="utf-8")


def curator_permissions() -> list[FilesystemPermission]:
    """Allow writes only to rules, fachwissen and the protocol; deny everything else."""
    return [
        FilesystemPermission(
            operations=["write"],
            paths=[
                "/wissen/organization_memory.md",
                "/wissen/fachwissen/**",
                "/protokoll.md",
            ],
            mode="allow",
        ),
        FilesystemPermission(
            operations=["write"],
            paths=[
                "/wissen/dokumente/**",
                "/wissen/markenprofil.*",
                "/wissen/index.json",
                "/wissen/**",
                "/eingang/**",
                "/**",
            ],
            mode="deny",
        ),
    ]


def curator_backend(data_dir: Path) -> CompositeBackend:
    """Route `/wissen/` and read-only `/eingang/` and keep the workspace as default."""
    workspace = ensure_curator_workspace(data_dir)
    return CompositeBackend(
        default=FilesystemBackend(root_dir=workspace, virtual_mode=True),
        routes={
            "/wissen/": FilesystemBackend(root_dir=data_dir / "wissen", virtual_mode=True),
            "/eingang/": FilesystemBackend(root_dir=eingang_dir(data_dir), virtual_mode=True),
        },
    )


class CloseFlagArgs(BaseModel):
    """Arguments of the meldung_abschliessen tool."""

    id: int = Field(description="Nummer der Meldung, z. B. 3.")
    status: str = Field(description="erledigt oder verworfen.")
    notiz: str = Field(default="", description="Kurze Begründung oder offene Frage zur Meldung.")


def build_close_flag_tool(store: Store) -> BaseTool:
    """Create the curator-only tool that closes one knowledge flag."""

    def meldung_abschliessen(id: int, status: str, notiz: str = "") -> str:
        """Close a knowledge flag as erledigt or verworfen with a short note."""
        cleaned = status.strip().lower()
        if cleaned not in FLAG_STATUSES:
            return "Meldung nicht abgeschlossen: Der Status muss erledigt oder verworfen sein."
        flag = store.get_flag(id)
        if flag is None:
            return f"Meldung #{id} nicht gefunden."
        if flag.status != "offen":
            return f"Meldung #{id} ist bereits abgeschlossen."
        store.set_flag_status(id, cleaned, note=notiz.strip() or None)
        return f"Meldung #{id} als {cleaned} abgeschlossen."

    args_schema: Any = CloseFlagArgs
    return StructuredTool.from_function(
        func=meldung_abschliessen,
        name=CLOSE_TOOL_NAME,
        description=(
            "Schließe eine offene Wissensmeldung ab. 'id' ist die Nummer aus /eingang/"
            "meldungen.md, 'status' ist erledigt oder verworfen, 'notiz' eine kurze Begründung "
            "oder die offene Frage, falls etwas unklar bleibt."
        ),
        args_schema=args_schema,
    )


def snapshot_knowledge(data_dir: Path) -> dict[str, str]:
    """Return the contents of organization_memory.md and fachwissen/**/*.md by relative path."""
    base = data_dir / "wissen"
    snapshot: dict[str, str] = {}
    rules = ensure_rules(data_dir) if base.is_dir() else None
    if rules is not None and rules.is_file():
        snapshot[rules.relative_to(base).as_posix()] = rules.read_text(encoding="utf-8")
    folder = base / FACHWISSEN_SUBDIR
    if folder.is_dir():
        for path in sorted(folder.rglob("*.md")):
            if path.is_file():
                snapshot[path.relative_to(base).as_posix()] = path.read_text(encoding="utf-8")
    return snapshot


def _normalize_protocol_path(raw: str) -> str:
    """Normalize a protocol path to be relative to `/wissen/`."""
    path = raw.strip().replace("\\", "/")
    while path.startswith("./"):
        path = path[2:]
    path = path.lstrip("/")
    if path.startswith("wissen/"):
        path = path[len("wissen/") :]
    return path


def parse_protocol(text: str) -> dict[str, tuple[str, str]]:
    """Parse `<path> | <reason> | <source>` lines into a map keyed by knowledge-relative path."""
    entries: dict[str, tuple[str, str]] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if line.startswith(("- ", "* ")):
            line = line[2:].strip()
        if not line or "|" not in line:
            continue
        parts = [part.strip() for part in line.split("|", 2)]
        path = _normalize_protocol_path(parts[0])
        if not path:
            continue
        reason = parts[1] if len(parts) > 1 and parts[1] else NO_REASON
        source = parts[2] if len(parts) > 2 and parts[2] else NO_REASON
        entries[path] = (reason, source)
    return entries


def detect_changes(
    before: dict[str, str],
    after: dict[str, str],
    protocol: dict[str, tuple[str, str]],
) -> list[DetectedChange]:
    """Compare two snapshots and attach reason/source from the parsed protocol."""
    changes: list[DetectedChange] = []
    for path in sorted(set(before) | set(after)):
        old = before.get(path)
        new = after.get(path)
        if old == new:
            continue
        if old is None:
            action = "created"
        elif new is None:
            action = "deleted"
        else:
            action = "updated"
        reason, source = protocol.get(path, (NO_REASON, NO_REASON))
        changes.append(
            DetectedChange(
                path=path,
                action=action,
                reason=reason or NO_REASON,
                source=source or NO_REASON,
                before=old,
                after=new,
            )
        )
    return changes


def render_flags(flags: Sequence[KnowledgeFlag], agent_name: AgentName) -> str:
    """Render all open flags as `/eingang/meldungen.md`."""
    if not flags:
        return EMPTY_FLAGS_TEXT
    lines = ["# Offene Meldungen", ""]
    for flag in flags:
        lines.extend(
            [
                f"## Meldung #{flag.id}",
                f"- Bot: {agent_name(flag.agent_id)} ({flag.agent_id})",
                f"- Art: {flag.kind}",
                f"- Thema: {flag.topic}",
                f"- Beschreibung: {flag.description}",
                f"- Vorschlag: {flag.suggestion or 'keine'}",
                f"- Quelle: {flag.source or 'keine'}",
                f"- Datum: {_berlin_date(flag.created_at)}",
                "",
            ]
        )
    return "\n".join(lines).rstrip() + "\n"


def _berlin_date(value: str) -> str:
    """Return the Europe/Berlin date of an ISO timestamp as YYYY-MM-DD."""
    parsed = _parse_datetime(value)
    return _berlin(parsed).date().isoformat() if parsed is not None else value[:10]


def _berlin_stamp(value: str) -> str:
    """Return the Europe/Berlin date and time of an ISO timestamp as YYYY-MM-DD HH:MM."""
    parsed = _parse_datetime(value)
    return _berlin(parsed).strftime("%Y-%m-%d %H:%M") if parsed is not None else value[:16]


def _when(value: str) -> datetime:
    """Return a message timestamp as an aware datetime for sorting and cutoff checks."""
    parsed = _parse_datetime(value)
    return parsed if parsed is not None else datetime.min.replace(tzinfo=UTC)


def _is_new(value: object, cutoff: datetime | None) -> bool:
    """Return whether a message timestamp is newer than the last successful run cutoff."""
    if cutoff is None:
        return True
    parsed = _parse_datetime(str(value or ""))
    return parsed is None or parsed > cutoff


def _message_body(content: str, consults: object) -> str:
    """Render one message body with its consult lines, truncated to `MESSAGE_LIMIT`."""
    parts: list[str] = []
    cleaned = content.strip()
    if cleaned:
        parts.append(cleaned)
    if isinstance(consults, list):
        for entry in consults:
            if not isinstance(entry, dict):
                continue
            name = str(entry.get("name") or entry.get("agent_id") or "Bot")
            question = str(entry.get("question") or "").strip()
            answer = str(entry.get("answer") or "").strip()
            parts.append(f"Anfrage an {name}: {question} / {answer}")
    return "\n".join(parts)[:MESSAGE_LIMIT]


def _has_message_content(message: dict[str, Any]) -> bool:
    """Return whether a stored message has text or consult entries worth showing."""
    if str(message.get("content") or "").strip():
        return True
    consults = message.get("consults")
    return isinstance(consults, list) and bool(consults)


def _chat_items(
    store: Store, cutoff: datetime | None, agent_name: AgentName, private: frozenset[str]
) -> list[_TranscriptItem]:
    """Collect the rendered messages of all new 1:1 and group chats that are not private."""
    items: list[_TranscriptItem] = []
    for chat in store.list_all_chats():
        if chat.title.startswith(ROUTINE_TITLE_PREFIX) or chat.id in private:
            continue
        messages = [
            message
            for message in store.list_messages(chat.id)
            if _is_new(message.get("created_at"), cutoff) and _has_message_content(message)
        ]
        if not messages:
            continue
        bot_name = agent_name(chat.agent_id)
        last_dt = _when(str(messages[-1].get("created_at") or ""))
        header = (
            f"## Chat „{chat.title}“ – Bot: {bot_name} ({chat.agent_id}) – "
            f"{_berlin(last_dt).date().isoformat()}"
        )
        for message in messages:
            raw_when = str(message.get("created_at") or "")
            when = _when(raw_when)
            role = str(message.get("role") or "")
            who = "Nutzer" if role == "user" else bot_name
            body = _message_body(str(message.get("content") or ""), message.get("consults"))
            if not body:
                continue
            block = f"### {who} – {_berlin_stamp(raw_when)}\n{body}"
            items.append(_TranscriptItem(when, f"chat:{chat.id}", header, block))
    for group in store.list_groups():
        if group.title.startswith(ROUTINE_TITLE_PREFIX) or group.id in private:
            continue
        messages = [
            message
            for message in store.list_group_messages(group.id)
            if _is_new(message.get("created_at"), cutoff)
            and str(message.get("content") or "").strip()
        ]
        if not messages:
            continue
        members = ", ".join(agent_name(member) for member in group.members)
        last_dt = _when(str(messages[-1].get("created_at") or ""))
        header = (
            f"## Gruppenchat „{group.title}“ – Bots: {members} – "
            f"{_berlin(last_dt).date().isoformat()}"
        )
        for message in messages:
            raw_when = str(message.get("created_at") or "")
            when = _when(raw_when)
            if str(message.get("role") or "") == "user":
                who = "Nutzer"
            else:
                who = agent_name(str(message.get("agent_id") or "")) or "Bot"
            body = str(message.get("content") or "").strip()[:MESSAGE_LIMIT]
            block = f"### {who} – {_berlin_stamp(raw_when)}\n{body}"
            items.append(_TranscriptItem(when, f"group:{group.id}", header, block))
    return items


def _render_items(items: Sequence[_TranscriptItem]) -> str:
    """Group transcript items by chat and render the Markdown transcript."""
    if not items:
        return EMPTY_CHATS_TEXT
    order: list[str] = []
    headers: dict[str, str] = {}
    groups: dict[str, list[str]] = {}
    for item in items:
        if item.chat_key not in groups:
            order.append(item.chat_key)
            headers[item.chat_key] = item.header
            groups[item.chat_key] = []
        groups[item.chat_key].append(item.block)
    sections = [headers[key] + "\n\n" + "\n\n".join(groups[key]) for key in order]
    return CHATS_INTRO + "\n\n".join(sections) + "\n"


def render_chats(
    store: Store,
    cutoff: str | None,
    agent_name: AgentName,
    private: frozenset[str] = frozenset(),
) -> str:
    """Render new chats since `cutoff` as `/eingang/chats.md`, dropping the oldest if too big."""
    cutoff_dt = _parse_datetime(cutoff)
    items = sorted(_chat_items(store, cutoff_dt, agent_name, private), key=lambda item: item.when)
    if not items:
        return EMPTY_CHATS_TEXT
    selected: list[_TranscriptItem] = []
    budget = TRANSCRIPT_LIMIT
    for item in reversed(items):
        cost = len(item.block) + 2
        if selected and budget - cost < 0:
            break
        selected.append(item)
        budget -= cost
    selected.reverse()
    text = _render_items(selected)
    while len(text) > TRANSCRIPT_LIMIT and len(selected) > 1:
        selected.pop(0)
        text = _render_items(selected)
    return text


def prepare_eingang(
    store: Store,
    data_dir: Path,
    cutoff: str | None,
    agent_name: AgentName,
    private: frozenset[str] = frozenset(),
) -> tuple[str, str]:
    """Write `/eingang/meldungen.md` and `/eingang/chats.md` for one run and return both."""
    ensure_curator_workspace(data_dir)
    flags = store.list_flags("offen")
    meldungen = render_flags(flags, agent_name)
    chats = render_chats(store, cutoff, agent_name, private)
    folder = eingang_dir(data_dir)
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / MELDUNGEN_NAME).write_text(meldungen, encoding="utf-8", newline="\n")
    (folder / CHATS_NAME).write_text(chats, encoding="utf-8", newline="\n")
    return meldungen, chats


def _content_text(content: object) -> str:
    """Extract plain text from a LangChain message content value."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for block in content:
            if isinstance(block, str):
                parts.append(block)
            elif isinstance(block, dict) and isinstance(block.get("text"), str):
                parts.append(block["text"])
        return "".join(parts)
    return str(content or "")


def _last_answer(result: object) -> str:
    """Return the text of the last AI message in a finished agent state."""
    messages = result.get("messages") if isinstance(result, dict) else None
    if not isinstance(messages, list):
        return ""
    for message in reversed(messages):
        if isinstance(message, AIMessage):
            return _content_text(message.content)
    return ""


def _write_text(path: Path, content: str) -> None:
    """Write UTF-8 text with Unix newlines, creating parent folders."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")


def revert_knowledge_change(store: Store, data_dir: Path, change_id: int) -> KnowledgeChange:
    """Revert one recorded change when the file still matches the recorded result."""
    change = store.get_knowledge_change(change_id)
    if change is None:
        raise RevertError(NOT_FOUND_MESSAGE, status_code=404)
    if change.reverted_at is not None:
        raise RevertError(REVERTED_MESSAGE, status_code=409)
    base = (data_dir / "wissen").resolve()
    target = (base / change.path).resolve()
    if not target.is_relative_to(base):
        raise RevertError(CHANGED_MESSAGE, status_code=409)
    current = target.read_text(encoding="utf-8") if target.is_file() else None
    if change.action == "created":
        if current is None or current != change.after:
            raise RevertError(CHANGED_MESSAGE, status_code=409)
        target.unlink()
    elif change.action == "updated":
        if current is None or current != change.after:
            raise RevertError(CHANGED_MESSAGE, status_code=409)
        _write_text(target, change.before or "")
    elif change.action == "deleted":
        if current is not None:
            raise RevertError(CHANGED_MESSAGE, status_code=409)
        _write_text(target, change.before or "")
    else:
        raise RevertError(CHANGED_MESSAGE, status_code=409)
    reverted = store.mark_knowledge_change_reverted(change_id)
    if reverted is None:
        raise RevertError(NOT_FOUND_MESSAGE, status_code=404)
    return reverted


class CuratorRunner:
    """Build the curator agent, run it on demand or on schedule and record its changes."""

    def __init__(
        self,
        store: Store,
        settings: Settings,
        agent_name: AgentName | None = None,
        model_factory: ModelFactory | None = None,
        now: Callable[[], datetime] | None = None,
        private_chats: Callable[[], frozenset[str]] = frozenset,
    ) -> None:
        """Connect the runner to the store, settings, agent names and model factory.

        `private_chats` names chats whose content must not end up in the shared knowledge.
        """
        self.private_chats = private_chats
        self.store = store
        self.settings = settings
        self.agent_name: AgentName = agent_name or (lambda agent_id: agent_id)
        self.model_factory: ModelFactory = model_factory or self._default_model
        self.now = now or (lambda: datetime.now(UTC))
        self.running = False
        self._tasks: set[asyncio.Task[CuratorRun | None]] = set()
        ensure_curator_settings(self.store, self.settings.curator_time, now=self._current_time())

    def _default_model(
        self, model_id: str, thread_id: str, effort: str | None = None
    ) -> BaseChatModel:
        """Build the default chat model, exactly like a bot without its own model."""
        provider = default_model(self.settings, self.settings.agent_model).provider
        return chat_model(self.settings, ModelRef(provider, model_id), thread_id, effort)

    def _current_time(self) -> datetime:
        """Return the current time, always timezone-aware."""
        current = self.now()
        return current if current.tzinfo else current.replace(tzinfo=UTC)

    def start(self) -> bool:
        """Start a curator run as a background task; return False when one already runs."""
        if self.running:
            return False
        self.running = True
        task = asyncio.create_task(self._run_reserved())
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return True

    async def _run_reserved(self) -> CuratorRun | None:
        """Run a reserved background curator run, never raising to the scheduler."""
        try:
            return await self._run()
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 - a background run must not crash the app
            logger.warning("Curator run failed", exc_info=True)
            return None
        finally:
            self.running = False

    async def run(self) -> CuratorRun:
        """Run the curator once from start to finish and return the stored run."""
        if self.running:
            msg = "Der Curator läuft gerade."
            raise RuntimeError(msg)
        self.running = True
        try:
            return await self._run()
        finally:
            self.running = False

    async def tick(self) -> CuratorRun | None:
        """Start a curator run when it is due; errors never break the scheduler."""
        try:
            if self.running:
                return None
            current = curator_settings(self.store, self.settings.curator_time)
            last = self.store.last_curator_run()
            configured = self.store.get_setting(CURATOR_CONFIGURED_KEY)
            due = curator_due(
                self._current_time(),
                enabled=current.enabled,
                time=current.time,
                last_started_at=last.started_at if last is not None else None,
                configured_at=configured,
            )
            if not due:
                return None
            return await self.run()
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 - keep the scheduler alive
            logger.exception("Curator tick failed")
            return None

    def _build_agent(self, model: BaseChatModel) -> Any:  # noqa: ANN401
        """Create a fresh curator agent for one run, without checkpoints or subagents."""
        return create_deep_agent(
            model=model,
            tools=[build_close_flag_tool(self.store)],
            system_prompt=load_instructions(),
            backend=curator_backend(self.settings.data_dir),
            permissions=curator_permissions(),
            name="curator",
        )

    async def _invoke(self) -> tuple[str, str | None]:
        """Run the curator agent once on the prepared input and return answer and error."""
        try:
            model = self.model_factory(
                default_model(self.settings, self.settings.agent_model).model,
                str(uuid.uuid4()),
                None,
            )
            agent = self._build_agent(model)
            result = await agent.ainvoke({"messages": [HumanMessage(content=CURATOR_PROMPT)]})
        except asyncio.CancelledError:
            raise
        except Exception as error:  # noqa: BLE001 - a failed run is recorded, not raised
            logger.warning("Curator model run failed", exc_info=True)
            return "", str(error).strip() or type(error).__name__
        return _last_answer(result), None

    async def _run(self) -> CuratorRun:
        """Prepare the input, run the model (if needed) and record changes and outcome."""
        started = _iso_utc(self._current_time())
        last_ok = self.store.last_successful_curator_run()
        cutoff = last_ok.started_at if last_ok is not None else None
        run = self.store.create_curator_run(str(uuid.uuid4()), started_at=started)
        try:
            ensure_curator_workspace(self.settings.data_dir)
            clear_protocol(self.settings.data_dir)
            meldungen, chats = prepare_eingang(
                self.store,
                self.settings.data_dir,
                cutoff,
                self.agent_name,
                self.private_chats(),
            )
            if meldungen == EMPTY_FLAGS_TEXT and chats == EMPTY_CHATS_TEXT:
                return self._finish(run, "ok", summary=EMPTY_SUMMARY)
            before = snapshot_knowledge(self.settings.data_dir)
            answer, error = await self._invoke()
            after = snapshot_knowledge(self.settings.data_dir)
            protocol = parse_protocol(read_protocol(self.settings.data_dir))
            for change in detect_changes(before, after, protocol):
                self.store.add_knowledge_change(
                    run.id,
                    path=change.path,
                    action=change.action,
                    reason=change.reason,
                    source=change.source,
                    before=change.before,
                    after=change.after,
                )
            summary = answer.strip()[:SUMMARY_LIMIT]
            if error is not None:
                return self._finish(run, "error", summary=summary or None, error=error)
            return self._finish(run, "ok", summary=summary)
        except asyncio.CancelledError:
            raise
        except Exception as error:  # noqa: BLE001 - record the failure in the run
            logger.warning("Curator run failed", exc_info=True)
            message = str(error).strip() or type(error).__name__
            return self._finish(run, "error", summary=None, error=message)

    def _finish(
        self,
        run: CuratorRun,
        status: str,
        *,
        summary: str | None,
        error: str | None = None,
    ) -> CuratorRun:
        """Store the finished run and return it."""
        updated = self.store.finish_curator_run(
            run.id,
            status=status,
            summary=summary,
            error=error,
            finished_at=_iso_utc(self._current_time()),
        )
        return updated if updated is not None else run
