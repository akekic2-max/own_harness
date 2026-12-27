"""Bots as members of a Slack workspace: receive messages, let the bot answer, send it back."""

import asyncio
import logging
import secrets
from collections.abc import AsyncIterator, Coroutine
from contextlib import suppress
from dataclasses import dataclass
from pathlib import Path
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
TROUBLE = {"ratelimited", "internal_error", "fatal_error", "service_unavailable", "request_timeout"}
MORE_CARDS = "Ich warte noch auf deine Antwort bei den anderen Freigaben."


def web_client(token: str) -> AsyncWebClient:
    """Return the client for calls to Slack."""
    return AsyncWebClient(token=token)


# Slack antwortet auch bei eigenen Störungen mit einem Fehler. Der sagt nichts über den Schlüssel.
def rejection(error: SlackApiError) -> str | None:
    """Return why Slack rejects a key, or None if Slack only has trouble right now."""
    data = error.response.data
    reason = data.get("error") if isinstance(data, dict) else None
    return None if reason in TROUBLE else reason


@dataclass
class Line:
    """The open connection of one bot to Slack."""

    socket: SocketModeClient
    web: AsyncWebClient
    bot_user: str
    connecting: asyncio.Task[None]


@dataclass(frozen=True)
class Place:
    """The Slack conversation an answer goes to."""

    web: AsyncWebClient
    channel: str
    thread: str

    async def post(self, text: str) -> str:
        """Write a message and return its id."""
        posted = await self.web.chat_postMessage(
            channel=self.channel, thread_ts=self.thread or None, markdown_text=text
        )
        return posted["ts"]

    async def post_card(self, blocks: list[dict[str, Any]], notification: str) -> None:
        """Write a message with buttons."""
        await self.web.chat_postMessage(
            channel=self.channel, thread_ts=self.thread or None, blocks=blocks, text=notification
        )

    async def change(self, message: str, text: str) -> None:
        """Replace a text the bot wrote."""
        await self.web.chat_update(channel=self.channel, ts=message, markdown_text=text)

    # Ohne die leere Liste blieben die Knöpfe stehen.
    async def close_card(self, message: str, result: str) -> None:
        """Replace a card and its buttons with what was decided."""
        await self.web.chat_update(channel=self.channel, ts=message, text=result, blocks=[])

    async def upload(self, file: Path) -> None:
        """Send a picture or video."""
        await self.web.files_upload_v2(
            file=str(file),
            filename=file.name,
            channel=self.channel,
            thread_ts=self.thread or None,
        )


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
        for agent_id in list(self._lines):
            await self._close(agent_id)

    # Slack prüft beide Schlüssel, bevor etwas gespeichert wird.
    async def add(self, agent_id: str, bot_token: str, app_token: str) -> None:
        """Make a bot a member of the workspace these tokens belong to.

        Raises:
            SlackApiError: Slack rejects one of the tokens.

        """
        web = web_client(bot_token)
        bot_user = (await web.auth_test())["user_id"]
        await web.apps_connections_open(app_token=app_token)
        await self._close(agent_id)
        member = SlackMember(agent_id, bot_token, app_token, secrets.token_hex(4))
        self.members.save(member)
        self._open(member, web, bot_user)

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
                if message:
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
        with suppress(asyncio.CancelledError):
            await line.connecting
        await line.socket.close()

    # Ohne diesen Verweis kann Python eine laufende Antwort vorzeitig verwerfen.
    def _run(self, work: Coroutine[Any, Any, None]) -> None:
        task = asyncio.create_task(work)
        self._answers.add(task)
        task.add_done_callback(self._answers.discard)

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
            text = with_thread(message, await _thread_before(line, message), line.bot_user)
            chat_id = self._chat(agent_id, message)
            note = await place.post(WORKING)
            try:
                # Angebote für Routinen brauchen eine eigene Karte, die gibt es in Slack nicht.
                answer = await self.chats.send(chat_id, text, [], "de", attended=False)
            except HTTPException as error:
                await place.change(note, error.detail)
                return
            await self._reply(agent_id, place, chat_id, note, answer)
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
        card = next(
            (
                item
                for item in self.store.pending_approvals()
                if item["chat_id"] == chat.id and item["id"] == decision.approval_id
            ),
            None,
        )
        try:
            if card is None:
                await place.close_card(decision.card, EXPIRED)
                return
            note = await place.post(WORKING)
            try:
                answer = await self.chats.decide(
                    chat.id,
                    decision.approval_id,
                    self.people.bot_owner(agent_id),
                    "approved" if decision.allowed else "rejected",
                    {},
                    "",
                    "de",
                )
            except HTTPException as error:
                await place.change(note, error.detail)
                return
            # Ab hier muss die Antwort zu Ende laufen, sonst bliebe der Chat gesperrt. Eine Karte,
            # die sich nicht ändern lässt, darf sie nicht aufhalten.
            with suppress(Exception):
                result = "Erlaubt" if decision.allowed else "Abgelehnt"
                await place.close_card(decision.card, f"{result}: {approval_title(card)}")
            await self._reply(agent_id, place, chat.id, note, answer)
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

    # Der Bot kennt Firmenwissen und verbundene Apps. Deshalb antwortet er nur der Person, die den
    # Code aus der Harness kennt, und nicht jedem im Workspace.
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

    async def _reply(
        self, agent_id: str, place: Place, chat_id: str, note: str, answer: AsyncIterator[str]
    ) -> None:
        """Wait for the bot's answer and write it in place of the note."""
        still_waiting = pending(self.store.list_messages(chat_id)[-1])
        async for _ in answer:
            pass
        stored = self.store.list_messages(chat_id)[-1]
        # Nach einem Klick kann dieselbe Antwort noch auf andere Karten warten. Die stehen schon da.
        if still_waiting:
            await place.change(note, MORE_CARDS)
            return
        first, *rest = split_text(answer_text(stored))
        await place.change(note, first)
        for piece in rest:
            await place.post(piece)
        for item in stored["media"] or []:
            file = find_library_file(self.bots.workspace(agent_id), item["path"])
            if file:
                await place.upload(file)
        for approval in pending(stored):
            await place.post_card(approval_blocks(chat_id, approval), approval_title(approval))

    # Den Chat kann die Person auch in der Harness öffnen. Löscht sie ihn dort, beginnt ein neuer.
    def _chat(self, agent_id: str, message: SlackMessage) -> str:
        chat_id = self.members.chat_id(agent_id, message.channel, message.thread)
        if chat_id and self.store.get_chat(chat_id):
            return chat_id
        chat = self.store.create_chat(agent_id)
        self.people.assign("chat", chat.id, self.people.bot_owner(agent_id))
        self.members.set_chat(agent_id, message.channel, message.thread, chat.id)
        return chat.id


async def _thread_before(line: Line, message: SlackMessage) -> list[dict[str, Any]]:
    """Return what is in the thread in which the bot was mentioned."""
    replies: list[dict[str, Any]] = []
    if message.earlier:
        pages = await line.web.conversations_replies(channel=message.channel, ts=message.thread)
        async for page in pages:
            replies.extend(page["messages"])
    return replies
