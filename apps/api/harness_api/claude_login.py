"""The person's own Claude Code on this device: where it is and whether they are signed in."""

import asyncio
import json
import os
import shutil
from dataclasses import dataclass
from pathlib import Path

# Antwortet Claude Code nicht, sollen die Einstellungen trotzdem aufgehen.
CHECK_SECONDS = 20.0
NOT_INSTALLED = (
    "Claude Code ist auf diesem Gerät nicht installiert. Die Anleitung steht auf "
    "code.claude.com/docs."
)
NOT_SIGNED_IN = (
    "Claude Code ist nicht angemeldet. Öffne ein Terminal, starte „claude“ und melde dich mit "
    "„/login“ an."
)
NO_SUBSCRIPTION = (
    "Claude Code ist nicht mit einem Abo angemeldet. Die Antworten können extra Geld kosten."
)

# Die eigenen Einstellungen, Skills und Apps der Person aus Claude Code gehören nicht in die Bots.
# Was nicht ausdrücklich erlaubt ist, wird abgelehnt.
ISOLATED = ("--restricted", "--safe-mode", "--strict-mcp-config")


@dataclass(frozen=True)
class ClaudeLogin:
    """How Claude Code is signed in; `subscription` is false when it bills an API key."""

    signed_in: bool
    subscription: bool = False


# Die Harness bringt Claude Code nicht mit, sondern nutzt das installierte. Direkt nach der
# Installation fehlt es noch im Suchpfad laufender Programme, darum zählt auch sein fester Ort.
def find_claude() -> str | None:
    """Return the path of the installed Claude Code, or None."""
    return shutil.which("claude") or shutil.which("claude", path=str(Path.home() / ".local/bin"))


# Was Claude Code sich sonst selbst merkt, käme aus anderen Chats der Person.
def claude_environment() -> dict[str, str]:
    """Return the environment in which Claude Code works for the bots."""
    return {**os.environ, "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1"}


# Gefragt wird Claude Code selbst. Zugangsdaten liest und speichert die Harness nie.
async def read_login(program: str) -> ClaudeLogin:
    """Ask Claude Code whether the person is signed in and with what."""
    try:
        process = await asyncio.create_subprocess_exec(
            program,
            "auth",
            "status",
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
    except OSError:
        return ClaudeLogin(signed_in=False)
    try:
        output, _ = await asyncio.wait_for(process.communicate(), CHECK_SECONDS)
        status = json.loads(output)
    except (TimeoutError, ValueError):
        return ClaudeLogin(signed_in=False)
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()
    return ClaudeLogin(
        signed_in=status.get("loggedIn") is True,
        subscription=status.get("authMethod") == "claude.ai",
    )
