"""A group chat: several bots answer one message, one after another.

As in `conversations`, only this module knows which group chats are answering right now.
"""

import asyncio
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import aclosing
from dataclasses import replace
from typing import Any

from fastapi import HTTPException

from harness_api.answer_events import apply_event, media_item
from harness_api.bot_turns import BotTurns
from harness_api.bots import Bots
from harness_api.engine import AgentEngine, TurnRequest
from harness_api.group_chat import build_group_prompt, find_mentions
from harness_api.people import People
from harness_api.sse import sse
from harness_api.store import Group, Store

GROUP_REPLY_LIMIT = 4


class GroupConversations:
    """Runs the answers in all group chats."""

    def __init__(self, store: Store, people: People, bots: Bots, turns: BotTurns) -> None:
        """Connect the group chats with the bots that answer in them."""
        self.store = store
        self.people = people
        self.bots = bots
        self.turns = turns
        self._busy: set[str] = set()

    def get(self, group_id: str) -> Group:
        """Return a group chat, or raise 404."""
        group = self.store.get_group(group_id)
        if group is None:
            raise HTTPException(404, "Gruppenchat nicht gefunden")
        return group

    def bot_is_answering(self, agent_id: str) -> bool:
        """Return whether a group chat with this bot is answering right now."""
        groups = map(self.store.get_group, list(self._busy))
        return any(group and agent_id in group.members for group in groups)

    def send(self, group_id: str, content: str, language: str) -> AsyncIterator[str]:
        """Store a message and return the answers of the bots as events."""
        group = self.get(group_id)
        if len(group.members) < 2:
            raise HTTPException(409, "Der Gruppenchat braucht mindestens zwei Bots.")
        if group_id in self._busy:
            raise HTTPException(409, "Im Gruppenchat antwortet gerade ein Bot.")
        self.store.add_group_message(group_id, "user", content)
        self._busy.add(group_id)
        return self._stream(group, content, language)

    async def _stream(self, group: Group, content: str, language: str) -> AsyncIterator[str]:
        """Run the bot answers for one group message and stream their events."""
        try:
            # Bots, die der Person inzwischen entzogen wurden, antworten nicht mehr.
            person = self.people.group_owner(group.id)
            member_ids = [item for item in group.members if self.people.may_use(person, item)]
            if not member_ids:
                return
            member_profiles = [
                self.bots.profiles[agent_id]
                for agent_id in member_ids
                if agent_id in self.bots.profiles
            ]
            queue = find_mentions(content, member_profiles)
            if not queue:
                last = self.store.last_group_speaker(group.id)
                queue = [last if last in member_ids else member_ids[0]]
            replies = 0
            last_speaker: str | None = None
            while queue and replies < GROUP_REPLY_LIMIT:
                agent_id = queue.pop(0)
                if agent_id == last_speaker:
                    continue
                profile = self.bots.get(agent_id)
                prompt = build_group_prompt(
                    title=group.title,
                    owner=person.name,
                    speaker=profile,
                    members=member_profiles,
                    messages=self.store.list_group_messages(group.id),
                )
                turn = await self.turns.prepare(
                    replace(profile, owner=person.name), prompt, writer=person, language=language
                )
                yield sse("turn", {"agent_id": agent_id, "name": profile.name})
                state: dict[str, Any] = {}
                async with aclosing(
                    _stream_group_bot(
                        turn.engine, self.store, group.id, agent_id, turn.request, state
                    )
                ) as chunks:
                    async for chunk in chunks:
                        yield chunk
                replies += 1
                last_speaker = agent_id
                yield sse("turn_done", {"agent_id": agent_id, "error": state.get("error")})
                answer = str(state.get("answer") or "")
                for mentioned in find_mentions(answer, member_profiles):
                    if mentioned != agent_id and mentioned not in queue:
                        queue.append(mentioned)
            yield sse("done", {"replies": replies, "limit_reached": bool(queue)})
        finally:
            self._busy.discard(group.id)


async def _stream_group_bot(
    engine: AgentEngine,
    store: Store,
    group_id: str,
    agent_id: str,
    request: TurnRequest,
    state: dict[str, Any],
) -> AsyncGenerator[str, None]:
    """Run one bot's turn in a group chat, forward its events and store its answer."""
    answer: list[str] = []
    media: list[dict[str, str]] = []
    error: str | None = "Abgebrochen"
    try:
        async with aclosing(engine.run(request)) as events:
            async for event in events:
                if event.kind == "thread":
                    continue
                if event.kind == "media":
                    item = media_item(event)
                    if item is not None:
                        media.append(item)
                        yield sse("media", {"agent_id": agent_id, **item})
                    continue
                if event.kind in ("activity", "consult"):
                    continue
                error = apply_event(event, answer, error)
                if event.kind == "text":
                    yield sse("delta", {"agent_id": agent_id, "text": event.text})
                if event.kind in ("done", "error"):
                    break
    except asyncio.CancelledError:
        error = "Abgebrochen"
        raise
    except Exception as error_from_engine:  # noqa: BLE001 - one failing bot must not stop the chat
        error = str(error_from_engine).strip() or type(error_from_engine).__name__
    finally:
        text = "".join(answer)
        state["answer"] = text
        state["error"] = error
        store.add_group_message(
            group_id,
            "assistant",
            text,
            agent_id=agent_id,
            error=error,
            media=media or None,
        )
