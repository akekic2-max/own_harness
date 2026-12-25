"""Call one tool of a connected app directly, without a bot."""

import asyncio
import json
from typing import Any

from langchain_mcp_adapters.sessions import StreamableHttpConnection, create_session
from mcp.types import TextContent

CALL_SECONDS = 60.0


# Die Grenze gilt für alles zusammen: Bricht eine App die Verbindung ohne Antwort ab, wartet der
# MCP-Client sonst für immer.
async def call_app(config: dict[str, Any], tool: str, args: dict[str, Any]) -> dict[str, Any]:
    """Return the JSON object a tool answers with, also when it reports an error.

    Raises:
        Exception: The app cannot be reached, stays silent or answers without a JSON object.

    """
    connection = StreamableHttpConnection(
        transport="streamable_http", url=config["url"], headers=config["headers"]
    )
    async with (
        asyncio.timeout(CALL_SECONDS),
        create_session(connection) as session,
    ):
        await session.initialize()
        result = await session.call_tool(tool, args)
    answer = parse_answer(result.content)
    if answer is None:
        msg = f"{tool} gave no usable answer"
        raise RuntimeError(msg)
    return answer


def parse_answer(content: object) -> dict[str, Any] | None:
    """Return the first JSON object in a tool result's text blocks."""
    blocks = [content] if isinstance(content, str) else content
    for block in blocks if isinstance(blocks, list) else []:
        text = block.text if isinstance(block, TextContent) else block
        if isinstance(text, dict):
            text = text.get("text")
        try:
            data = json.loads(text) if isinstance(text, str) else None
        except ValueError:
            continue
        if isinstance(data, dict):
            return data
    return None
