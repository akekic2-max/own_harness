"""Decide what a person is told when a bot needs them or answered while they were away."""

import re
from typing import Any

from harness_api.bots import Bots
from harness_api.people import People
from harness_api.push import Note, Push
from harness_api.store import Chat, Store

DETAIL_LIMIT = 140

type Place = dict[str, str | None]


class Notices:
    """Turn the last message of a chat into a notification for its person."""

    def __init__(self, store: Store, people: People, bots: Bots, push: Push) -> None:
        """Use these chats and people."""
        self.store = store
        self.people = people
        self.bots = bots
        self.push = push

    async def unseen(self, place: str) -> None:
        """Tell the person that an answer ended which nobody watched, in a chat or group chat."""
        if group := self.store.get_group(place):
            last = self.store.list_group_messages(place)[-1]
            note = _answer_note(group.title, last, _place(group_id=place))
            await self.push.send(self.people.group_owner(place), note)
        elif not await self.approval_waiting(place) and (chat := self.store.get_chat(place)):
            last = self.store.list_messages(place)[-1]
            note = _answer_note(self.bots.name(chat.agent_id), last, _place(chat.agent_id, place))
            await self._send(chat, note)

    # Nach einem täglichen Lauf meldet sich der Bot nur, wenn er etwas braucht.
    async def approval_waiting(self, chat_id: str) -> bool:
        """Tell the person if the bot waits for their approval; return whether it does."""
        chat = self.store.get_chat(chat_id)
        messages = self.store.list_messages(chat_id) if chat else []
        cards = (messages[-1]["approvals"] or []) if messages else []
        waiting = [card["action"] for card in cards if card["status"] == "pending"]
        if not chat or not waiting:
            return False
        name = self.bots.name(chat.agent_id)
        note = Note(
            name, "Wartet auf deine Freigabe:", ", ".join(waiting), _place(chat.agent_id, chat_id)
        )
        await self._send(chat, note)
        return True

    # Stummgeschaltet wird ein einzelner Bot, nicht der Gruppenchat, in dem er mitschreibt.
    async def _send(self, chat: Chat, note: Note) -> None:
        person = self.people.chat_person(chat.id, chat.agent_id)
        if not self.push.devices.is_muted(person, chat.agent_id):
            await self.push.send(person, note)


def _place(
    agent_id: str | None = None, chat_id: str | None = None, group_id: str | None = None
) -> Place:
    return {"agentId": agent_id, "chatId": chat_id, "groupId": group_id}


# Auf dem Sperrbildschirm reicht der Anfang der Antwort oder dass etwas nicht geklappt hat.
def _answer_note(title: str, message: dict[str, Any], place: Place) -> Note:
    if message["error"]:
        return Note(title, "Die Antwort hat nicht geklappt.", "", place)
    # Auf dem Sperrbildschirm stünden die Zeichen für fett, Überschrift oder Liste sonst mit da.
    text = " ".join(re.sub(r"[*_`#>]+", "", message["content"]).split())
    if not text:
        return Note(title, "Ist fertig.", "", place)
    short = text if len(text) <= DETAIL_LIMIT else text[:DETAIL_LIMIT].rstrip() + "…"
    return Note(title, "", short, place)
