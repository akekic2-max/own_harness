"""An app that never answers must not keep the bot waiting forever."""

import asyncio
import json
import threading
from collections.abc import Iterator
from datetime import timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

import pytest
from mcp import McpError

from harness_api.engine import deep_agents
from harness_api.engine.base import McpServer

TOOL = {"name": "malen", "description": "Malt ein Bild", "inputSchema": {"type": "object"}}


class SilentApp(BaseHTTPRequestHandler):
    """A small MCP server that closes the stream without a result for `silent` methods."""

    protocol_version = "HTTP/1.1"
    silent: str = ""

    def log_message(self, *_: object) -> None:
        """Keep the test output clean."""

    def _send(self, status: int, body: bytes = b"", kind: str = "application/json") -> None:
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        self._send(405)

    def do_POST(self) -> None:
        call = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if "id" not in call:
            self._send(202)
            return
        if call["method"] == self.silent:
            self._send(200, kind="text/event-stream")
            return
        info = {"name": "test", "version": "1"}
        start = {"protocolVersion": "2025-03-26", "capabilities": {"tools": {}}, "serverInfo": info}
        result: dict[str, Any] = start if call["method"] == "initialize" else {"tools": [TOOL]}
        self._send(200, json.dumps({"jsonrpc": "2.0", "id": call["id"], "result": result}).encode())


@pytest.fixture
def apps(monkeypatch: pytest.MonkeyPatch) -> Iterator[dict[str, McpServer]]:
    monkeypatch.setenv("NO_PROXY", "127.0.0.1")
    server = ThreadingHTTPServer(("127.0.0.1", 0), SilentApp)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/mcp"
    yield {"canva": McpServer("Canva", {"url": url, "headers": {}})}
    server.shutdown()
    server.server_close()


# So hing der Visuals-Bot: Die App nahm die Verbindung an, schickte aber nie ihre Werkzeuge.
def test_silent_app_stops_loading_with_its_name(
    apps: dict[str, McpServer], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(SilentApp, "silent", "tools/list")
    monkeypatch.setattr(deep_agents, "APP_LOAD_SECONDS", 0.5)

    with pytest.raises(RuntimeError, match="Canva antwortet nicht") as failure:
        asyncio.run(asyncio.wait_for(deep_agents.load_mcp_tools(apps), 10))

    assert deep_agents.describe_error(failure.value, "en") == (
        "The agent ran into an error: Canva is not responding. Please try again later."
    )


def test_silent_tool_call_ends(apps: dict[str, McpServer], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(SilentApp, "silent", "tools/call")
    monkeypatch.setattr(deep_agents, "APP_CALL_LIMIT", timedelta(seconds=0.5))

    async def paint() -> None:
        (tool,) = await deep_agents.load_mcp_tools(apps)
        assert tool.name == "canva_malen"
        await tool.ainvoke({})

    with pytest.raises(McpError, match="Timed out"):
        asyncio.run(asyncio.wait_for(paint(), 10))
