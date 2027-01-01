"""Wer eine Antwort bis zum Ende mitliest, bekommt dazu keine Mitteilung."""

import asyncio
from collections.abc import AsyncIterator

from harness_api.running_answers import RunningAnswers


async def answer() -> AsyncIterator[str]:
    for event in ("Anfang", "Ende"):
        await asyncio.sleep(0.01)
        yield event


def unseen_after(leave_after: int) -> list[str]:
    """Liest so viele Ereignisse mit und geht dann. Liefert, wozu es eine Mitteilung gäbe."""
    unseen: list[str] = []

    async def note(chat_id: str) -> None:
        unseen.append(chat_id)

    async def run() -> None:
        events = RunningAnswers(note).start("chat", answer())
        for _ in range(leave_after):
            await anext(events)
        if leave_after < 2:
            await events.aclose()
        else:
            assert [event async for event in events] == []
        await asyncio.sleep(0.05)

    asyncio.run(run())
    return unseen


def test_watched_to_the_end_is_not_reported() -> None:
    assert unseen_after(2) == []


def test_left_in_between_is_reported() -> None:
    assert unseen_after(1) == ["chat"]
