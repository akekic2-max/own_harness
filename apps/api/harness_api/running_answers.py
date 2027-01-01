"""Answers that keep running when the person leaves, and can be followed again later.

A phone closes the connection as soon as the screen turns off. The bot must go on working then, so
an answer runs on its own and the browser only watches it.
"""

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable


class _Answer:
    """One running answer with everything it has said so far."""

    def __init__(self, events: AsyncIterator[str]) -> None:
        self.events: list[str] = []
        self.finished = False
        self.failure: Exception | None = None
        # Ob bei der letzten Neuigkeit jemand zusah. Danach geht jeder, auch wer alles gelesen hat.
        # Am Anfang gilt das immer: Wer gefragt hat, liest gleich mit, auch wenn die Antwort noch
        # schneller ist.
        self.seen = True
        self._followed = False
        self._watchers = 0
        self._news = asyncio.Event()
        self.task = asyncio.create_task(self._run(events))

    async def _run(self, events: AsyncIterator[str]) -> None:
        try:
            async for event in events:
                self.events.append(event)
                self._wake()
        except Exception as failure:  # noqa: BLE001 - whoever follows the answer gets the failure
            self.failure = failure
            self._wake()
        finally:
            self.finished = True
            self._news.set()

    # Jeder Zuschauer wartet auf dasselbe Zeichen. Danach gibt es ein frisches für die nächste
    # Neuigkeit.
    def _wake(self) -> None:
        self.seen = self._watchers > 0 or not self._followed
        self._news.set()
        self._news = asyncio.Event()

    async def follow(self) -> AsyncIterator[str]:
        """Yield everything from the beginning, then what is new, until the answer ends."""
        read = 0
        self._followed = True
        self._watchers += 1
        try:
            while True:
                news = self._news
                while read < len(self.events):
                    read += 1
                    yield self.events[read - 1]
                if self.finished:
                    break
                await news.wait()
        finally:
            self._watchers -= 1
        if self.failure:
            raise self.failure


class RunningAnswers:
    """Knows the running answers by the id of their chat or group chat."""

    def __init__(self, unseen: Callable[[str], Awaitable[None]]) -> None:
        """Start without any answer; `unseen` hears of each that ends while nobody watches."""
        self._answers: dict[str, _Answer] = {}
        self._unseen = unseen
        self._notices: set[asyncio.Task[None]] = set()

    def start(self, chat_id: str, events: AsyncIterator[str]) -> AsyncIterator[str]:
        """Run an answer to its end and return its events for whoever asked."""
        answer = _Answer(events)
        self._answers[chat_id] = answer
        answer.task.add_done_callback(lambda _: self._ended(chat_id, answer))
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

    # Im selben Chat kann schon die nächste Antwort laufen, die muss bleiben. Wer eine Antwort
    # selbst gestoppt hat, braucht keine Nachricht darüber.
    def _ended(self, chat_id: str, answer: _Answer) -> None:
        if self._answers.get(chat_id) is answer:
            del self._answers[chat_id]
        if not answer.seen and not answer.task.cancelled():
            notice = asyncio.ensure_future(self._unseen(chat_id))
            self._notices.add(notice)
            notice.add_done_callback(self._notices.discard)
