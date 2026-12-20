"""SQLite storage for chats and their messages."""

import json
import sqlite3
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

SCHEMA = """
CREATE TABLE IF NOT EXISTS chats (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    title TEXT NOT NULL,
    session_id TEXT NOT NULL,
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
    avatar TEXT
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
"""

NEW_CHAT_TITLE = "Neuer Chat"


@dataclass(frozen=True)
class AgentSettings:
    """Per-agent overrides kept outside the agent's workspace."""

    name: str | None = None
    avatar: str | None = None


@dataclass(frozen=True)
class Chat:
    """A conversation between a person and one agent."""

    id: str
    agent_id: str
    title: str
    session_id: str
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
            if "engine" not in columns:
                db.execute("ALTER TABLE chats ADD COLUMN engine TEXT NOT NULL DEFAULT ''")
            model_columns = {row["name"] for row in db.execute("PRAGMA table_info(agent_models)")}
            if "effort" not in model_columns:
                db.execute("ALTER TABLE agent_models ADD COLUMN effort TEXT")
            message_columns = {row["name"] for row in db.execute("PRAGMA table_info(messages)")}
            if "media" not in message_columns:
                db.execute("ALTER TABLE messages ADD COLUMN media TEXT")

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        db = sqlite3.connect(self.path)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        try:
            with db:
                yield db
        finally:
            db.close()

    def create_chat(self, agent_id: str) -> Chat:
        """Create an empty chat with a fresh engine session id."""
        now = _now()
        chat = Chat(str(uuid.uuid4()), agent_id, NEW_CHAT_TITLE, str(uuid.uuid4()), False, now, now)
        with self._connect() as db:
            db.execute(
                "INSERT INTO chats (id, agent_id, title, session_id, started, created_at, "
                "updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (chat.id, agent_id, chat.title, chat.session_id, 0, now, now),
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
    ) -> None:
        """Append a message and touch the chat; the first user message names the chat."""
        now = _now()
        media_json = json.dumps(media, ensure_ascii=False) if media else None
        with self._connect() as db:
            db.execute(
                "INSERT INTO messages (chat_id, role, content, error, media, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (chat_id, role, content, error, media_json, now),
            )
            db.execute("UPDATE chats SET updated_at = ? WHERE id = ?", (now, chat_id))
            if role == "user":
                db.execute(
                    "UPDATE chats SET title = ? WHERE id = ? AND title = ?",
                    (_title(content), chat_id, NEW_CHAT_TITLE),
                )

    def mark_started(self, chat_id: str, engine: str) -> None:
        """Record that the engine session exists and later turns must resume it."""
        with self._connect() as db:
            db.execute("UPDATE chats SET started = 1, engine = ? WHERE id = ?", (engine, chat_id))

    def set_session(self, chat_id: str, session_id: str) -> None:
        """Store the session id an engine assigned itself."""
        with self._connect() as db:
            db.execute("UPDATE chats SET session_id = ? WHERE id = ?", (session_id, chat_id))

    def reset_session(self, chat_id: str, force: bool = False) -> None:
        """Give a chat a fresh engine session: after a failed first turn or a model switch."""
        query = "UPDATE chats SET session_id = ?, started = 0 WHERE id = ?"
        with self._connect() as db:
            db.execute(query if force else query + " AND started = 0", (str(uuid.uuid4()), chat_id))

    def rename_chat(self, chat_id: str, title: str) -> None:
        """Give a chat a new title."""
        with self._connect() as db:
            db.execute("UPDATE chats SET title = ? WHERE id = ?", (title, chat_id))

    def delete_chats(self, agent_id: str) -> None:
        """Delete all chats of one agent."""
        with self._connect() as db:
            db.execute("DELETE FROM chats WHERE agent_id = ?", (agent_id,))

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
            db.execute("DELETE FROM routines WHERE agent_id = ?", (agent_id,))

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
        """Return the name and avatar overrides stored for an agent."""
        with self._connect() as db:
            row = db.execute(
                "SELECT name, avatar FROM agent_settings WHERE agent_id = ?", (agent_id,)
            ).fetchone()
        return AgentSettings(row["name"], row["avatar"]) if row else AgentSettings()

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

    def connections(self, agent_id: str) -> dict[str, dict[str, Any]]:
        """Return an agent's connected tools with their stored values."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT tool_key, vals FROM connections WHERE agent_id = ? ORDER BY created_at",
                (agent_id,),
            ).fetchall()
        return {row["tool_key"]: json.loads(row["vals"]) for row in rows}

    def list_messages(self, chat_id: str) -> list[dict[str, Any]]:
        """Return a chat's messages in order, including the saved media list."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT role, content, error, media, created_at FROM messages "
                "WHERE chat_id = ? ORDER BY id",
                (chat_id,),
            ).fetchall()
        messages: list[dict[str, Any]] = []
        for row in rows:
            item = dict(row)
            raw = item.get("media")
            item["media"] = json.loads(raw) if raw else None
            messages.append(item)
        return messages


def _chat(row: sqlite3.Row) -> Chat:
    return Chat(
        id=row["id"],
        agent_id=row["agent_id"],
        title=row["title"],
        session_id=row["session_id"],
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


def _title(text: str) -> str:
    line = " ".join(text.split())
    return line if len(line) <= 60 else line[:57].rstrip() + "…"
