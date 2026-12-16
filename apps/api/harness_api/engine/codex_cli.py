"""Agent engine that runs each turn through the unmodified OpenAI Codex CLI (`codex exec`).

The CLI signs in with the person's own ChatGPT plan, so this engine is meant for local use
by that one person, like the Claude CLI engine.
"""

import json
import re
from collections.abc import AsyncIterator
from typing import Any

from harness_api.engine.base import EngineEvent, McpServer, TurnRequest
from harness_api.engine.claude_cli import cli_system_prompt
from harness_api.engine.cli import ProcessEnd, resolve_command, stream_lines

ITEM_LABELS = {
    "web_search": "Sucht im Web",
    "command_execution": "Führt einen Arbeitsschritt aus",
    "file_change": "Aktualisiert Dateien",
    "todo_list": "Plant die nächsten Schritte",
}


def _toml(value: str) -> str:
    """Encode a string as a TOML basic string (JSON escapes are valid TOML)."""
    return json.dumps(value, ensure_ascii=True)


def token_env(key: str) -> str:
    """Name of the environment variable that carries an MCP server's token."""
    return "HARNESS_MCP_TOKEN_" + re.sub(r"[^A-Z0-9]", "_", key.upper())


def codex_mcp(servers: dict[str, McpServer]) -> tuple[list[str], dict[str, str]]:
    """Return `-c` overrides for the agent's MCP servers and the env vars with their tokens.

    Tokens travel as environment variables (`bearer_token_env_var`), never on the command line.
    """
    args: list[str] = []
    env: dict[str, str] = {}
    for key, server in servers.items():
        prefix = f"mcp_servers.{key}"
        config = server.config
        if "url" in config:
            args += ["-c", f"{prefix}.url={_toml(config['url'])}"]
            auth = config.get("headers", {}).get("Authorization", "")
            if auth.startswith("Bearer "):
                env[token_env(key)] = auth.removeprefix("Bearer ")
                args += ["-c", f"{prefix}.bearer_token_env_var={_toml(token_env(key))}"]
        else:
            args += ["-c", f"{prefix}.command={_toml(config['command'])}"]
            args += ["-c", f"{prefix}.args={json.dumps(config.get('args', []))}"]
    return args, env


class CodexCliEngine:
    """Run agent turns with `codex exec --json`."""

    def __init__(self, codex_bin: str = "codex") -> None:
        """Create the engine.

        Args:
            codex_bin: Path or name of the Codex CLI executable.

        """
        self.codex_bin = codex_bin

    def build_command(self, request: TurnRequest) -> tuple[list[str], dict[str, str]]:
        """Return the CLI arguments (without the executable) and extra env for one turn."""
        args = [
            "exec",
            "--json",
            "--skip-git-repo-check",
            # Keep the person's own Codex config (default model, MCP servers) away from the
            # agents, like --strict-mcp-config does for Claude. Sign-in still works.
            "--ignore-user-config",
            "--sandbox",
            "workspace-write",
            "--cd",
            str(request.workspace),
            "-c",
            f"developer_instructions={_toml(cli_system_prompt(request))}",
        ]
        if "web_search" in request.profile.template.config.get("tools", []):
            args += ["-c", 'web_search="live"']
        mcp_args, env = codex_mcp(request.mcp_servers)
        args += mcp_args
        if request.model:
            args += ["--model", request.model]
        if request.resume:
            args += ["resume", request.session_id]
        args.append("-")
        return args, env

    async def run(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        """Run one turn and stream its events; the message goes through stdin."""
        executable = resolve_command(self.codex_bin)
        if executable is None:
            yield EngineEvent("error", "Codex-CLI nicht gefunden. Bitte installieren.")
            return
        args, env = self.build_command(request)
        names = {key: server.name for key, server in request.mcp_servers.items()}
        parser = CodexParser(names)
        stream = stream_lines(
            [*executable, *args], request.workspace, stdin=request.message, env=env
        )
        async for item in stream:
            if isinstance(item, ProcessEnd):
                yield parser.finish(item)
                return
            for event in parser.feed(item):
                yield event
                if event.kind in ("done", "error"):
                    await stream.aclose()
                    return


class CodexParser:
    """Turn `codex exec --json` lines into engine events."""

    def __init__(self, tool_names: dict[str, str] | None = None) -> None:
        """Start a turn with no text yet."""
        self.tool_names = tool_names or {}
        self.has_text = False
        self.last_error = ""

    def feed(self, raw: bytes) -> list[EngineEvent]:
        """Parse one JSONL line."""
        try:
            data: dict[str, Any] = json.loads(raw)
        except json.JSONDecodeError:
            return []
        kind = data.get("type")
        if kind == "thread.started" and data.get("thread_id"):
            return [EngineEvent("session", data["thread_id"])]
        if kind == "item.started":
            return self._activity(data.get("item", {}))
        if kind == "item.completed":
            return self._completed(data.get("item", {}))
        if kind == "turn.completed":
            return [EngineEvent("done")]
        if kind == "turn.failed":
            message = (data.get("error") or {}).get("message") or self.last_error
            return [EngineEvent("error", f"ChatGPT meldet einen Fehler: {message}")]
        if kind == "error":
            self.last_error = data.get("message", "")
        return []

    def _activity(self, item: dict[str, Any]) -> list[EngineEvent]:
        if item.get("type") == "mcp_tool_call":
            server = item.get("server", "")
            return [EngineEvent("activity", f"Nutzt {self.tool_names.get(server, server)}")]
        label = ITEM_LABELS.get(item.get("type", ""))
        return [EngineEvent("activity", label)] if label else []

    def _completed(self, item: dict[str, Any]) -> list[EngineEvent]:
        if item.get("type") != "agent_message" or not item.get("text"):
            return []
        events = [EngineEvent("text", "\n\n")] if self.has_text else []
        self.has_text = True
        return [*events, EngineEvent("text", item["text"])]

    def finish(self, end: ProcessEnd) -> EngineEvent:
        """Return the closing event when the process ended without `turn.completed`."""
        if end.code == 0 and self.has_text:
            return EngineEvent("done")
        detail = self.last_error or end.describe()
        return EngineEvent("error", f"Codex-CLI hat ohne Ergebnis beendet: {detail}")
