"""A person's chat with one bot: send, continue after an approval, answer again.

These three start an answer and return it piece by piece. Which chats are answering right now is
known only here: a second message at the same time is refused, and the chat is free again after
every answer, even if it fails or the person leaves.
"""

import asyncio
import re
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping
from contextlib import aclosing
from dataclasses import replace
from typing import Any

from fastapi import HTTPException

from harness_api.answer_events import apply_event, media_item
from harness_api.approvals import Decision, card_changes
from harness_api.bot_turns import BotTurns, Turn
from harness_api.bots import Bots
from harness_api.goal_check import GoalCheck
from harness_api.heartbeat import HEARTBEAT_KIND
from harness_api.people import People, Person
from harness_api.sse import sse
from harness_api.store import Chat, Store

HISTORY_LIMIT = 12_000


class Conversations:
    """Runs the answers in all chats."""

    def __init__(
        self, store: Store, people: People, bots: Bots, turns: BotTurns, check: GoalCheck
    ) -> None:
        """Connect the chats with the bots that answer in them; `check` looks at their goals."""
        self.store = store
        self.people = people
        self.bots = bots
        self.turns = turns
        self.check = check
        # Ohne diese Liste könnte Python eine laufende Prüfung mittendrin wegräumen.
        self._checks: set[asyncio.Task[None]] = set()
        self._busy: set[str] = set()

    def get(self, chat_id: str) -> Chat:
        """Return a chat, or raise 404."""
        chat = self.store.get_chat(chat_id)
        if chat is None:
            raise HTTPException(404, "Chat nicht gefunden")
        return chat

    def is_answering(self, chat_id: str) -> bool:
        """Return whether a bot is answering in this chat right now."""
        return chat_id in self._busy

    def bot_is_answering(self, agent_id: str) -> bool:
        """Return whether a bot is answering in any chat right now."""
        return any(
            chat and chat.agent_id == agent_id
            for chat in map(self.store.get_chat, list(self._busy))
        )

    # Bei Anhängen sieht die Person nur die Namen, der Bot bekommt die Pfade.
    async def send(
        self,
        chat_id: str,
        content: str,
        files: list[str],
        language: str,
        *,
        attended: bool = True,
    ) -> AsyncIterator[str]:
        """Store a message and return the bot's answer as events."""
        chat = self._idle(chat_id)
        files = [f for f in files if re.fullmatch(r"uploads/[\w.\- ]+", f)]
        shown = engine_text = content
        if files:
            shown += "\n\nAnhang: " + ", ".join(f.removeprefix("uploads/") for f in files)
            engine_text += "\n\nAngehängte Dateien in deinem Ordner: " + ", ".join(
                f"./{f}" for f in files
            )
        history = self.store.list_messages(chat_id)
        self.store.add_message(chat_id, "user", shown)
        return await self._start(chat, engine_text, history, language=language, attended=attended)

    async def decide(
        self,
        chat_id: str,
        approval_id: str,
        person: Person,
        decision: Decision,
        args: Mapping[str, str],
        message: str,
        language: str,
        *,
        attended: bool = True,
    ) -> AsyncIterator[str]:
        """Store one decision; the turn continues once its whole batch is decided."""
        chat = self._idle(chat_id)
        # „Immer“ gilt für alle, die den Bot nutzen, und bleibt deshalb beim Besitzer.
        if decision == "always" and self.people.bot_owner(chat.agent_id) != person:
            raise HTTPException(403, "Das darf nur, wem der Bot gehört.")
        card = next(
            (
                item
                for item in self.store.pending_approvals()
                if item["chat_id"] == chat_id and item["id"] == approval_id
            ),
            None,
        )
        if card is None:
            raise HTTPException(409, "Diese Freigabe ist nicht mehr offen.")
        try:
            changes = card_changes(card, decision, args, message)
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        batch = self.store.decide_approval(chat_id, approval_id, changes)
        if batch is None:
            raise HTTPException(409, "Diese Freigabe ist nicht mehr offen.")
        if decision == "always":
            self.store.allow_tool(chat.agent_id, card["tool"], card["app_key"], card["action"])
        if any(item["status"] == "pending" for item in batch):
            return _nothing_to_say()
        # Hielt ein Lauf an einem Ziel an, braucht der Bot danach wieder das Tool für die Meldung.
        heartbeat = any(
            item.kind == HEARTBEAT_KIND and item.chat_id == chat_id
            for item in self.store.list_routines(chat.agent_id)
        )
        check = self.check.watch(chat.agent_id) if heartbeat else None
        answer = await self._start(
            chat,
            "",
            [],
            language=language,
            batch=batch,
            heartbeat=heartbeat,
            attended=attended,
        )
        return self._then(answer, check) if check else answer

    # Die Person soll auf die Prüfung nicht warten, darum läuft sie nach der Antwort für sich. Auch
    # wer das Fenster vorher schließt, soll kein ungeprüftes Ziel hinterlassen.
    async def _then(
        self, answer: AsyncIterator[str], check: Callable[[], Awaitable[None]]
    ) -> AsyncIterator[str]:
        """Pass on the answer, then check the goals in the background."""
        try:
            async with aclosing(answer) as events:
                async for event in events:
                    yield event
        finally:
            task = asyncio.ensure_future(check())
            self._checks.add(task)
            task.add_done_callback(self._checks.discard)

    # Nach einer Freigabe geht das nicht, weil die Aktion schon ausgeführt sein kann und sonst
    # doppelt liefe.
    async def regenerate(self, chat_id: str, language: str) -> AsyncIterator[str]:
        """Drop the last answer and return a new one to the same question."""
        chat = self._idle(chat_id)
        messages = self.store.list_messages(chat_id)
        if any(item["approvals"] for item in messages[-2:]):
            raise HTTPException(
                409, "Nach einer Freigabe kann die Antwort nicht neu erzeugt werden."
            )
        question = self.store.drop_last_answer(chat_id)
        if question is None:
            raise HTTPException(409, "Es gibt keine Antwort zum Neu-Erzeugen")
        history = self.store.list_messages(chat_id)[:-1]
        text = f"Bitte beantworte meine letzte Nachricht noch einmal neu und anders:\n{question}"
        return await self._start(chat, text, history, language=language)

    # Tägliche Läufe haben niemanden, der zusieht. Sie warten auf das Ende der Antwort.
    async def run(
        self, chat: Chat, message: str, heartbeat: bool = False
    ) -> tuple[str, str | None]:
        """Run one turn to completion in a chat and return its stored answer and error."""
        async for _ in await self._start(chat, message, [], heartbeat=heartbeat, attended=False):
            pass
        messages = self.store.list_messages(chat.id)
        if not messages:
            return "", "Keine Antwort erhalten"
        last = messages[-1]
        error = last.get("error")
        return str(last.get("content") or ""), str(error) if error else None

    def _idle(self, chat_id: str) -> Chat:
        """Return a chat in which nobody answers right now, or raise 404 or 409."""
        chat = self.get(chat_id)
        if self.is_answering(chat_id):
            raise HTTPException(409, "Der Agent antwortet in diesem Chat noch")
        return chat

    # Der Chat gilt ab hier als beschäftigt. Frei gibt ihn das Ende der Antwort oder, wenn sie gar
    # nicht erst beginnt, diese Funktion.
    async def _start(
        self,
        chat: Chat,
        message: str,
        history: list[dict[str, Any]],
        *,
        language: str = "de",
        batch: list[dict[str, Any]] | None = None,
        heartbeat: bool = False,
        attended: bool = True,
    ) -> AsyncIterator[str]:
        """Occupy the chat, prepare the turn and return its events."""
        self._busy.add(chat.id)
        try:
            provider = self.turns.provider(chat.agent_id)
            turn = await self._prepare(
                chat,
                provider,
                message,
                history,
                language=language,
                batch=batch,
                heartbeat=heartbeat,
                attended=attended,
            )
        except BaseException:
            self._busy.discard(chat.id)
            raise
        return self._stream(chat.id, provider, turn)

    async def _prepare(
        self,
        chat: Chat,
        provider: str,
        message: str,
        history: list[dict[str, Any]],
        *,
        language: str,
        batch: list[dict[str, Any]] | None,
        heartbeat: bool,
        attended: bool,
    ) -> Turn:
        """Prepare one chat turn; after a change of provider the bot starts afresh."""
        person = self.people.chat_person(chat.id, chat.agent_id)
        # Der Bot soll die Person kennen, mit der er spricht, nicht nur seinen Besitzer.
        profile = replace(self.bots.get(chat.agent_id), owner=person.name)
        if chat.started and chat.engine != provider:
            self.store.reset_thread(chat.id, force=True)
            chat = self.get(chat.id)
        if not chat.started:
            message = with_history(message, history)
        return await self.turns.prepare(
            profile,
            message,
            chat.thread_id,
            resume=chat.started,
            person=person,
            heartbeat=heartbeat,
            language=language,
            can_approve=True,
            attended=attended,
            batch=batch,
        )

    async def _stream(self, chat_id: str, provider: str, turn: Turn) -> AsyncIterator[str]:
        """Run a turn, forward its events and store the answer, even if the client leaves."""
        answer: list[str] = []
        media: list[dict[str, str]] = []
        consults: list[dict[str, str]] = []
        approvals: list[dict[str, Any]] = []
        error: str | None = "Abgebrochen"
        end: str | None = None
        try:
            async with aclosing(turn.engine.run(turn.request)) as events:
                async for event in events:
                    if event.kind == "thread":
                        self.store.set_thread(chat_id, event.text)
                        continue
                    if event.kind == "media":
                        item = media_item(event)
                        if item is not None:
                            media.append(item)
                            yield sse("media", item)
                        continue
                    if event.kind == "approval" and event.data:
                        approvals.append(event.data)
                        # The paused thread must survive even if the client leaves right now.
                        self.store.mark_started(chat_id, provider)
                        yield sse("approval", event.data)
                        continue
                    if event.kind == "consult":
                        data = event.data or {}
                        yield sse("consult", data)
                        if data.get("status") in ("done", "error"):
                            consults.append(consult_entry(data))
                        continue
                    error = apply_event(event, answer, error)
                    if event.kind == "done":
                        self.store.mark_started(chat_id, provider)
                    if event.kind in ("done", "error"):
                        end = sse(event.kind, {"text": event.text})
                        break
                    yield sse(event.kind, {"text": event.text})
        except asyncio.CancelledError:
            error = "Abgebrochen"
            raise
        finally:
            # Auch wenn das Speichern scheitert, etwa bei voller Festplatte, wird der Chat frei.
            # Sonst bliebe er bis zum Neustart gesperrt.
            try:
                self.store.add_message(
                    chat_id,
                    "assistant",
                    "".join(answer),
                    error,
                    media or None,
                    consults=consults or None,
                    approvals=approvals or None,
                )
                if error is not None and not turn.request.resume:
                    self.store.reset_thread(chat_id)
            finally:
                self._busy.discard(chat_id)
        # Erst jetzt melden: Wer das Ende hört, lädt gleich den gespeicherten Verlauf.
        if end:
            yield end


