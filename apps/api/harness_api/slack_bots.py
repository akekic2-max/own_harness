"""Bots as members of a Slack workspace: receive messages, let the bot answer, send it back."""

import asyncio
import logging
import secrets
from collections import defaultdict, deque
from collections.abc import AsyncIterator, Awaitable, Callable, Coroutine
from contextlib import suppress
from dataclasses import dataclass
from typing import Any

from fastapi import HTTPException
from slack_sdk.errors import SlackApiError
from slack_sdk.socket_mode.aiohttp import SocketModeClient
from slack_sdk.socket_mode.async_client import AsyncBaseSocketModeClient
from slack_sdk.socket_mode.request import SocketModeRequest
from slack_sdk.socket_mode.response import SocketModeResponse
from slack_sdk.web.async_client import AsyncWebClient

from harness_api.bots import Bots
from harness_api.conversations import Conversations
from harness_api.library import find_library_file
from harness_api.people import People
from harness_api.slack_message import (
    SlackDecision,
    SlackMessage,
    answer_text,
    approval_blocks,
    approval_title,
    pending,
    read_decision,
    read_message,
    split_text,
    with_thread,
)
from harness_api.slack_place import Place
from harness_api.slack_store import SlackMember, SlackStore
from harness_api.store import Store

logger = logging.getLogger(__name__)

WORKING = "Ich arbeite daran …"
ASK_FOR_CODE = "Schick mir bitte zuerst als Direktnachricht den Code, der in der Harness steht."
LINKED = "Hallo! Ab jetzt antworte ich dir hier und in Kanälen, in die du mich einlädst."
NOT_FOR_YOU = "Ich antworte hier nur der Person, die mich eingerichtet hat."
RESTING = "Ich bin gerade pausiert."
FAILED = "Das hat nicht geklappt. Bitte versuche es noch einmal."
EXPIRED = "Diese Freigabe ist nicht mehr offen."
MORE_CARDS = "Ich warte noch auf deine Antwort bei den anderen Freigaben."
INTERRUPTED = "Ich wurde unterbrochen, weil die Harness beendet wurde."
# Hier wäre „versuche es noch einmal“ falsch: Eine erlaubte Aktion ist schon ausgeführt.
UNDELIVERED = (
    "Ich bin fertig, konnte aber nicht alles hierher schicken. Du findest es in der Harness."
)
RESULTS = {"rejected": "Abgelehnt", "expired": "Abgelaufen", "responded": "Beantwortet"}

TEMPORARY_ERRORS = {
    "ratelimited",
    "internal_error",
    "fatal_error",
    "service_unavailable",
    "request_timeout",
}
STOP_SECONDS = 5


def web_client(token: str) -> AsyncWebClient:
    """Return the client for calls to Slack."""
    return AsyncWebClient(token=token)


# Slack antwortet auch bei eigenen Störungen mit einem Fehler. Der sagt nichts über den Schlüssel.
def rejection(error: SlackApiError) -> str | None:
    """Return why Slack rejects a key, or None if Slack only has trouble right now."""
    data = error.response.data
    reason = data.get("error") if isinstance(data, dict) else None
    return None if reason in TEMPORARY_ERRORS else reason


@dataclass
class Line:
    """The open connection of one bot to Slack."""

    socket: SocketModeClient
    web: AsyncWebClient
    bot_user: str
    connecting: asyncio.Task[None]


