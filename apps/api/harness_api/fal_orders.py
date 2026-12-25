"""Paid orders at fal.ai: remembered before they are sent, so none gets lost or sent twice.

An order is saved with its own `submission_key` before fal.ai hears of it. fal.ai runs a key only
once and can tell later which job belongs to it, so an order survives a lost answer or a restart.
"""

import asyncio
import json
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from langchain_core.tools import BaseTool, StructuredTool, ToolException

from harness_api.app_calls import parse_answer
from harness_api.store import Store

logger = logging.getLogger(__name__)

APP_KEY = "fal"
ORDER_TOOL = "fal_submit_jobs"
# fal.ai antwortet selbst nach spätestens 40 Sekunden, auch wenn ein Auftrag noch läuft.
CALL_SECONDS = 90.0
PROMPT_DAYS = 3
HANDLES = ("request_id", "status_url", "response_url", "cancel_url")
# Mit diesen Antworten ist sicher, dass fal.ai nichts erstellt und nichts berechnet.
NOT_ORDERED = {"not_started", "rejected", "preflight_failed", "cost_confirmation_required"}
STATUS_TEXT = {
    "open": "noch offen",
    "done": "fertig, Bilder und Videos liegen in deiner Bibliothek",
    "unclear": "ohne Ergebnis geblieben, kann trotzdem Geld gekostet haben",
}
INCOMPLETE = "requests braucht eine Liste, jeder Eintrag darin endpoint_id und input."

SILENT = (
    "fal.ai hat nicht rechtzeitig geantwortet. Versuche es höchstens noch einmal und sage der "
    "Person sonst, dass fal.ai gerade nicht antwortet."
)
LOST_ANSWER = (
    "fal.ai hat die Bestellung nicht bestätigt. Sie ist gespeichert und kann trotzdem laufen und "
    "Geld kosten. Bestelle sie nicht noch einmal, auch nicht mit anderen Angaben. Die App fragt "
    "selbst nach und legt das Ergebnis in deine Bibliothek. Sage das der Person."
)
ALREADY_ORDERED = (
    "Diese Bestellung läuft schon und wurde nicht noch einmal abgeschickt. Hole das Ergebnis mit "
    "wait_for_jobs, wenn eine request_id dabeisteht. Sonst fragt die App selbst nach und legt das "
    "Ergebnis in deine Bibliothek."
)


@dataclass(frozen=True)
class Order:
    """One paid creation.

    It is `open` until its result is saved (`done`), it certainly failed (`failed`) or nobody
    could tell for a whole day (`unclear`).
    """

    key: str
    agent_id: str
    endpoint_id: str
    input: dict[str, Any]
    status: str
    handles: dict[str, str]
    created_at: str

    @property
    def age(self) -> timedelta:
        """Return how long ago the order was placed."""
        return datetime.now(UTC) - datetime.fromisoformat(self.created_at)

    def summary(self) -> str:
        """Describe the order in one line for the person and the bot."""
        when = datetime.fromisoformat(self.created_at).astimezone().strftime("%d.%m. %H:%M")
        prompt = " ".join(str(self.input.get("prompt", "")).split())[:160]
        return f"{when} Uhr, {self.endpoint_id}: {prompt}"


