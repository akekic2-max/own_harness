"""Answers that keep running when the person leaves, and can be followed again later.

A phone closes the connection as soon as the screen turns off. The bot must go on working then, so
an answer runs on its own and the browser only watches it.
"""

import asyncio
from collections.abc import AsyncIterator


class _Answer:
    """One running answer with everything it has said so far."""

    def __init__(self, events: AsyncIterator[str]) -> None:
        self.events: list[str] = []
        self.finished = False
        self.failure: Exception | None = None
        self._news = asyncio.Event()
        self.task = asyncio.create_task(self._run(events))

    async def _run(self, events: AsyncIterator[str]) -> None:
        try:
            async for event in events:
                self.events.append(event)
                self._wake()
        except Exception as failure:  # noqa: BLE001 - whoever follows the answer gets the failure
            self.failure = failure
        finally:
            self.finished = True
            self._wake()

    # Jeder Zuschauer wartet auf dasselbe Zeichen. Danach gibt es ein frisches für die nächste
    # Neuigkeit.
    def _wake(self) -> None:
        self._news.set()
        self._news = asyncio.Event()

    async def follow(self) -> AsyncIterator[str]:
        """Yield everything from the beginning, then what is new, until the answer ends."""
        seen = 0
        while True:
            news = self._news
            while seen < len(self.events):
                seen += 1
                yield self.events[seen - 1]
            if self.finished:
                break
            await news.wait()
        if self.failure:
            raise self.failure


class RunningAnswers:
    """Knows the running answers by the id of their chat or group chat."""

    def __init__(self) -> None:
        """Start without any answer."""
        self._answers: dict[str, _Answer] = {}

    def start(self, chat_id: str, events: AsyncIterator[str]) -> AsyncIterator[str]:
        """Run an answer to its end and return its events for whoever asked."""
        answer = _Answer(events)
        self._answers[chat_id] = answer
        answer.task.add_done_callback(lambda _: self._forget(chat_id, answer))
        return answer.follow()

    def follow(self, chat_id: str) -> AsyncIterator[str] | None:
        """Return the events of a running answer from its beginning, or None."""
        answer = self._answers.get(chat_id)
        return answer.follow() if answer else None

    async def stop(self, chat_id: str) -> None:
        """Stop an answer; afterwards what it said so far is stored."""
        if answer := self._answers.get(chat_id):
            answer.task.cancel()
            await asyncio.wait([answer.task])

    async def stop_all(self) -> None:
        """Stop every answer, because the app ends."""
        for chat_id in list(self._answers):
            await self.stop(chat_id)

    # Im selben Chat kann schon die nächste Antwort laufen, die muss bleiben.
    def _forget(self, chat_id: str, answer: _Answer) -> None:
        if self._answers.get(chat_id) is answer:
            del self._answers[chat_id]
