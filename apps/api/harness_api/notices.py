"""Decide what a person is told when a bot needs them or answered while they were away."""

import re

from harness_api.bots import Bots
from harness_api.people import People
from harness_api.push import Note, Push
from harness_api.store import Store

DETAIL_LIMIT = 140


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
            note = _answer_note(group.title, last, "group", place)
            await self.push.send(self.people.group_owner(place), note)
        elif not await self.approval_waiting(place) and (chat := self.store.get_chat(place)):
            last = self.store.list_messages(place)[-1]
            note = _answer_note(self.bots.name(chat.agent_id), last, "chat", place)
            await self.push.send(self.people.chat_person(chat.id, chat.agent_id), note)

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
        note = Note(name, "Wartet auf deine Freigabe:", ", ".join(waiting), "chat", chat_id)
        await self.push.send(self.people.chat_person(chat.id, chat.agent_id), note)
        return True


def _answer_note(title: str, message: dict, kind: str, place: str) -> Note:
    if message["error"]:
        return Note(title, "Die Antwort hat nicht geklappt.", "", kind, place)
    # Auf dem Sperrbildschirm stünden die Zeichen für fett, Überschrift oder Liste sonst mit da.
    text = " ".join(re.sub(r"[*_`#>]+", "", message["content"]).split())
    if not text:
        return Note(title, "Ist fertig.", "", kind, place)
    short = text if len(text) <= DETAIL_LIMIT else text[:DETAIL_LIMIT].rstrip() + "…"
    return Note(title, "", short, kind, place)