class SlackBots:
    """Keeps every bot that is in Slack connected and answers its messages."""

    def __init__(
        self, members: SlackStore, store: Store, people: People, bots: Bots, chats: Conversations
    ) -> None:
        """Connect Slack with the chats of the harness."""
        self.members = members
        self.store = store
        self.people = people
        self.bots = bots
        self.chats = chats
        self._lines: dict[str, Line] = {}
        self._starting: set[asyncio.Task[None]] = set()
        self._answers: set[asyncio.Task[None]] = set()
        # In einem Chat läuft immer nur eine Antwort. Wer inzwischen schreibt oder klickt, wartet.
        self._turns: defaultdict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
        # Geht eine Bestätigung verloren, schickt Slack dieselbe Nachricht noch einmal.
        self._accepted: deque[tuple[str, str, str]] = deque(maxlen=1000)

    # Jeder Bot startet für sich. Ist Slack gerade nicht erreichbar, hält das die App nicht auf.
    def start(self) -> None:
        """Connect all bots that are in Slack."""
        for member in self.members.members():
            if member.agent_id in self.bots.profiles:
                task = asyncio.create_task(self._start(member))
                self._starting.add(task)
                task.add_done_callback(self._starting.discard)

    async def stop(self) -> None:
        """Close all connections."""
        for task in [*self._starting, *self._answers]:
            task.cancel()
        # Laufende Antworten sagen in Slack noch, dass sie abbrechen.
        if self._answers:
            await asyncio.wait(self._answers, timeout=STOP_SECONDS)
        for agent_id in list(self._lines):
            await self._close(agent_id)

    # Slack prüft beide Schlüssel, bevor etwas gespeichert wird.
    async def add(
        self, agent_id: str, bot_token: str, app_token: str, user: str | None = None
    ) -> None:
        """Make a bot a member of the workspace these tokens belong to.

        `user` is the person it answers; without it, they prove themselves with the code.

        Raises:
            SlackApiError: Slack rejects one of the tokens.

        """
        web = web_client(bot_token)
        bot_user = (await web.auth_test())["user_id"]
        await web.apps_connections_open(app_token=app_token)
        await self._close(agent_id)
        member = SlackMember(agent_id, bot_token, app_token, secrets.token_hex(4), user)
        self.members.save(member)
        self._open(member, web, bot_user)
        # Der Gruß öffnet das Gespräch, damit man den Bot in Slack nicht erst suchen muss.
        if user:
            with suppress(Exception):
                await Place(web, user, "").post(LINKED)

    async def remove(self, agent_id: str) -> None:
        """Take a bot out of Slack."""
        await self._close(agent_id)
        self.members.delete(agent_id)

    async def is_online(self, agent_id: str) -> bool:
        """Return whether the bot can receive messages right now."""
        line = self._lines.get(agent_id)
        return line is not None and await line.socket.is_connected()

    # Ohne Netz versucht es der Bot weiter. Einen abgelehnten Schlüssel macht Warten nicht gültig.
    async def _start(self, member: SlackMember) -> None:
        web = web_client(member.bot_token)
        wait = 5
        while True:
            try:
                bot_user = (await web.auth_test())["user_id"]
                break
            except Exception as error:  # noqa: BLE001 - any network failure is worth another try
                if isinstance(error, SlackApiError) and rejection(error):
                    logger.warning("Slack rejected the token of %s", member.agent_id, exc_info=True)
                    return
                await asyncio.sleep(wait)
                wait = min(wait * 2, 300)
        # Inzwischen kann jemand den Bot entfernt oder neu verbunden haben.
        if self.members.get(member.agent_id) == member and member.agent_id not in self._lines:
            self._open(member, web, bot_user)

    def _open(self, member: SlackMember, web: AsyncWebClient, bot_user: str) -> None:
        socket = SocketModeClient(app_token=member.app_token, web_client=web)

        # Slack erwartet sofort eine Bestätigung, sonst schickt es die Nachricht noch einmal. Die
        # Antwort des Bots läuft deshalb daneben.
        async def receive(client: AsyncBaseSocketModeClient, request: SocketModeRequest) -> None:
            await client.send_socket_mode_response(SocketModeResponse(request.envelope_id))
            line = self._lines.get(member.agent_id)
            if line is None:
                return
            if request.type == "events_api":
                message = read_message(request.payload["event"], bot_user)
                if (
                    message
                    and self._is_meant(member.agent_id, message)
                    and self._is_new(member.agent_id, message)
                ):
                    self._run(self._handle(member.agent_id, line, message))
            elif request.type == "interactive":
                decision = read_decision(request.payload)
                if decision:
                    self._run(self._decide(member.agent_id, line, decision))

        socket.socket_mode_request_listeners.append(receive)
        connecting = asyncio.create_task(socket.connect())
        self._lines[member.agent_id] = Line(socket, web, bot_user, connecting)

    async def _close(self, agent_id: str) -> None:
        line = self._lines.pop(agent_id, None)
        if line is None:
            return
        line.connecting.cancel()
        with suppress(Exception, asyncio.CancelledError):
            await line.connecting
        await line.socket.close()

    # Ohne diesen Verweis kann Python eine laufende Antwort vorzeitig verwerfen.
    def _run(self, work: Coroutine[Any, Any, None]) -> None:
        task = asyncio.create_task(work)
        self._answers.add(task)
        task.add_done_callback(self._answers.discard)

    # In Kanälen antwortet der Bot ohne Erwähnung nur seiner Person und nur in Threads, in denen sie
    # ihn schon angesprochen hat. Bei allem anderen schweigt er, sonst stört er fremde Gespräche.
    def _is_meant(self, agent_id: str, message: SlackMessage) -> bool:
        """Return whether a message is for the bot, even if it does not mention it."""
        if message.addressed:
            return True
        member = self.members.get(agent_id)
        return (
            member is not None
            and message.user == member.slack_user
            and self.members.chat_id(agent_id, message.channel, message.thread) is not None
        )

    def _is_new(self, agent_id: str, message: SlackMessage) -> bool:
        """Accept a message once; a repeated one must not be answered again."""
        key = (agent_id, message.channel, message.ts)
        if key in self._accepted:
            return False
        self._accepted.append(key)
        return True

    async def _handle(self, agent_id: str, line: Line, message: SlackMessage) -> None:
        """Answer one message; a failure must not end the connection."""
        place = Place(line.web, message.channel, message.thread)
        try:
            if self._is_code(agent_id, message):
                self.members.set_user(agent_id, message.user)
                await place.post(LINKED)
                return
            refusal = self._refusal(agent_id, message)
            if refusal:
                await place.post(refusal)
                return
            chat_id = self._chat(agent_id, message)
            async with self._turns[chat_id]:
                text = await self._question(agent_id, line, message)

                async def begin() -> AsyncIterator[str]:
                    # Angebote für Routinen brauchen eine Karte, die es in Slack nicht gibt.
                    answer = await self.chats.send(chat_id, text, [], "de", attended=False)
                    # Ein Fehler hier darf die Antwort nicht aufhalten, sonst bliebe der Chat
                    # gesperrt. Schlimmstenfalls liest der Bot im Thread etwas doppelt.
                    with suppress(Exception):
                        self.members.set_seen(agent_id, message.channel, message.thread, message.ts)
                    return answer

                await self._answer(agent_id, place, chat_id, begin)
        except Exception:
            logger.exception("Could not answer a Slack message for %s", agent_id)
            with suppress(Exception):
                await place.post(FAILED)

    # Nur wem der Bot in Slack antwortet, darf hier etwas erlauben. Alle anderen Klicks verfallen.
    async def _decide(self, agent_id: str, line: Line, decision: SlackDecision) -> None:
        """Carry out a click on an approval card and continue the answer."""
        member = self.members.get(agent_id)
        chat = self.store.get_chat(decision.chat_id)
        if member is None or decision.user != member.slack_user or self.people.is_resting(agent_id):
            return
        if chat is None or chat.agent_id != agent_id:
            return
        place = Place(line.web, decision.channel, decision.thread)

        async def begin() -> AsyncIterator[str]:
            answer = await self.chats.decide(
                chat.id,
                decision.approval_id,
                self.people.bot_owner(agent_id),
                "approved" if decision.allowed else "rejected",
                {},
                "",
                "de",
                attended=False,
            )
            # Eine Karte, die sich nicht ändern lässt, darf die Antwort nicht aufhalten.
            with suppress(Exception):
                await place.close_card(decision.card, self._result(decision))
            return answer

        try:
            async with self._turns[chat.id]:
                if self._is_open(decision):
                    await self._answer(agent_id, place, chat.id, begin)
                else:
                    await place.close_card(decision.card, self._result(decision))
        except Exception:
            logger.exception("Could not carry out a Slack approval for %s", agent_id)
            with suppress(Exception):
                await place.post(FAILED)

    def _is_code(self, agent_id: str, message: SlackMessage) -> bool:
        """Return whether the person proves with this message that the bot is theirs."""
        member = self.members.get(agent_id)
        return (
            member is not None
            and member.slack_user is None
            and message.direct
            and secrets.compare_digest(message.text.encode(), member.code.encode())
        )

    # Der Bot kennt Firmenwissen und verbundene Apps. Deshalb antwortet er nur der Person, die ihn
    # hinzugefügt hat, und nicht jedem im Workspace.
    def _refusal(self, agent_id: str, message: SlackMessage) -> str | None:
        """Return what to say instead of an answer, or None if the person may ask."""
        member = self.members.get(agent_id)
        if member is None:
            return RESTING
        if member.slack_user is None:
            return ASK_FOR_CODE
        if message.user != member.slack_user:
            return NOT_FOR_YOU
        return RESTING if self.people.is_resting(agent_id) else None

    def _approval(self, decision: SlackDecision) -> dict[str, Any] | None:
        """Return the approval a card in Slack stands for."""
        return next(
            (
                item
                for item in self.store.approvals()
                if item["chat_id"] == decision.chat_id and item["id"] == decision.approval_id
            ),
            None,
        )

    def _is_open(self, decision: SlackDecision) -> bool:
        approval = self._approval(decision)
        return approval is not None and approval["status"] == "pending"

    # Entschieden werden kann auch in der Harness. Die Karte zeigt, was wirklich gilt.
    def _result(self, decision: SlackDecision) -> str:
        """Return what a decided card says from now on."""
        approval = self._approval(decision)
        if approval is None:
            return EXPIRED
        return f"{RESULTS.get(approval['status'], 'Erlaubt')}: {approval_title(approval)}"

    async def _question(self, agent_id: str, line: Line, message: SlackMessage) -> str:
        """Return the text for the bot, with what is new in the thread."""
        if not message.in_thread:
            return message.text
        seen = self.members.seen(agent_id, message.channel, message.thread)
        replies: list[dict[str, Any]] = []
        pages = await line.web.conversations_replies(channel=message.channel, ts=message.thread)
        async for page in pages:
            replies.extend(page["messages"])
        return with_thread(message, replies, line.bot_user, seen)

    async def _answer(
        self,
        agent_id: str,
        place: Place,
        chat_id: str,
        begin: Callable[[], Awaitable[AsyncIterator[str]]],
    ) -> None:
        """Let the bot work and write its answer in place of a note."""
        note = await place.post(WORKING)
        try:
            before = self.store.list_messages(chat_id)
            async for _ in await begin():
                pass
        except HTTPException as error:
            await place.change(note, error.detail)
            return
        except asyncio.CancelledError:
            with suppress(Exception):
                await place.change(note, INTERRUPTED)
            raise
        except Exception:
            logger.exception("A Slack answer of %s failed", agent_id)
            await place.change(note, FAILED)
            return
        try:
            # Kam nichts dazu, wartet dieselbe Antwort noch auf Klicks bei anderen Karten.
            if len(self.store.list_messages(chat_id)) == len(before):
                await place.change(note, MORE_CARDS)
            else:
                await self._deliver(agent_id, place, chat_id, note)
        except Exception:
            logger.exception("Could not deliver a Slack answer of %s", agent_id)
            await place.post(UNDELIVERED)

    # Karten kommen vor Dateien. Scheitert eine Datei, kann man trotzdem noch entscheiden.
    async def _deliver(self, agent_id: str, place: Place, chat_id: str, note: str) -> None:
        """Write the stored answer with its cards and files."""
        stored = self.store.list_messages(chat_id)[-1]
        first, *rest = split_text(answer_text(stored))
        await place.change(note, first)
        for piece in rest:
            await place.post(piece)
        for approval in pending(stored):
            await place.post_card(approval_blocks(chat_id, approval), approval_title(approval))
        for item in stored["media"] or []:
            file = find_library_file(self.bots.workspace(agent_id), item["path"])
            if file:
                await place.upload(file)

    # Den Chat kann die Person auch in der Harness öffnen. Löscht sie ihn dort, beginnt ein neuer.
    def _chat(self, agent_id: str, message: SlackMessage) -> str:
        chat_id = self.members.chat_id(agent_id, message.channel, message.thread)
        if chat_id and self.store.get_chat(chat_id):
            return chat_id
        chat = self.store.create_chat(agent_id)
        self.people.assign("chat", chat.id, self.people.bot_owner(agent_id))
        self.members.set_chat(agent_id, message.channel, message.thread, chat.id)
        return chat.id
