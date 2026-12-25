"""Check an app's API key before it is saved."""

import json

from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client
from mcp.types import TextContent

from harness_api.tools import CatalogApp, server_config


# fal.ai lässt beim Verbinden jeden Schlüssel zu, auch einen falschen. Erst die Abfrage des Kontos
# sagt mit „credential_rejected“, ob er gilt.
async def accepts_key(app: CatalogApp, key: str) -> bool:
    """Ask the app's `key_check` tool whether it accepts this key.

    Raises:
        Exception: The app cannot be reached or gives no usable answer.

    """
    config = server_config({"url": app.url, "token": key})
    async with (
        streamablehttp_client(config["url"], headers=config["headers"], timeout=15) as streams,
        ClientSession(streams[0], streams[1]) as session,
    ):
        await session.initialize()
        result = await session.call_tool(app.key_check, {})
    texts = [block.text for block in result.content if isinstance(block, TextContent)]
    if result.isError or not texts:
        msg = f"{app.name} could not check the key"
        raise RuntimeError(msg)
    return json.loads(texts[0]).get("credential_rejected") is not True
