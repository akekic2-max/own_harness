"""Agent engine that runs each turn through the unmodified Claude Code CLI (`claude -p`).

Intended for local testing by one person signed in to their own Claude account.
"""

import asyncio
import json
from collections.abc import AsyncIterator
from typing import Any

from harness_api.engine.base import EngineEvent, TurnRequest
from harness_api.engine.cli import resolve_command
from harness_api.workspace import list_skills, list_subagents

ALLOWED_TOOLS = ("WebSearch", "WebFetch", "Read", "Glob", "Grep", "Edit", "Write", "Task")
# Tool names in agent.json mapped to the CLI's built-in tools.
CLI_TOOLS = {"web_search": ["WebSearch", "WebFetch"]}
DISALLOWED_TOOLS = ("Bash",)
STREAM_LIMIT = 16 * 1024 * 1024

ACTIVITY_LABELS = {
    "WebSearch": "Sucht im Web",
    "WebFetch": "Liest eine Webseite",
    "Read": "Liest eine Datei",
    "Glob": "Durchsucht Dateien",
    "Grep": "Durchsucht Dateien",
    "Edit": "Aktualisiert Notizen",
    "Write": "Schreibt eine Datei",
    "Task": "Gibt eine Teilaufgabe ab",
}


class ClaudeCliEngine:
    """Run agent turns with `claude -p --output-format stream-json`."""

    def __init__(self, claude_bin: str = "claude", model: str | None = None) -> None:
        """Create the engine.

        Args:
            claude_bin: Path or name of the Claude Code CLI executable.
            model: Optional model alias or name passed to `--model`.

        """
        self.claude_bin = claude_bin
        self.model = model

    def build_command(self, request: TurnRequest) -> list[str]:
        """Return the CLI arguments for one turn."""
        session_flag = "--resume" if request.resume else "--session-id"
        command = [
            self.claude_bin,
            "-p",
            request.message,
            "--output-format",
            "stream-json",
            "--verbose",
            "--include-partial-messages",
            session_flag,
            request.session_id,
            "--append-system-prompt",
            cli_system_prompt(request),
            "--permission-mode",
            "acceptEdits",
            "--allowedTools",
            *ALLOWED_TOOLS,
            *(f"mcp__{key}" for key in request.mcp_servers),
            "--disallowedTools",
            *DISALLOWED_TOOLS,
        ]
        command += mcp_arguments(request)
        agents = cli_subagents(request)
        if agents:
            command += ["--agents", json.dumps(agents, ensure_ascii=False)]
        model = request.model or self.model
        if model:
            command += ["--model", model]
        return command

    async def run(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        """Run one turn and stream its events."""
        try:
            command = self.build_command(request)
            command[:1] = resolve_command(self.claude_bin) or command[:1]
            process = await asyncio.create_subprocess_exec(
                *command,
                cwd=request.workspace,
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                limit=STREAM_LIMIT,
            )
        except FileNotFoundError:
            yield EngineEvent("error", f"Claude-CLI nicht gefunden ({self.claude_bin}).")
            return
        try:
            names = {key: server.name for key, server in request.mcp_servers.items()}
            async for event in self._read_events(process, names):
                yield event
        finally:
            if process.returncode is None:
                process.kill()
                await process.wait()

    async def _read_events(
        self, process: asyncio.subprocess.Process, names: dict[str, str]
    ) -> AsyncIterator[EngineEvent]:
        assert process.stdout is not None and process.stderr is not None  # noqa: S101 - PIPE set
        parser = StreamParser(names)
        async for raw in process.stdout:
            events = parser.feed(raw)
            for event in events:
                yield event
            if events and events[-1].kind in ("done", "error"):
                return
        stderr = (await process.stderr.read()).decode(errors="replace").strip()
        await process.wait()
        detail = stderr.splitlines()[-1] if stderr else f"Exit-Code {process.returncode}"
        yield EngineEvent("error", f"Claude-CLI hat ohne Ergebnis beendet: {detail}")


def mcp_arguments(request: TurnRequest) -> list[str]:
    """Write the agent's MCP config to its private folder and return the CLI flags for it.

    The file lives outside the agent's own folder so the agent cannot read the secrets.
    `--strict-mcp-config` keeps the developer's other MCP servers away from the agents.
    """
    if not request.mcp_servers or request.private_dir is None:
        return ["--strict-mcp-config"]
    servers = {key: cli_server(server.config) for key, server in request.mcp_servers.items()}
    request.private_dir.mkdir(parents=True, exist_ok=True)
    path = request.private_dir / f"{request.profile.id}-mcp.json"
    path.write_text(json.dumps({"mcpServers": servers}), encoding="utf-8")
    path.chmod(0o600)
    return ["--mcp-config", str(path), "--strict-mcp-config"]


def cli_server(config: dict[str, Any]) -> dict[str, Any]:
    """Convert a neutral server config into the CLI's `mcpServers` entry."""
    if "url" in config:
        return {"type": "http", "url": config["url"], "headers": config.get("headers", {})}
    return {"type": "stdio", **config}


def cli_subagents(request: TurnRequest) -> dict[str, dict[str, object]]:
    """Turn the agent folder's `subagents/<name>/` into the CLI's `--agents` definitions."""
    agents: dict[str, dict[str, object]] = {}
    for info in list_subagents(request.workspace):
        spec: dict[str, object] = {"description": info.description, "prompt": info.instructions}
        tools = [tool for name in info.tools for tool in CLI_TOOLS.get(name, [])]
        if tools:
            spec["tools"] = [*tools, "Read", "Glob", "Grep"]
        agents[info.name] = spec
    return agents


def cli_system_prompt(request: TurnRequest) -> str:
    """Give the CLI the same Deep Agents layout: AGENTS.md as memory, skills on demand.

    Paths in the agent folder start with `/` for Deep Agents; the CLI runs inside the folder,
    so the same files are addressed relative to it.
    """
    memory = (request.workspace / "AGENTS.md").read_text(encoding="utf-8")
    skills = "\n".join(
        f"- {s.name}: {s.description} (Datei: .{s.path})" for s in list_skills(request.workspace)
    )
    return "\n\n".join(
        [
            request.profile.system_prompt().replace("/AGENTS.md", "./AGENTS.md"),
            "<agent_memory>\n" + memory + "\n</agent_memory>",
            "Skills (lies die Datei, bevor du den Skill anwendest):\n" + (skills or "- keine"),
        ]
    )


class StreamParser:
    """Turn `stream-json` lines from the CLI into engine events."""

    def __init__(self, tool_names: dict[str, str] | None = None) -> None:
        """Start with no text emitted yet.

        Args:
            tool_names: Display names of connected MCP servers, keyed by server key.

        """
        self.has_text = False
        self.tool_names = tool_names or {}

    def _label(self, tool: str) -> str:
        if tool.startswith("mcp__"):
            key = tool.split("__")[1]
            return f"Nutzt {self.tool_names.get(key, key)}"
        return ACTIVITY_LABELS.get(tool, "Arbeitet")

    def feed(self, raw: bytes) -> list[EngineEvent]:
        """Parse one output line and return the events it produces."""
        try:
            data: dict[str, Any] = json.loads(raw)
        except json.JSONDecodeError:
            return []
        if data.get("type") == "stream_event":
            return self._stream_event(data.get("event", {}))
        if data.get("type") == "result":
            return self._result(data)
        return []

    def _stream_event(self, event: dict[str, Any]) -> list[EngineEvent]:
        if event.get("type") == "content_block_start":
            block = event.get("content_block", {})
            if block.get("type") == "tool_use":
                return [EngineEvent("activity", self._label(block.get("name", "")))]
            if block.get("type") == "text" and self.has_text:
                return [EngineEvent("text", "\n\n")]
        if event.get("type") == "content_block_delta":
            delta = event.get("delta", {})
            if delta.get("type") == "text_delta" and delta.get("text"):
                self.has_text = True
                return [EngineEvent("text", delta["text"])]
        return []

    def _result(self, data: dict[str, Any]) -> list[EngineEvent]:
        if data.get("is_error") or data.get("subtype") != "success":
            detail = data.get("result") or data.get("subtype") or "unbekannter Fehler"
            return [EngineEvent("error", f"Claude-CLI meldet einen Fehler: {detail}")]
        if not self.has_text and data.get("result"):
            return [EngineEvent("text", data["result"]), EngineEvent("done")]
        return [EngineEvent("done")]
