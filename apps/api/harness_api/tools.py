"""MCP tool catalog and the per-agent connections built from it.

The catalog (`mcp_catalog.json`) lists MCP servers a person can connect to their agent. A
connection stores the values the server needs (usually an API key) for one agent. Custom servers
are reached by URL with an optional bearer token.
"""

import json
import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

CUSTOM_PREFIX = "custom_"


@dataclass(frozen=True)
class CatalogTool:
    """One entry of the MCP catalog."""

    key: str
    name: str
    description: str
    color: str
    server: dict[str, Any]
    fields: list[dict[str, Any]]

    def public(self) -> dict[str, Any]:
        """Return what the frontend shows (no server command)."""
        return {
            "key": self.key,
            "name": self.name,
            "description": self.description,
            "color": self.color,
            "fields": self.fields,
        }


def load_catalog(path: Path) -> dict[str, CatalogTool]:
    """Read the catalog file, keyed by tool key."""
    data = json.loads(path.read_text(encoding="utf-8"))
    return {entry["key"]: CatalogTool(**entry) for entry in data["tools"]}


def custom_key(name: str) -> str:
    """Build a stable key for a custom server from its display name."""
    slug = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")[:40]
    if not slug:
        msg = "Bitte einen Namen für das Tool angeben"
        raise ValueError(msg)
    return CUSTOM_PREFIX + slug


def missing_fields(tool: CatalogTool, values: dict[str, str]) -> list[str]:
    """Return the labels of required fields that are empty."""
    return [f["label"] for f in tool.fields if not values.get(f["name"], "").strip()]


def server_config(
    key: str, values: dict[str, str], catalog: dict[str, CatalogTool]
) -> dict[str, Any]:
    """Return a neutral server config: `command`/`args`/`env` or `url`/`headers`."""
    if key.startswith(CUSTOM_PREFIX):
        headers = {"Authorization": f"Bearer {values['token']}"} if values.get("token") else {}
        return {"url": values["url"], "headers": headers}
    tool = catalog[key]
    command, args = tool.server["command"], list(tool.server.get("args", []))
    if os.name == "nt" and command == "npx":
        # On Windows npx is a .cmd script; subprocesses need it started through cmd.
        command, args = "cmd", ["/c", "npx", *args]
    return {"command": command, "args": args, "env": dict(values)}


def display_name(key: str, values: dict[str, str], catalog: dict[str, CatalogTool]) -> str:
    """Return the name shown for a connection."""
    if key in catalog:
        return catalog[key].name
    return values.get("name") or key.removeprefix(CUSTOM_PREFIX)
