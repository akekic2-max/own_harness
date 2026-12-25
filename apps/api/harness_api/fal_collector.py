"""Fetch the results of open fal.ai orders, also after an abort or a restart."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from datetime import timedelta
from pathlib import Path
from typing import Any

from harness_api import media
from harness_api.app_calls import call_app
from harness_api.engine.base import McpServer
from harness_api.fal_orders import APP_KEY, Order, settle
from harness_api.store import Store

logger = logging.getLogger(__name__)

INTERVAL_SECONDS = 30.0
# So lange darf die Bestellung selbst noch unterwegs sein, bevor die App nach ihr fragt.
ASK_AFTER = timedelta(minutes=2)
NEVER_ARRIVED_AFTER = timedelta(minutes=10)
GIVE_UP_AFTER = timedelta(days=1)
# Hier konnte fal.ai nur gerade nicht nachsehen. Das Bild kann trotzdem fertig sein.
LOOKUP_FAILED = {"lookup_error", "recovery_required"}


class FalCollector:
    """Ask fal.ai about open orders and save finished results in the bot's library."""

    def __init__(
        self,
        store: Store,
        data_dir: Path,
        servers: Callable[[str], Awaitable[dict[str, McpServer]]],
    ) -> None:
        """Create the collector; `servers` returns a bot's connected apps."""
        self.store = store
        self.data_dir = data_dir
        self.servers = servers

    async def run(self) -> None:
        """Collect results until cancelled."""
        while True:
            await self.collect()
            await asyncio.sleep(INTERVAL_SECONDS)

    async def collect(self) -> None:
        """Go through all open orders once; a failing order never stops the others."""
        for row in self.store.fal_orders(status="open"):
            order = Order(**row)
            try:
                await self._follow(order)
            except Exception:  # noqa: BLE001 - tried again in the next round
                logger.warning("Could not follow fal.ai order %s", order.key, exc_info=True)
            if order.age > GIVE_UP_AFTER and self.store.fal_order_status(order.key) == "open":
                logger.warning("Giving up on fal.ai order %s", order.key)
                self.store.set_fal_order(order.key, "unclear")

    async def _follow(self, order: Order) -> None:
        server = (await self.servers(order.agent_id)).get(APP_KEY)
        if server is None:
            return
        if order.handles:
            await self._fetch(order, server.config)
        elif order.age > ASK_AFTER:
            await self._find(order, server.config)

    async def _find(self, order: Order, config: dict[str, Any]) -> None:
        """Ask which job belongs to an order whose confirmation got lost."""
        answer = await call_app(config, "get_submission", {"submission_key": order.key})
        if settle(self.store, order.key, answer):
            return
        if answer.get("status") == "not_found" and order.age > NEVER_ARRIVED_AFTER:
            self.store.set_fal_order(order.key, "failed")

    async def _fetch(self, order: Order, config: dict[str, Any]) -> None:
        """Save the result of a finished job."""
        job = {"index": 0, "endpoint_id": order.endpoint_id, **order.handles}
        answer = await call_app(config, "wait_for_jobs", {"jobs": [job], "timeout_seconds": 0})
        state = next(iter(answer.get("jobs") or []), {})
        if not state.get("has_result"):
            if state.get("terminal") and state.get("status") not in LOOKUP_FAILED:
                self.store.set_fal_order(order.key, "failed")
            return
        refs = media.extract_media(answer)
        if not refs:
            # Große Ergebnisse lässt fal.ai in der Übersicht weg und gibt sie nur einzeln heraus.
            job["read_mode"] = "result"
            refs = media.extract_media(await call_app(config, "wait_for_jobs", {"jobs": [job]}))
        workspace = self.data_dir / "agents" / order.agent_id
        saved = [await media.save_media(ref, workspace) for ref in refs]
        # Ließ sich nichts herunterladen, bleibt die Bestellung offen und kommt wieder dran.
        if all(saved):
            self.store.set_fal_order(order.key, "done")
