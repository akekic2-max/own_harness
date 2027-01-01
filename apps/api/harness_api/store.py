"""SQLite storage for chats and their messages."""

import json
import sqlite3
import uuid
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from harness_api.database import open_database
from harness_api.goals import UNCHECKED

SCHEMA = """
CREATE TABLE IF NOT EXISTS chats (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    title TEXT NOT NULL,
    thread_id TEXT NOT NULL,
    started INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    error TEXT,
    media TEXT,
    consults TEXT,
    approvals TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS chats_by_agent ON chats(agent_id, updated_at);
CREATE TABLE IF NOT EXISTS connections (
    agent_id TEXT NOT NULL,
    tool_key TEXT NOT NULL,
    vals TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (agent_id, tool_key)
);
CREATE TABLE IF NOT EXISTS allowed_tools (
    agent_id TEXT NOT NULL,
    tool TEXT NOT NULL,
    app_key TEXT NOT NULL,
    action TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (agent_id, tool)
);
CREATE TABLE IF NOT EXISTS fal_orders (
    key TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    endpoint_id TEXT NOT NULL,
    input TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    handles TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_models (
    agent_id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    model TEXT NOT NULL DEFAULT '',
    effort TEXT
);
CREATE TABLE IF NOT EXISTS oauth_clients (
    issuer TEXT NOT NULL,
    redirect_uri TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (issuer, redirect_uri)
);
CREATE TABLE IF NOT EXISTS agent_settings (
    agent_id TEXT PRIMARY KEY,
    name TEXT,
    avatar TEXT,
    figure TEXT
);
CREATE TABLE IF NOT EXISTS routines (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    prompt TEXT NOT NULL,
    time TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    chat_id TEXT,
    last_run_at TEXT,
    last_status TEXT,
    last_message TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS routines_by_agent ON routines(agent_id, time);
CREATE UNIQUE INDEX IF NOT EXISTS routines_one_dreaming
    ON routines(agent_id) WHERE kind = 'dreaming';
CREATE UNIQUE INDEX IF NOT EXISTS routines_one_heartbeat
    ON routines(agent_id) WHERE kind = 'heartbeat';
CREATE TABLE IF NOT EXISTS goal_updates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_id TEXT NOT NULL,
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    done TEXT NOT NULL,
    state TEXT NOT NULL,
    needs_user TEXT,
    source TEXT NOT NULL,
    routine_run_at TEXT,
    created_at TEXT NOT NULL,
    answer TEXT
);
CREATE INDEX IF NOT EXISTS goal_updates_by_goal ON goal_updates(agent_id, slug, id);
CREATE TABLE IF NOT EXISTS group_chats (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS group_members (
    group_id TEXT NOT NULL REFERENCES group_chats(id) ON DELETE CASCADE,
    agent_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    PRIMARY KEY (group_id, agent_id)
);
CREATE TABLE IF NOT EXISTS group_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id TEXT NOT NULL REFERENCES group_chats(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    agent_id TEXT,
    content TEXT NOT NULL,
    error TEXT,
    media TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS group_messages_by_group ON group_messages(group_id, id);
CREATE TABLE IF NOT EXISTS knowledge_flags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    topic TEXT NOT NULL,
    description TEXT NOT NULL,
    suggestion TEXT,
    source TEXT,
    status TEXT NOT NULL DEFAULT 'offen',
    curator_note TEXT,
    created_at TEXT NOT NULL,
    resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS knowledge_flags_by_status ON knowledge_flags(status, id);
CREATE TABLE IF NOT EXISTS curator_runs (
    id TEXT PRIMARY KEY,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    status TEXT NOT NULL,
    summary TEXT,
    error TEXT
);
CREATE TABLE IF NOT EXISTS knowledge_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    path TEXT NOT NULL,
    action TEXT NOT NULL,
    reason TEXT NOT NULL,
    source TEXT NOT NULL,
    before TEXT,
    after TEXT,
    created_at TEXT NOT NULL,
    reverted_at TEXT
);
CREATE INDEX IF NOT EXISTS knowledge_changes_by_run ON knowledge_changes(run_id, id);
CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""

NEW_CHAT_TITLE = "Neuer Chat"


@dataclass(frozen=True)
class AgentSettings:
    """Per-agent overrides kept outside the agent's workspace."""

    name: str | None = None
    avatar: str | None = None
    figure: str | None = None


@dataclass(frozen=True)
class Chat:
    """A conversation between a person and one agent."""

    id: str
    agent_id: str
    title: str
    thread_id: str
    started: bool
    created_at: str
    updated_at: str
    engine: str = ""

    def public(self) -> dict[str, str]:
        """Return the fields the frontend needs."""
        data = asdict(self)
        return {k: data[k] for k in ("id", "agent_id", "title", "created_at", "updated_at")}


@dataclass(frozen=True)
class Routine:
    """A scheduled daily run of one agent."""

    id: str
    agent_id: str
    name: str
    kind: str
    prompt: str
    time: str
    enabled: bool
    chat_id: str | None
    last_run_at: str | None
    last_status: str | None
    last_message: str | None
    created_at: str


@dataclass(frozen=True)
class GoalUpdateRecord:
    """One reported progress update for a goal."""

    id: int
    agent_id: str
    slug: str
    title: str
    done: str
    state: str
    needs_user: str | None
    source: str
    routine_run_at: str | None
    created_at: str
    answer: str | None = None

    @property
    def open_question(self) -> str | None:
        """Return what the bot still needs from the person, or None once it is answered."""
        return self.needs_user if self.answer is None else None


@dataclass(frozen=True)
class Group:
    """A group chat of the person with several bots."""

    id: str
    title: str
    members: list[str]
    created_at: str
    updated_at: str