async def _nothing_to_say() -> AsyncIterator[str]:
    """End at once: other cards of the same turn are still open."""
    yield sse("done", {"text": ""})


def with_history(message: str, history: list[dict[str, Any]]) -> str:
    """Prefix a message with the chat so far, for a fresh thread after a model switch."""
    lines: list[str] = []
    for item in history:
        if item["error"] and not item["content"]:
            continue
        speaker = "Nutzer" if item["role"] == "user" else "Agent"
        lines.append(f"{speaker}: {item['content']}")
    transcript = "\n\n".join(lines)[-HISTORY_LIMIT:]
    if not any(item["role"] == "assistant" and item["content"] for item in history):
        return message
    return (
        "Bisheriger Verlauf dieses Chats (mit einem anderen Modell geführt):\n"
        f"<verlauf>\n{transcript}\n</verlauf>\n\nNeue Nachricht:\n{message}"
    )


def consult_entry(data: Mapping[str, str]) -> dict[str, str]:
    """Return the persisted fields of one finished consult event."""
    status = data.get("status", "")
    return {
        "id": data.get("id", ""),
        "agent_id": data.get("agent_id", ""),
        "name": data.get("name", ""),
        "question": data.get("question", ""),
        "answer": data.get("answer", ""),
        "status": "error" if status == "error" else "done",
    }
