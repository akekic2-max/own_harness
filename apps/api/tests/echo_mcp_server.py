"""Tiny stdio MCP server used by the tests."""

from mcp.server.fastmcp import FastMCP

server = FastMCP("echo")


@server.tool()
def echo(text: str) -> str:
    """Return the text unchanged."""
    return f"echo: {text}"


if __name__ == "__main__":
    server.run()