@dataclass(frozen=True)
class KnowledgeFlag:
    """A knowledge gap, error or contradiction a bot reported to the curator."""

    id: int
    agent_id: str
    kind: str
    topic: str
    description: str
    suggestion: str | None
    source: str | None
    status: str
    curator_note: str | None
    created_at: str
    resolved_at: str | None


@dataclass(frozen=True)
class CuratorRun:
    """One curator run and its outcome."""

    id: str
    started_at: str
    finished_at: str | None
    status: str
    summary: str | None
    error: str | None


@dataclass(frozen=True)
class KnowledgeChange:
    """One knowledge file change made by a curator run, revertable individually."""

    id: int
    run_id: str
    path: str
    action: str
    reason: str
    source: str
    before: str | None
    after: str | None
    created_at: str
    reverted_at: str | None


def _now() -> str:
    return datetime.now(UTC).isoformat()


class Store:
    """Persist chats and messages in one SQLite file."""

    def __init__(self, path: Path) -> None:
        """Open (and create if needed) the database at `path`."""
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as db:
            db.executescript(SCHEMA)
            columns = {row["name"] for row in db.execute("PRAGMA table_info(chats)")}
            # Früher hieß die Spalte „session_id“. Nur der Name ändert sich: Die IDs bleiben, damit
            # bestehende Chats ihren Verlauf und offene Freigaben behalten.
            if "session_id" in columns:
                db.execute("ALTER TABLE chats RENAME COLUMN session_id TO thread_id")
            if "engine" not in columns:
                db.execute("ALTER TABLE chats ADD COLUMN engine TEXT NOT NULL DEFAULT ''")
            model_columns = {row["name"] for row in db.execute("PRAGMA table_info(agent_models)")}
            if "effort" not in model_columns:
                db.execute("ALTER TABLE agent_models ADD COLUMN effort TEXT")
            message_columns = {row["name"] for row in db.execute("PRAGMA table_info(messages)")}
            if "media" not in message_columns:
                db.execute("ALTER TABLE messages ADD COLUMN media TEXT")
            if "consults" not in message_columns:
                db.execute("ALTER TABLE messages ADD COLUMN consults TEXT")
            if "approvals" not in message_columns:
                db.execute("ALTER TABLE messages ADD COLUMN approvals TEXT")
            goal_columns = {row["name"] for row in db.execute("PRAGMA table_info(goal_updates)")}
            if "answer" not in goal_columns:
                db.execute("ALTER TABLE goal_updates ADD COLUMN answer TEXT")
            setting_columns = {
                row["name"] for row in db.execute("PRAGMA table_info(agent_settings)")
            }
            if "figure" not in setting_columns:
                db.execute("ALTER TABLE agent_settings ADD COLUMN figure TEXT")

    # Hier zusätzlich: Spalten lassen sich mit Namen lesen, und wer einen Chat löscht, löscht seine
    # Nachrichten mit.
    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        with open_database(self.path) as db:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA foreign_keys = ON")
            yield db

    def create_chat(self, agent_id: str) -> Chat:
        """Create an empty chat with a fresh engine thread id."""
        now = _now()
        chat = Chat(str(uuid.uuid4()), agent_id, NEW_CHAT_TITLE, str(uuid.uuid4()), False, now, now)
        with self._connect() as db:
            db.execute(
                "INSERT INTO chats (id, agent_id, title, thread_id, started, created_at, "
                "updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (chat.id, agent_id, chat.title, chat.thread_id, 0, now, now),
            )
        return chat

    def get_chat(self, chat_id: str) -> Chat | None:
        """Return one chat, or None if it does not exist."""
        with self._connect() as db:
            row = db.execute("SELECT * FROM chats WHERE id = ?", (chat_id,)).fetchone()
        return _chat(row) if row else None

    def list_chats(self, agent_id: str) -> list[Chat]:
        """Return an agent's chats, most recently active first."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT * FROM chats WHERE agent_id = ? ORDER BY updated_at DESC", (agent_id,)
            ).fetchall()
        return [_chat(row) for row in rows]

    def list_all_chats(self) -> list[Chat]:
        """Return every chat of every agent, most recently active first."""
        with self._connect() as db:
            rows = db.execute("SELECT * FROM chats ORDER BY updated_at DESC, rowid DESC").fetchall()
        return [_chat(row) for row in rows]

    def last_message(self, chat_id: str) -> str | None:
        """Return the text of a chat's newest message that has one, or None."""
        with self._connect() as db:
            row = db.execute(
                "SELECT content FROM messages WHERE chat_id = ? AND content != '' "
                "ORDER BY id DESC LIMIT 1",
                (chat_id,),
            ).fetchone()
        return str(row["content"]) if row else None

    def delete_chat(self, chat_id: str) -> None:
        """Delete a chat and its messages."""
        with self._connect() as db:
            db.execute("DELETE FROM chats WHERE id = ?", (chat_id,))

    def add_message(
        self,
        chat_id: str,
        role: str,
        content: str,
        error: str | None = None,
        media: list[dict[str, str]] | None = None,
        *,
        consults: list[dict[str, str]] | None = None,
        approvals: list[dict[str, Any]] | None = None,
    ) -> None:
        """Append a message and touch the chat; the first user message names the chat.

        A user message moves the conversation on, so open approvals of the chat expire.
        """
        now = _now()
        media_json = json.dumps(media, ensure_ascii=False) if media else None
        consults_json = json.dumps(consults, ensure_ascii=False) if consults else None
        approvals_json = json.dumps(approvals, ensure_ascii=False) if approvals else None
        with self._connect() as db:
            if role == "user":
                self._expire_approvals(db, chat_id)
            db.execute(
                "INSERT INTO messages (chat_id, role, content, error, media, consults, "
                "approvals, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (chat_id, role, content, error, media_json, consults_json, approvals_json, now),
            )
            db.execute("UPDATE chats SET updated_at = ? WHERE id = ?", (now, chat_id))
            if role == "user":
                db.execute(
                    "UPDATE chats SET title = ? WHERE id = ? AND title = ?",
                    (_title(content), chat_id, NEW_CHAT_TITLE),
                )

    def _expire_approvals(self, db: sqlite3.Connection, chat_id: str) -> None:
        """Close every undecided batch of a chat; none of its actions has run."""
        rows = db.execute(
            "SELECT id, approvals FROM messages WHERE chat_id = ? AND approvals IS NOT NULL",
            (chat_id,),
        ).fetchall()
        for row in rows:
            batch = json.loads(row["approvals"])
            if not _open(batch):
                continue
            # A batch runs as a whole, so its already allowed actions did not run either.
            expired = [{**item, "status": "expired"} for item in batch]
            _save_approvals(db, row["id"], expired)

    def decide_approval(
        self, chat_id: str, approval_id: str, changes: Mapping[str, Any]
    ) -> list[dict[str, Any]] | None:
        """Record a decision and return its whole batch, or None if it is not open."""
        with self._connect() as db:
            db.execute("BEGIN IMMEDIATE")
            rows = db.execute(
                "SELECT id, approvals FROM messages WHERE chat_id = ? AND approvals IS NOT NULL "
                "ORDER BY id DESC",
                (chat_id,),
            ).fetchall()
            for row in rows:
                batch = json.loads(row["approvals"])
                for item in batch:
                    if item["id"] == approval_id and item["status"] == "pending":
                        item.update(changes)
                        _save_approvals(db, row["id"], batch)
                        return batch
        return None

    # Der Bereich „Freigaben“ zeigt Karten außerhalb des Chats. Deshalb kommt mit, aus welchem Chat
    # eine Anfrage stammt und was der Bot dazu geschrieben hat.
    def pending_approvals(self) -> list[dict[str, Any]]:
        """Return the open approval cards of all chats with their context, oldest first."""
        return [item for item in self.approvals() if item["status"] == "pending"]

    # Auch die entschiedenen: Daran sieht der Bot, was er schon angeboten hat.
    def approvals(self) -> list[dict[str, Any]]:
        """Return all approval cards, open and decided, with their context, oldest first."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT chats.agent_id, chats.title AS chat_title, messages.chat_id, "
                "messages.content AS note, messages.created_at, messages.approvals FROM messages "
                "JOIN chats ON chats.id = messages.chat_id "
                "WHERE messages.approvals IS NOT NULL ORDER BY messages.id"
            ).fetchall()
        return [
            {
                **item,
                "agent_id": row["agent_id"],
                "chat_id": row["chat_id"],
                "chat_title": row["chat_title"],
                "note": row["note"],
                "created_at": row["created_at"],
            }
            for row in rows
            for item in json.loads(row["approvals"])
        ]

    def allow_tool(self, agent_id: str, tool: str, app_key: str, action: str) -> None:
        """Let an agent use one app tool without asking from now on."""
        with self._connect() as db:
            db.execute(
                "INSERT OR REPLACE INTO allowed_tools "
                "(agent_id, tool, app_key, action, created_at) VALUES (?, ?, ?, ?, ?)",
                (agent_id, tool, app_key, action, _now()),
            )

    def allowed_tools(self, agent_id: str) -> list[dict[str, str]]:
        """Return the app tools an agent may use without asking."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT tool, app_key, action FROM allowed_tools WHERE agent_id = ? "
                "ORDER BY app_key, action",
                (agent_id,),
            ).fetchall()
        return [dict(row) for row in rows]

    def disallow_tool(self, agent_id: str, tool: str) -> None:
        """Make an agent ask again before using one app tool."""
        with self._connect() as db:
            db.execute(
                "DELETE FROM allowed_tools WHERE agent_id = ? AND tool = ?", (agent_id, tool)
            )

    def mark_started(self, chat_id: str, engine: str) -> None:
        """Record that the engine thread exists and later turns must resume it."""
        with self._connect() as db:
            db.execute("UPDATE chats SET started = 1, engine = ? WHERE id = ?", (engine, chat_id))

    def set_thread(self, chat_id: str, thread_id: str) -> None:
        """Store the thread id an engine assigned itself."""
        with self._connect() as db:
            db.execute("UPDATE chats SET thread_id = ? WHERE id = ?", (thread_id, chat_id))

    def reset_thread(self, chat_id: str, force: bool = False) -> None:
        """Give a chat a fresh engine thread: after a failed first turn or a model switch."""
        query = "UPDATE chats SET thread_id = ?, started = 0 WHERE id = ?"
        with self._connect() as db:
            db.execute(query if force else query + " AND started = 0", (str(uuid.uuid4()), chat_id))

    def rename_chat(self, chat_id: str, title: str) -> None:
        """Give a chat a new title."""
        with self._connect() as db:
            db.execute("UPDATE chats SET title = ? WHERE id = ?", (title, chat_id))

    def delete_agent(self, agent_id: str) -> None:
        """Delete an agent's chats with their messages, model choice, settings and connections."""
        with self._connect() as db:
            db.execute(
                "DELETE FROM messages WHERE chat_id IN (SELECT id FROM chats WHERE agent_id = ?)",
                (agent_id,),
            )
            db.execute("DELETE FROM chats WHERE agent_id = ?", (agent_id,))
            db.execute("DELETE FROM agent_models WHERE agent_id = ?", (agent_id,))
            db.execute("DELETE FROM agent_settings WHERE agent_id = ?", (agent_id,))
            db.execute("DELETE FROM connections WHERE agent_id = ?", (agent_id,))
            db.execute("DELETE FROM allowed_tools WHERE agent_id = ?", (agent_id,))
            db.execute("DELETE FROM fal_orders WHERE agent_id = ?", (agent_id,))
            db.execute("DELETE FROM routines WHERE agent_id = ?", (agent_id,))
            db.execute("DELETE FROM goal_updates WHERE agent_id = ?", (agent_id,))
            db.execute("DELETE FROM group_members WHERE agent_id = ?", (agent_id,))

    def create_group(self, title: str, agent_ids: list[str]) -> Group:
        """Create a group chat with its bots in the given order."""
        now = _now()
        group = Group(str(uuid.uuid4()), title, list(agent_ids), now, now)
        with self._connect() as db:
            db.execute(
                "INSERT INTO group_chats (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
                (group.id, group.title, now, now),
            )
            for position, agent_id in enumerate(agent_ids):
                db.execute(
                    "INSERT INTO group_members (group_id, agent_id, position) VALUES (?, ?, ?)",
                    (group.id, agent_id, position),
                )
        return group

    def get_group(self, group_id: str) -> Group | None:
        """Return one group chat with its ordered members, or None if it does not exist."""
        with self._connect() as db:
            row = db.execute("SELECT * FROM group_chats WHERE id = ?", (group_id,)).fetchone()
            return self._group(db, row) if row else None

    def list_groups(self) -> list[Group]:
        """Return all group chats, most recently active first, each with its members."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT * FROM group_chats ORDER BY updated_at DESC, rowid DESC"
            ).fetchall()
            return [self._group(db, row) for row in rows]

    def _group(self, db: sqlite3.Connection, row: sqlite3.Row) -> Group:
        """Build a group with its ordered members from a database row."""
        members = db.execute(
            "SELECT agent_id FROM group_members WHERE group_id = ? ORDER BY position, rowid",
            (row["id"],),
        ).fetchall()
        return Group(
            id=row["id"],
            title=row["title"],
            members=[member["agent_id"] for member in members],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )

    def rename_group(self, group_id: str, title: str) -> None:
        """Give a group chat a new title."""
        with self._connect() as db:
            db.execute(
                "UPDATE group_chats SET title = ?, updated_at = ? WHERE id = ?",
                (title, _now(), group_id),
            )

    def set_group_members(self, group_id: str, agent_ids: list[str]) -> None:
        """Replace the bots of a group chat, keeping their given order."""
        now = _now()
        with self._connect() as db:
            db.execute("DELETE FROM group_members WHERE group_id = ?", (group_id,))
            for position, agent_id in enumerate(agent_ids):
                db.execute(
                    "INSERT INTO group_members (group_id, agent_id, position) VALUES (?, ?, ?)",
                    (group_id, agent_id, position),
                )
            db.execute("UPDATE group_chats SET updated_at = ? WHERE id = ?", (now, group_id))

    def delete_group(self, group_id: str) -> None:
        """Delete a group chat with its members and messages."""
        with self._connect() as db:
            db.execute("DELETE FROM group_messages WHERE group_id = ?", (group_id,))
            db.execute("DELETE FROM group_members WHERE group_id = ?", (group_id,))
            db.execute("DELETE FROM group_chats WHERE id = ?", (group_id,))

    def add_group_message(
        self,
        group_id: str,
        role: str,
        content: str,
        agent_id: str | None = None,
        error: str | None = None,
        media: list[dict[str, str]] | None = None,
    ) -> None:
        """Append a message to a group chat and touch its updated_at time."""
        now = _now()
        media_json = json.dumps(media, ensure_ascii=False) if media else None
        with self._connect() as db:
            db.execute(
                "INSERT INTO group_messages (group_id, role, agent_id, content, error, media, "
                "created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (group_id, role, agent_id, content, error, media_json, now),
            )
            db.execute("UPDATE group_chats SET updated_at = ? WHERE id = ?", (now, group_id))

    def list_group_messages(self, group_id: str) -> list[dict[str, Any]]:
        """Return a group's messages in order, with parsed media lists."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT id, role, agent_id, content, error, media, created_at "
                "FROM group_messages WHERE group_id = ? ORDER BY id",
                (group_id,),
            ).fetchall()
        messages: list[dict[str, Any]] = []
        for row in rows:
            item = dict(row)
            raw = item.get("media")
            item["media"] = json.loads(raw) if raw else None
            messages.append(item)
        return messages

    def last_group_message(self, group_id: str) -> dict[str, Any] | None:
        """Return role, agent_id and content of a group's newest message, or None."""
        with self._connect() as db:
            row = db.execute(
                "SELECT role, agent_id, content FROM group_messages "
                "WHERE group_id = ? ORDER BY id DESC LIMIT 1",
                (group_id,),
            ).fetchone()
        return dict(row) if row else None

    def last_group_speaker(self, group_id: str) -> str | None:
        """Return the bot that wrote the group's last bot message, if any."""
        with self._connect() as db:
            row = db.execute(
                "SELECT agent_id FROM group_messages WHERE group_id = ? AND role = 'assistant' "
                "AND agent_id IS NOT NULL ORDER BY id DESC LIMIT 1",
                (group_id,),
            ).fetchone()
        return str(row["agent_id"]) if row else None

    def create_routine(
        self,
        agent_id: str,
        *,
        name: str,
        kind: str,
        prompt: str,
        time: str,
        enabled: bool = True,
        chat_id: str | None = None,
    ) -> Routine:
        """Create a routine for an agent and return it."""
        routine = Routine(
            id=uuid.uuid4().hex,
            agent_id=agent_id,
            name=name,
            kind=kind,
            prompt=prompt,
            time=time,
            enabled=enabled,
            chat_id=chat_id,
            last_run_at=None,
            last_status=None,
            last_message=None,
            created_at=_now(),
        )
        with self._connect() as db:
            db.execute(
                "INSERT INTO routines (id, agent_id, name, kind, prompt, time, enabled, "
                "chat_id, last_run_at, last_status, last_message, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    routine.id,
                    routine.agent_id,
                    routine.name,
                    routine.kind,
                    routine.prompt,
                    routine.time,
                    int(routine.enabled),
                    routine.chat_id,
                    routine.last_run_at,
                    routine.last_status,
                    routine.last_message,
                    routine.created_at,
                ),
            )
        return routine

    def get_routine(self, routine_id: str) -> Routine | None:
        """Return one routine, or None if it does not exist."""
        with self._connect() as db:
            row = db.execute("SELECT * FROM routines WHERE id = ?", (routine_id,)).fetchone()
        return _routine(row) if row else None

    def list_routines(self, agent_id: str | None = None) -> list[Routine]:
        """Return one agent's routines, or every routine, Dreaming first then by time."""
        query = "SELECT * FROM routines"
        params: tuple[str, ...] = ()
        if agent_id is not None:
            query += " WHERE agent_id = ?"
            params = (agent_id,)
        query += " ORDER BY CASE WHEN kind = 'dreaming' THEN 0 ELSE 1 END, time, created_at, id"
        with self._connect() as db:
            rows = db.execute(query, params).fetchall()
        return [_routine(row) for row in rows]

    def update_routine(
        self,
        routine_id: str,
        *,
        name: str | None = None,
        prompt: str | None = None,
        time: str | None = None,
        enabled: bool | None = None,
    ) -> Routine | None:
        """Update the given fields of a routine and return it, or None when unknown."""
        fields: list[str] = []
        values: list[object] = []
        for column, value in (
            ("name", name),
            ("prompt", prompt),
            ("time", time),
            ("enabled", None if enabled is None else int(enabled)),
        ):
            if value is not None:
                fields.append(f"{column} = ?")
                values.append(value)
        if fields:
            values.append(routine_id)
            with self._connect() as db:
                db.execute(f"UPDATE routines SET {', '.join(fields)} WHERE id = ?", values)
        return self.get_routine(routine_id)

    def set_routine_chat(self, routine_id: str, chat_id: str) -> None:
        """Remember which chat belongs to a routine."""
        with self._connect() as db:
            db.execute("UPDATE routines SET chat_id = ? WHERE id = ?", (chat_id, routine_id))

    def set_routine_result(
        self, routine_id: str, *, run_at: str, status: str, message: str
    ) -> None:
        """Store the outcome of a routine run."""
        with self._connect() as db:
            db.execute(
                "UPDATE routines SET last_run_at = ?, last_status = ?, last_message = ? "
                "WHERE id = ?",
                (run_at, status, message, routine_id),
            )

    def delete_routine(self, routine_id: str) -> bool:
        """Delete a routine; return False when unknown."""
        with self._connect() as db:
            cursor = db.execute("DELETE FROM routines WHERE id = ?", (routine_id,))
        return cursor.rowcount > 0

    def create_goal_update(
        self,
        agent_id: str,
        *,
        slug: str,
        title: str,
        done: str,
        state: str,
        needs_user: str | None = None,
        source: str = "heartbeat",
        routine_run_at: str | None = None,
        created_at: str | None = None,
    ) -> GoalUpdateRecord:
        """Store one reported goal update and return it."""
        now = created_at or _now()
        run_at = routine_run_at or (now if source == "heartbeat" else None)
        with self._connect() as db:
            cursor = db.execute(
                "INSERT INTO goal_updates (agent_id, slug, title, done, state, needs_user, "
                "source, routine_run_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (agent_id, slug, title, done, state, needs_user, source, run_at, now),
            )
            update_id = int(cursor.lastrowid or 0)
        return GoalUpdateRecord(
            id=update_id,
            agent_id=agent_id,
            slug=slug,
            title=title,
            done=done,
            state=state,
            needs_user=needs_user,
            source=source,
            routine_run_at=run_at,
            created_at=now,
        )

    def reports_on_goal(self, slug: str) -> list[GoalUpdateRecord]:
        """Return the updates of all bots on one goal, newest first."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT * FROM goal_updates WHERE slug = ? ORDER BY id DESC", (slug,)
            ).fetchall()
        return [_goal_update(row) for row in rows]

    # Fiel die Prüfung aus, steht das im Verlauf. Als letzter Stand zählt weiter der Bericht des
    # Bots, sonst wären seine Dateien und sein Ergebnis nicht mehr zu sehen.
    def latest_goal_updates(self) -> dict[tuple[str, str], GoalUpdateRecord]:
        """Return the newest update per agent and goal slug."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT * FROM goal_updates WHERE source != ? ORDER BY id DESC", (UNCHECKED,)
            ).fetchall()
        latest: dict[tuple[str, str], GoalUpdateRecord] = {}
        for row in rows:
            key = (row["agent_id"], row["slug"])
            if key not in latest:
                latest[key] = _goal_update(row)
        return latest

    def delete_goal_updates(self, slug: str) -> None:
        """Delete the reports, questions and answers of one goal, from all its bots."""
        with self._connect() as db:
            db.execute("DELETE FROM goal_updates WHERE slug = ?", (slug,))

    def rename_goal_updates(self, agent_id: str, slug: str, new_slug: str) -> None:
        """Keep the reports with their goal when it gets another name."""
        with self._connect() as db:
            db.execute(
                "UPDATE goal_updates SET slug = ? WHERE agent_id = ? AND slug = ?",
                (new_slug, agent_id, slug),
            )

    # Die Antwort steht direkt an der Frage. So gilt die Frage sofort als beantwortet, und die
    # Antwort geht nicht verloren, falls der nächste Lauf scheitert.
    def answer_goal_update(self, update_id: int, answer: str) -> None:
        """Store the person's answer to the question of one goal update."""
        with self._connect() as db:
            db.execute("UPDATE goal_updates SET answer = ? WHERE id = ?", (answer, update_id))

    def drop_last_answer(self, chat_id: str) -> str | None:
        """Remove the last answer and return the user message it answered."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT id, role, content FROM messages WHERE chat_id = ? ORDER BY id DESC LIMIT 2",
                (chat_id,),
            ).fetchall()
            if len(rows) < 2 or rows[0]["role"] != "assistant" or rows[1]["role"] != "user":
                return None
            db.execute("DELETE FROM messages WHERE id = ?", (rows[0]["id"],))
        return rows[1]["content"]

    def agent_model(self, agent_id: str) -> tuple[str, str, str | None] | None:
        """Return the provider, model and thinking effort picked for an agent, if any."""
        with self._connect() as db:
            row = db.execute(
                "SELECT provider, model, effort FROM agent_models WHERE agent_id = ?", (agent_id,)
            ).fetchone()
        return (row["provider"], row["model"], row["effort"]) if row else None

    def agent_settings(self, agent_id: str) -> AgentSettings:
        """Return the name, avatar and figure overrides stored for an agent."""
        with self._connect() as db:
            row = db.execute(
                "SELECT name, avatar, figure FROM agent_settings WHERE agent_id = ?", (agent_id,)
            ).fetchone()
        return AgentSettings(row["name"], row["avatar"], row["figure"]) if row else AgentSettings()

    def set_agent_name(self, agent_id: str, name: str) -> None:
        """Store a display name for an agent, keeping its avatar."""
        with self._connect() as db:
            db.execute(
                "INSERT INTO agent_settings (agent_id, name) VALUES (?, ?) "
                "ON CONFLICT(agent_id) DO UPDATE SET name = excluded.name",
                (agent_id, name),
            )

    def set_agent_avatar(self, agent_id: str, avatar: str) -> None:
        """Store the avatar file extension for an agent, keeping its name."""
        with self._connect() as db:
            db.execute(
                "INSERT INTO agent_settings (agent_id, avatar) VALUES (?, ?) "
                "ON CONFLICT(agent_id) DO UPDATE SET avatar = excluded.avatar",
                (agent_id, avatar),
            )

    def clear_agent_avatar(self, agent_id: str) -> None:
        """Forget the avatar file extension for an agent."""
        with self._connect() as db:
            db.execute("UPDATE agent_settings SET avatar = NULL WHERE agent_id = ?", (agent_id,))

    def set_agent_figure(self, agent_id: str, figure: str) -> None:
        """Store the figure a person picked for an agent, keeping its name and avatar."""
        with self._connect() as db:
            db.execute(
                "INSERT INTO agent_settings (agent_id, figure) VALUES (?, ?) "
                "ON CONFLICT(agent_id) DO UPDATE SET figure = excluded.figure",
                (agent_id, figure),
            )

    def set_agent_model(
        self, agent_id: str, provider: str, model: str, effort: str | None = None
    ) -> None:
        """Pick the provider, model and thinking effort an agent runs on."""
        with self._connect() as db:
            db.execute(
                "INSERT INTO agent_models (agent_id, provider, model, effort) VALUES (?, ?, ?, ?) "
                "ON CONFLICT(agent_id) DO UPDATE SET provider = excluded.provider, "
                "model = excluded.model, effort = excluded.effort",
                (agent_id, provider, model, effort),
            )

    def oauth_client(self, issuer: str, redirect_uri: str) -> dict[str, Any] | None:
        """Return the client registered earlier with an authorization server."""
        with self._connect() as db:
            row = db.execute(
                "SELECT data FROM oauth_clients WHERE issuer = ? AND redirect_uri = ?",
                (issuer, redirect_uri),
            ).fetchone()
        return json.loads(row["data"]) if row else None

    def save_oauth_client(self, issuer: str, redirect_uri: str, data: dict[str, Any]) -> None:
        """Remember a client registration so we register only once per app."""
        with self._connect() as db:
            db.execute(
                "INSERT OR REPLACE INTO oauth_clients VALUES (?, ?, ?)",
                (issuer, redirect_uri, json.dumps(data)),
            )

    def save_connection(self, agent_id: str, tool_key: str, values: dict[str, Any]) -> None:
        """Connect an MCP tool to an agent, replacing earlier values."""
        with self._connect() as db:
            db.execute(
                "INSERT OR REPLACE INTO connections VALUES (?, ?, ?, ?)",
                (agent_id, tool_key, json.dumps(values), _now()),
            )

    def delete_connection(self, agent_id: str, tool_key: str) -> None:
        """Disconnect an MCP tool from an agent."""
        with self._connect() as db:
            db.execute(
                "DELETE FROM connections WHERE agent_id = ? AND tool_key = ?", (agent_id, tool_key)
            )
            db.execute(
                "DELETE FROM allowed_tools WHERE agent_id = ? AND app_key = ?",
                (agent_id, tool_key),
            )

    def connections(self, agent_id: str) -> dict[str, dict[str, Any]]:
        """Return an agent's connected tools with their stored values."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT tool_key, vals FROM connections WHERE agent_id = ? ORDER BY created_at",
                (agent_id,),
            ).fetchall()
        return {row["tool_key"]: json.loads(row["vals"]) for row in rows}

    def add_fal_order(
        self, key: str, agent_id: str, endpoint_id: str, values: dict[str, Any]
    ) -> None:
        """Remember a paid order before it is sent."""
        with self._connect() as db:
            db.execute(
                "INSERT INTO fal_orders (key, agent_id, endpoint_id, input, created_at) "
                "VALUES (?, ?, ?, ?, ?)",
                (key, agent_id, endpoint_id, json.dumps(values), _now()),
            )

    def set_fal_order(self, key: str, status: str, handles: dict[str, str] | None = None) -> None:
        """Store the state of an order and, once known, its job number and addresses."""
        with self._connect() as db:
            db.execute(
                "UPDATE fal_orders SET status = ?, handles = COALESCE(?, handles) WHERE key = ?",
                (status, json.dumps(handles) if handles else None, key),
            )

    def fal_order_status(self, key: str) -> str | None:
        """Return the state of one order."""
        with self._connect() as db:
            row = db.execute("SELECT status FROM fal_orders WHERE key = ?", (key,)).fetchone()
        return row["status"] if row else None

    def fal_orders(
        self, agent_id: str | None = None, status: str | None = None
    ) -> list[dict[str, Any]]:
        """Return the orders of one bot or of all, oldest first."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT * FROM fal_orders WHERE (? IS NULL OR agent_id = ?) "
                "AND (? IS NULL OR status = ?) ORDER BY created_at",
                (agent_id, agent_id, status, status),
            ).fetchall()
        return [
            {**row, "input": json.loads(row["input"]), "handles": json.loads(row["handles"])}
            for row in map(dict, rows)
        ]

    def create_flag(
        self,
        agent_id: str,
        *,
        kind: str,
        topic: str,
        description: str,
        suggestion: str | None = None,
        source: str | None = None,
    ) -> KnowledgeFlag:
        """Store a new open knowledge flag reported by a bot and return it."""
        now = _now()
        with self._connect() as db:
            cursor = db.execute(
                "INSERT INTO knowledge_flags (agent_id, kind, topic, description, suggestion, "
                "source, status, curator_note, created_at, resolved_at) "
                "VALUES (?, ?, ?, ?, ?, ?, 'offen', NULL, ?, NULL)",
                (agent_id, kind, topic, description, suggestion, source, now),
            )
            flag_id = int(cursor.lastrowid or 0)
        return KnowledgeFlag(
            id=flag_id,
            agent_id=agent_id,
            kind=kind,
            topic=topic,
            description=description,
            suggestion=suggestion,
            source=source,
            status="offen",
            curator_note=None,
            created_at=now,
            resolved_at=None,
        )

    def get_flag(self, flag_id: int) -> KnowledgeFlag | None:
        """Return one knowledge flag, or None if it does not exist."""
        with self._connect() as db:
            row = db.execute("SELECT * FROM knowledge_flags WHERE id = ?", (flag_id,)).fetchone()
        return _flag(row) if row else None

    def list_flags(self, status: str | None = None) -> list[KnowledgeFlag]:
        """Return knowledge flags, optionally filtered by status, newest first."""
        query = "SELECT * FROM knowledge_flags"
        params: tuple[str, ...] = ()
        if status is not None:
            query += " WHERE status = ?"
            params = (status,)
        query += " ORDER BY id DESC"
        with self._connect() as db:
            rows = db.execute(query, params).fetchall()
        return [_flag(row) for row in rows]

    def count_flags(self, status: str | None = None) -> int:
        """Return the number of knowledge flags, optionally of one status."""
        query = "SELECT COUNT(*) AS total FROM knowledge_flags"
        params: tuple[str, ...] = ()
        if status is not None:
            query += " WHERE status = ?"
            params = (status,)
        with self._connect() as db:
            row = db.execute(query, params).fetchone()
        return int(row["total"]) if row else 0

    def set_flag_status(
        self, flag_id: int, status: str, *, note: str | None = None
    ) -> KnowledgeFlag | None:
        """Resolve or reopen a flag; resolving sets resolved_at, reopening clears it."""
        resolved_at = _now() if status != "offen" else None
        with self._connect() as db:
            if note is None:
                db.execute(
                    "UPDATE knowledge_flags SET status = ?, resolved_at = ? WHERE id = ?",
                    (status, resolved_at, flag_id),
                )
            else:
                db.execute(
                    "UPDATE knowledge_flags SET status = ?, curator_note = ?, resolved_at = ? "
                    "WHERE id = ?",
                    (status, note, resolved_at, flag_id),
                )
        return self.get_flag(flag_id)

    def create_curator_run(self, run_id: str, *, started_at: str) -> CuratorRun:
        """Record the start of a curator run."""
        with self._connect() as db:
            db.execute(
                "INSERT INTO curator_runs (id, started_at, finished_at, status, summary, error) "
                "VALUES (?, ?, NULL, 'running', NULL, NULL)",
                (run_id, started_at),
            )
        return CuratorRun(run_id, started_at, None, "running", None, None)

    def finish_curator_run(
        self,
        run_id: str,
        *,
        status: str,
        summary: str | None = None,
        error: str | None = None,
        finished_at: str | None = None,
    ) -> CuratorRun | None:
        """Store the outcome of a curator run and return the updated run."""
        with self._connect() as db:
            db.execute(
                "UPDATE curator_runs SET finished_at = ?, status = ?, summary = ?, error = ? "
                "WHERE id = ?",
                (finished_at or _now(), status, summary, error, run_id),
            )
        return self.get_curator_run(run_id)

    def get_curator_run(self, run_id: str) -> CuratorRun | None:
        """Return one curator run, or None if it does not exist."""
        with self._connect() as db:
            row = db.execute("SELECT * FROM curator_runs WHERE id = ?", (run_id,)).fetchone()
        return _curator_run(row) if row else None

    def last_curator_run(self) -> CuratorRun | None:
        """Return the most recent curator run of any status, if any."""
        with self._connect() as db:
            row = db.execute(
                "SELECT * FROM curator_runs ORDER BY started_at DESC, rowid DESC LIMIT 1"
            ).fetchone()
        return _curator_run(row) if row else None

    def last_successful_curator_run(self) -> CuratorRun | None:
        """Return the most recent successful curator run, if any."""
        with self._connect() as db:
            row = db.execute(
                "SELECT * FROM curator_runs WHERE status = 'ok' "
                "ORDER BY started_at DESC, rowid DESC LIMIT 1"
            ).fetchone()
        return _curator_run(row) if row else None

    def add_knowledge_change(
        self,
        run_id: str,
        *,
        path: str,
        action: str,
        reason: str,
        source: str,
        before: str | None,
        after: str | None,
    ) -> KnowledgeChange:
        """Record one changed knowledge file of a curator run."""
        now = _now()
        with self._connect() as db:
            cursor = db.execute(
                "INSERT INTO knowledge_changes (run_id, path, action, reason, source, before, "
                "after, created_at, reverted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)",
                (run_id, path, action, reason, source, before, after, now),
            )
            change_id = int(cursor.lastrowid or 0)
        return KnowledgeChange(
            id=change_id,
            run_id=run_id,
            path=path,
            action=action,
            reason=reason,
            source=source,
            before=before,
            after=after,
            created_at=now,
            reverted_at=None,
        )

    def list_knowledge_changes(self, limit: int = 100) -> list[KnowledgeChange]:
        """Return recorded knowledge changes, newest first."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT * FROM knowledge_changes ORDER BY id DESC LIMIT ?", (limit,)
            ).fetchall()
        return [_change(row) for row in rows]

    def get_knowledge_change(self, change_id: int) -> KnowledgeChange | None:
        """Return one knowledge change, or None if it does not exist."""
        with self._connect() as db:
            row = db.execute(
                "SELECT * FROM knowledge_changes WHERE id = ?", (change_id,)
            ).fetchone()
        return _change(row) if row else None

    def mark_knowledge_change_reverted(self, change_id: int) -> KnowledgeChange | None:
        """Mark a knowledge change as reverted and return it."""
        with self._connect() as db:
            db.execute(
                "UPDATE knowledge_changes SET reverted_at = ? WHERE id = ?", (_now(), change_id)
            )
        return self.get_knowledge_change(change_id)

    def get_setting(self, key: str) -> str | None:
        """Return a stored app setting, or None when it was never set."""
        with self._connect() as db:
            row = db.execute("SELECT value FROM app_settings WHERE key = ?", (key,)).fetchone()
        return str(row["value"]) if row else None

    def set_setting(self, key: str, value: str) -> None:
        """Store an app setting, replacing an earlier value."""
        with self._connect() as db:
            db.execute(
                "INSERT INTO app_settings (key, value) VALUES (?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (key, value),
            )

    def list_messages(self, chat_id: str) -> list[dict[str, Any]]:
        """Return a chat's messages in order, including saved media, consults and approvals."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT role, content, error, media, consults, approvals, created_at FROM messages "
                "WHERE chat_id = ? ORDER BY id",
                (chat_id,),
            ).fetchall()
        messages: list[dict[str, Any]] = []
        for row in rows:
            item = dict(row)
            for field in ("media", "consults", "approvals"):
                raw = item.get(field)
                item[field] = json.loads(raw) if raw else None
            messages.append(item)
        return messages


# Der Bot macht erst weiter, wenn keine Karte dieser Antwort mehr offen ist.
def _open(batch: list[dict[str, Any]]) -> bool:
    return any(item["status"] == "pending" for item in batch)


# Die Karten gehören zur Nachricht des Bots und liegen deshalb bei ihr.
def _save_approvals(db: sqlite3.Connection, message_id: int, batch: list[dict[str, Any]]) -> None:
    db.execute(
        "UPDATE messages SET approvals = ? WHERE id = ?",
        (json.dumps(batch, ensure_ascii=False), message_id),
    )


# Ab hier: eine Zeile der Datenbank in das passende Objekt übersetzen. Kommt eine Spalte dazu, muss
# sie auch hier stehen.
def _chat(row: sqlite3.Row) -> Chat:
    return Chat(
        id=row["id"],
        agent_id=row["agent_id"],
        title=row["title"],
        thread_id=row["thread_id"],
        started=bool(row["started"]),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        engine=row["engine"],
    )


def _routine(row: sqlite3.Row) -> Routine:
    return Routine(
        id=row["id"],
        agent_id=row["agent_id"],
        name=row["name"],
        kind=row["kind"],
        prompt=row["prompt"],
        time=row["time"],
        enabled=bool(row["enabled"]),
        chat_id=row["chat_id"],
        last_run_at=row["last_run_at"],
        last_status=row["last_status"],
        last_message=row["last_message"],
        created_at=row["created_at"],
    )


def _goal_update(row: sqlite3.Row) -> GoalUpdateRecord:
    return GoalUpdateRecord(
        id=int(row["id"]),
        agent_id=row["agent_id"],
        slug=row["slug"],
        title=row["title"],
        done=row["done"],
        state=row["state"],
        needs_user=row["needs_user"],
        source=row["source"],
        routine_run_at=row["routine_run_at"],
        created_at=row["created_at"],
        answer=row["answer"],
    )


def _flag(row: sqlite3.Row) -> KnowledgeFlag:
    return KnowledgeFlag(
        id=int(row["id"]),
        agent_id=row["agent_id"],
        kind=row["kind"],
        topic=row["topic"],
        description=row["description"],
        suggestion=row["suggestion"],
        source=row["source"],
        status=row["status"],
        curator_note=row["curator_note"],
        created_at=row["created_at"],
        resolved_at=row["resolved_at"],
    )


def _curator_run(row: sqlite3.Row) -> CuratorRun:
    return CuratorRun(
        id=row["id"],
        started_at=row["started_at"],
        finished_at=row["finished_at"],
        status=row["status"],
        summary=row["summary"],
        error=row["error"],
    )


def _change(row: sqlite3.Row) -> KnowledgeChange:
    return KnowledgeChange(
        id=int(row["id"]),
        run_id=row["run_id"],
        path=row["path"],
        action=row["action"],
        reason=row["reason"],
        source=row["source"],
        before=row["before"],
        after=row["after"],
        created_at=row["created_at"],
        reverted_at=row["reverted_at"],
    )


# Der Titel eines neuen Chats ist der Anfang der ersten Nachricht.
def _title(text: str) -> str:
    line = " ".join(text.split())
    return line if len(line) <= 60 else line[:57].rstrip() + "…"
