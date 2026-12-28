"""What the harness remembers about bots that are members of a Slack workspace."""

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS slack_members (
    agent_id TEXT PRIMARY KEY,
    bot_token TEXT NOT NULL,
    app_token TEXT NOT NULL,
    code TEXT NOT NULL,
    slack_user TEXT
);
CREATE TABLE IF NOT EXISTS slack_chats (
    agent_id TEXT NOT NULL,
    channel TEXT NOT NULL,
    thread TEXT NOT NULL,
    chat_id TEXT NOT NULL,
    seen TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (agent_id, channel, thread)
);
"""


@dataclass(frozen=True)
class SlackMember:
    """A bot in Slack; `slack_user` is the only person it answers, None until they sent `code`."""

    agent_id: str
    bot_token: str
    app_token: str
    code: str
    slack_user: str | None = None


class SlackStore:
    """Keeps the Slack members and which Slack conversation belongs to which chat."""

    def __init__(self, path: Path) -> None:
        """Open the tables in the harness database."""
        self.path = path
        with self._connect() as db:
            db.executescript(SCHEMA)

    # Öffnet die Datenbank für einen Vorgang. Geht darin etwas schief, wird nichts gespeichert.
    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        db = sqlite3.connect(self.path)
        try:
            with db:
                yield db
        finally:
            db.close()

    def members(self) -> list[SlackMember]:
        """Return all bots that are in Slack."""
        with self._connect() as db:
            rows = db.execute(
                "SELECT agent_id, bot_token, app_token, code, slack_user FROM slack_members"
            ).fetchall()
        return [SlackMember(*row) for row in rows]

    def get(self, agent_id: str) -> SlackMember | None:
        """Return a bot's Slack membership."""
        return next((item for item in self.members() if item.agent_id == agent_id), None)

    # In einem anderen Workspace bedeuten die Kanäle etwas anderes, deshalb beginnt alles neu.
    def save(self, member: SlackMember) -> None:
        """Add a bot to Slack, replacing an earlier membership."""
        self.delete(member.agent_id)
        with self._connect() as db:
            db.execute(
                "INSERT INTO slack_members VALUES (?, ?, ?, ?, ?)",
                (
                    member.agent_id,
                    member.bot_token,
                    member.app_token,
                    member.code,
                    member.slack_user,
                ),
            )

    def set_user(self, agent_id: str, slack_user: str) -> None:
        """Remember the person the bot answers."""
        with self._connect() as db:
            db.execute(
                "UPDATE slack_members SET slack_user = ? WHERE agent_id = ?",
                (slack_user, agent_id),
            )

    def delete(self, agent_id: str) -> None:
        """Forget a bot's Slack membership; its chats stay."""
        with self._connect() as db:
            db.execute("DELETE FROM slack_members WHERE agent_id = ?", (agent_id,))
            db.execute("DELETE FROM slack_chats WHERE agent_id = ?", (agent_id,))

    def chat_id(self, agent_id: str, channel: str, thread: str) -> str | None:
        """Return the chat that belongs to a Slack conversation."""
        with self._connect() as db:
            row = db.execute(
                "SELECT chat_id FROM slack_chats WHERE agent_id = ? AND channel = ? AND thread = ?",
                (agent_id, channel, thread),
            ).fetchone()
        return row[0] if row else None

    def set_chat(self, agent_id: str, channel: str, thread: str, chat_id: str) -> None:
        """Continue a Slack conversation in this chat from now on."""
        with self._connect() as db:
            db.execute(
                "INSERT OR REPLACE INTO slack_chats (agent_id, channel, thread, chat_id) "
                "VALUES (?, ?, ?, ?)",
                (agent_id, channel, thread, chat_id),
            )

    def seen(self, agent_id: str, channel: str, thread: str) -> str:
        """Return the id of the last message the bot answered, empty if there is none."""
        with self._connect() as db:
            row = db.execute(
                "SELECT seen FROM slack_chats WHERE agent_id = ? AND channel = ? AND thread = ?",
                (agent_id, channel, thread),
            ).fetchone()
        return row[0] if row else ""

    def set_seen(self, agent_id: str, channel: str, thread: str, message: str) -> None:
        """Remember up to which message the bot knows a Slack conversation."""
        with self._connect() as db:
            db.execute(
                "UPDATE slack_chats SET seen = ? WHERE agent_id = ? AND channel = ? AND thread = ?",
                (message, agent_id, channel, thread),
            )