class OrderBook:
    """The fal.ai orders of one bot."""

    def __init__(self, store: Store, agent_id: str) -> None:
        """Open the order book of a bot."""
        self.store = store
        self.agent_id = agent_id

    def open(self) -> list[Order]:
        """Return the orders whose result is still missing, oldest first."""
        return [order for order in self._orders() if order.status == "open"]

    def _orders(self) -> list[Order]:
        return [Order(**row) for row in self.store.fal_orders(self.agent_id)]

    def prompt(self) -> str:
        """Tell the bot what it ordered lately, also in other chats and daily runs."""
        recent = [
            order
            for order in self._orders()
            if order.status in STATUS_TEXT and order.age < timedelta(days=PROMPT_DAYS)
        ]
        if not recent:
            return ""
        lines = [
            f"- {order.summary()} ({STATUS_TEXT[order.status]})"
            + (f" {json.dumps(order.handles)}" if order.status == "open" and order.handles else "")
            for order in recent
        ]
        return (
            "## Deine letzten Bestellungen bei fal.ai\n\n"
            "Bestelle nichts davon noch einmal, außer die Person möchte ausdrücklich ein weiteres "
            "Ergebnis. Offene Ergebnisse kommen von selbst in deine Bibliothek.\n\n"
            + "\n".join(lines)
        )

    def warning(self) -> str:
        """Return what the approval card says about orders that are still open."""
        return "\n".join(order.summary() for order in self.open())

    def protect(self, tools: list[BaseTool]) -> list[BaseTool]:
        """Give every fal.ai tool a time limit and remember what the order tool sends."""
        return [
            self._protected(tool)
            if isinstance(tool, StructuredTool) and tool.name.startswith(f"{APP_KEY}_")
            else tool
            for tool in tools
        ]

    def _protected(self, tool: StructuredTool) -> BaseTool:
        call = tool.coroutine
        if call is None:
            return tool
        if tool.name == ORDER_TOOL:

            async def run(**args: Any) -> tuple[object, object]:  # noqa: ANN401
                return await self._order(call, args)
        else:

            async def run(**args: Any) -> tuple[object, object]:  # noqa: ANN401
                try:
                    async with asyncio.timeout(CALL_SECONDS):
                        return await call(**args)
                except TimeoutError:
                    return SILENT, None

        return tool.model_copy(update={"coroutine": run})

    async def _order(
        self, send: Callable[..., Awaitable[tuple[object, object]]], args: dict[str, Any]
    ) -> tuple[object, object]:
        """Save the new orders, send them and remember the job numbers fal.ai answers with."""
        wanted = args.get("requests")
        if not isinstance(wanted, list) or not all(
            isinstance(item, dict)
            and item.get("endpoint_id")
            and isinstance(item.get("input"), dict)
            for item in wanted
        ):
            return INCOMPLETE, None
        waiting = self.open()
        requests: list[dict[str, Any]] = []
        known: list[dict[str, Any]] = []
        for index, request in enumerate(wanted):
            same = next((order for order in waiting if _same(order, request)), None)
            if same is None:
                requests.append({"index": index, **request, "submission_key": uuid4().hex})
            else:
                known.append({"endpoint_id": same.endpoint_id, **same.handles})
        repeated = json.dumps({"hinweis": ALREADY_ORDERED, "jobs": known}, ensure_ascii=False)
        if not requests:
            return repeated, None
        for request in requests:
            self.store.add_fal_order(
                request["submission_key"], self.agent_id, request["endpoint_id"], request["input"]
            )
        try:
            async with asyncio.timeout(CALL_SECONDS):
                content, artifact = await send(**{**args, "requests": requests})
        except ToolException as error:
            self._remember(requests, parse_answer(getattr(error, "tool_content", str(error))))
            raise
        except Exception:  # noqa: BLE001 - the order may have arrived, so the bot must not repeat it
            logger.warning("fal.ai did not confirm an order", exc_info=True)
            return LOST_ANSWER, None
        self._remember(requests, parse_answer(content))
        if known and isinstance(content, list):
            content = [*content, {"type": "text", "text": repeated}]
        return content, artifact

    def _remember(self, requests: list[dict[str, Any]], answer: dict[str, Any] | None) -> None:
        """Store the job number of each order, or that fal.ai did not accept it."""
        if answer is None:
            return
        jobs = {job.get("index"): job for job in answer.get("jobs", []) if isinstance(job, dict)}
        for request in requests:
            job = jobs.get(request["index"], answer)
            settle(self.store, request["submission_key"], job)


def settle(store: Store, key: str, job: dict[str, Any]) -> bool:
    """Store what fal.ai says about an order; return whether that settled its number."""
    if handles := _handles(job):
        store.set_fal_order(key, "open", handles)
        return True
    if job.get("status") in NOT_ORDERED or job.get("operation_status") == "not_started":
        store.set_fal_order(key, "failed")
        return True
    return False


# fal.ai beschreibt nicht, auf welcher Ebene der Antwort die Nummer steht. Deshalb wird gesucht.
def _handles(answer: dict[str, Any]) -> dict[str, str]:
    """Return the job number and its addresses, wherever they are in an answer."""
    if answer.get("request_id"):
        return {name: str(answer[name]) for name in HANDLES if answer.get(name)}
    nested = (_handles(value) for value in answer.values() if isinstance(value, dict))
    return next(filter(None, nested), {})


def _same(order: Order, request: dict[str, Any]) -> bool:
    return order.endpoint_id == request["endpoint_id"] and order.input == request["input"]
