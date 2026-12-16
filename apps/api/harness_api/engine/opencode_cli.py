"""Agent engine that runs each turn through the unmodified OpenCode CLI (`opencode run`).

Used with an OpenCode Go plan the person signs in to themselves in OpenCode.
"""

import json
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from harness_api.engine.base import EngineEvent, McpServer, TurnRequest
from harness_api.engine.claude_cli import cli_system_prompt
from harness_api.engine.cli import ProcessEnd, resolve_command, stream_lines

TOOL_LABELS = {
    "websearch": "Sucht im Web",
    "webfetch": "Liest eine Webseite",
    "read": "Liest eine Datei",
    "glob": "Durchsucht Dateien",
    "grep": "Durchsucht Dateien",
    "list": "Durchsucht Dateien",
    "edit": "Aktualisiert Notizen",
    "write": "Schreibt eine Datei",
    "task": "Gibt eine Teilaufgabe ab",
    "todowrite": "Plant die nächsten Schritte",
}


def opencode_mcp(servers: dict[str, McpServer]) -> dict[str, dict[str, Any]]:
    """Convert the agent's MCP servers into OpenCode's `mcp` config section."""
    result: dict[str, dict[str, Any]] = {}
    for key, server in servers.items():
        config = server.config
        if "url" in config:
            result[key] = {
                "type": "remote",
                "url": config["url"],
                "headers": config.get("headers", {}),
                "enabled": True,
            }
        else:
            command = [config["command"], *config.get("args", [])]
            result[key] = {
                "type": "local",
                "command": command,
                "environment": config.get("env", {}),
                "enabled": True,
            }
    return result


class OpenCodeEngine:
    """Run agent turns with `opencode run --format json`."""

    def __init__(self, opencode_bin: str = "opencode") -> None:
        """Create the engine.

        Args:
            opencode_bin: Path or name of the OpenCode CLI executable.

        """
        self.opencode_bin = opencode_bin

    def build_command(self, request: TurnRequest) -> tuple[list[str], dict[str, str]]:
        """Return the CLI arguments (without the executable) and extra env for one turn.

        The config, including MCP tokens, goes through `OPENCODE_CONFIG_CONTENT` so nothing
        secret lands on the command line or in the agent's folder.
        """
        args = ["run", "--format", "json"]
        if request.model:
            args += ["--model", request.model]
        if request.resume:
            args += ["--session", request.session_id]
        config: dict[str, Any] = {
            "instructions": [str(self._instructions_file(request))],
            "permission": {"bash": "deny", "edit": "allow", "webfetch": "allow"},
        }
        if request.mcp_servers:
            config["mcp"] = opencode_mcp(request.mcp_servers)
        return args, {"OPENCODE_CONFIG_CONTENT": json.dumps(config)}

    def _instructions_file(self, request: TurnRequest) -> Path:
        folder = request.private_dir or request.workspace.parent
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{request.profile.id}-opencode.md"
        path.write_text(cli_system_prompt(request), encoding="utf-8")
        return path

    async def run(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        """Run one turn and stream its events; the message goes through stdin."""
        executable = resolve_command(self.opencode_bin)
        if executable is None:
            yield EngineEvent("error", "OpenCode nicht gefunden. Bitte installieren.")
            return
        args, env = self.build_command(request)
        names = {key: server.name for key, server in request.mcp_servers.items()}
        parser = OpenCodeParser(names)
        stream = stream_lines(
            [*executable, *args], request.workspace, stdin=request.message, env=env
        )
        async for item in stream:
            if isinstance(item, ProcessEnd):
                yield parser.finish(item)
                return
            for event in parser.feed(item):
                yield event
                if event.kind == "error":
                    await stream.aclose()
                    return


class OpenCodeParser:
    """Turn `opencode run --format json` lines into engine events."""

    def __init__(self, tool_names: dict[str, str] | None = None) -> None:
        """Start a turn with no text yet."""
        self.tool_names = tool_names or {}
        self.session: str | None = None
        self.has_text = False

    def feed(self, raw: bytes) -> list[EngineEvent]:
        """Parse one JSON line."""
        try:
            data: dict[str, Any] = json.loads(raw)
        except json.JSONDecodeError:
            return []
        events: list[EngineEvent] = []
        if data.get("sessionID") and self.session is None:
            self.session = data["sessionID"]
            events.append(EngineEvent("session", data["sessionID"]))
        part = data.get("part") or {}
        kind = data.get("type")
        if kind == "text" and part.get("text", "").strip():
            if self.has_text:
                events.append(EngineEvent("text", "\n\n"))
            self.has_text = True
            events.append(EngineEvent("text", part["text"].strip()))
        if kind == "tool_use":
            events.append(EngineEvent("activity", self._label(part.get("tool", ""))))
        if kind == "error":
            error = data.get("error") or {}
            message = (error.get("data") or {}).get("message") or error.get("name", "")
            events.append(EngineEvent("error", f"OpenCode meldet einen Fehler: {message}"))
        return events

    def _label(self, tool: str) -> str:
        for key, name in self.tool_names.items():
            if tool.startswith(f"{key}_"):
                return f"Nutzt {name}"
        return TOOL_LABELS.get(tool, "Arbeitet")

    def finish(self, end: ProcessEnd) -> EngineEvent:
        """Return the closing event once the process has ended."""
        if end.code == 0 and self.has_text:
            return EngineEvent("done")
        return EngineEvent("error", f"OpenCode hat ohne Ergebnis beendet: {end.describe()}")
