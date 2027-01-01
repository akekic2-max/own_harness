"""The person's own Claude Code on this device: where it is, its sign-in and its models."""

import asyncio
import json
import os
import shutil
from dataclasses import dataclass
from pathlib import Path
from typing import Any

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
NO_MODEL = "Dieses Modell gibt es mit deinem Claude-Abo nicht. Bitte wähle ein anderes."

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
        status = json.loads(await _ask(program, "auth", "status"))
    except ValueError:
        return ClaudeLogin(signed_in=False)
    return ClaudeLogin(
        signed_in=status.get("loggedIn") is True,
        subscription=status.get("authMethod") == "claude.ai",
    )


# Mit dieser Anfrage nennt Claude Code seine eigene Modellauswahl. Ein Modell antwortet dabei nicht,
# es kostet also nichts vom Limit.
async def read_models(program: str) -> list[dict[str, Any]]:
    """Ask Claude Code which models it offers; an empty list when it does not say."""
    question = {
        "type": "control_request",
        "request_id": "models",
        "request": {"subtype": "initialize"},
    }
    output = await _ask(
        program,
        "-p",
        *("--input-format", "stream-json", "--output-format", "stream-json", "--verbose"),
        *ISOLATED,
        "--no-session-persistence",
        message=json.dumps(question) + "\n",
    )
    for line in output.splitlines():
        try:
            data = json.loads(line)
            if data["type"] == "control_response":
                models = data["response"]["response"]["models"]
                return [model for model in models if isinstance(model, dict)]
        except (ValueError, KeyError, TypeError):
            continue
    return []


# Schweigt Claude Code, kommt ein leerer Text statt eines Fehlers. So gehen die Einstellungen auf
# und die anderen Anbieter bleiben wählbar.
async def _ask(program: str, *args: str, message: str = "") -> str:
    """Return what Claude Code prints for one call, or nothing when it fails to answer."""
    try:
        process = await asyncio.create_subprocess_exec(
            program,
            *args,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
    except OSError:
        return ""
    try:
        output, _ = await asyncio.wait_for(process.communicate(message.encode()), CHECK_SECONDS)
        return output.decode(errors="replace")
    except TimeoutError:
        return ""
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()


# Beides kann die Person selbst beheben. Ein klarer Satz hilft dabei mehr als die englische Meldung.
def explain(details: str) -> str | None:
    """Return a readable sentence for an error the person can fix, or None."""
    if "/login" in details:
        return NOT_SIGNED_IN
    if "issue with the selected model" in details:
        return NO_MODEL
    return None
