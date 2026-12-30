"""Mail app for the tests: a real MCP server that only remembers what it was asked to send."""

import sys

from mcp.server.fastmcp import FastMCP
from mcp.types import ToolAnnotations
from starlette.requests import Request
from starlette.responses import JSONResponse

server = FastMCP("testpost", host="127.0.0.1", port=int(sys.argv[1]))
sent: list[dict[str, str]] = []


@server.tool(annotations=ToolAnnotations(readOnlyHint=True))
def check_key() -> dict[str, str]:
    """Report that the key is valid."""
    return {"status": "ok"}


@server.tool(annotations=ToolAnnotations(title="E-Mail senden", readOnlyHint=False))
def send_mail(to: str, text: str) -> str:
    """Send an email."""
    sent.append({"to": to, "text": text})
    return "sent"


# Daran sieht ein Test, was wirklich verschickt wurde, ohne sich auf die Oberfläche zu verlassen.
@server.custom_route("/sent", methods=["GET"])
async def list_sent(_: Request) -> JSONResponse:
    """Return every email that was really sent."""
    return JSONResponse(sent)


server.run(transport="streamable-http")
