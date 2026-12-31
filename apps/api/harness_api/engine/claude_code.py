"""Agent engine that answers with the person's own Claude Code, and so with their Claude plan.

Every turn starts the installed, unmodified program (`claude -p`). It works in the bot's folder:
it reads there and in the company knowledge, and writes only memory and drafts. Apps, approvals,
goal runs and questions to other bots are not connected yet.
"""

import asyncio
import json
import os
import tempfile
from collections.abc import AsyncIterator
from contextlib import suppress
from pathlib import Path, PurePath
from typing import Any

from harness_api.chat_models import RECOMMENDED
from harness_api.claude_login import NOT_INSTALLED, NOT_SIGNED_IN, find_claude
from harness_api.engine.base import EngineEvent, TurnRequest
from harness_api.engine.deep_agents import APPROVAL_GONE, activity_labels, known_paths
from harness_api.goals import GOALS_PATH, goal_path
from harness_api.i18n import normalize_language, tr
from harness_api.model_access import CLAUDE_CODE
from harness_api.workspace import list_skills

TOOLS = "Read,Glob,Grep,Edit,Write"
# Schreiben darf der Bot nur hier. Seine Rolle, seine Skills und das Firmenwissen bleiben fest.
# Unter „ziele“ liegt nur ein Ziel, das er gerade neu anlegt. Bestehende erlaubt `command` einzeln.
WRITABLE = ("memories", "ziele", "entwuerfe")
# Eine Zeile kann den Inhalt einer ganzen Datei enthalten.
LINE_LIMIT = 16 * 1024 * 1024
# So lange darf Claude Code nach der Antwort noch den Chat speichern.
SAVE_SECONDS = 5.0

CHAT_GONE = "Claude Code hat diesen Chat nicht mehr gespeichert. Bitte beginne einen neuen Chat."
NO_GOAL_RUNS = (
    "Die tägliche Arbeit an Zielen geht mit dem Claude-Abo noch nicht. Bitte wähle für diesen Bot "
    "ein anderes Modell."
)

# Die Regeln der Bots nennen Pfade und Werkzeuge der anderen Engine. Hier steht, was davon gilt.
SETUP_PROMPT = """
## Deine Umgebung

- Pfade, die mit / beginnen, liegen in deinem Ordner {workspace}. /memories/user/buffer.md ist also
  {workspace}/memories/user/buffer.md.
- Woanders liegt /wissen/: {knowledge}.
{goals}- Schreiben kannst du nur unter /memories/, /ziele/ und /entwuerfe/.
- Verbundene Apps, wissen_melden, ziel_update, frage_bot, Unteragenten und Werkzeuge für Bilder
  hast du hier nicht.
  Braucht eine Aufgabe eines davon, sag das der Person offen.
""".strip()

# Welche Statuszeile zu welchem Werkzeug von Claude Code gehört.
ACTIVITIES = {
    "Read": "read_file",
    "Write": "write_file",
    "Edit": "edit_file",
    "Glob": "glob",
    "Grep": "grep",
}


# Je Antwort läuft das Programm einmal. Den Chat merkt es sich selbst unter der thread_id.
class ClaudeCodeEngine:
    """Run agent turns with Claude Code."""

    def __init__(self, data_dir: Path) -> None:
        """Use the shared knowledge in this data folder."""
        self.knowledge = data_dir / "wissen"

    async def run(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        """Run one turn and stream its text and activity."""
        language = normalize_language(request.language)
        program = find_claude()
        if program is None:
            yield EngineEvent("error", tr(NOT_INSTALLED, language))
            return
        # Eine offene Freigabe stammt noch vom vorigen Modell, sie kennt Claude Code nicht.
        if request.decisions is not None:
            yield EngineEvent("error", tr(APPROVAL_GONE, language))
            return
        if request.goal_updates is not None:
            yield EngineEvent("error", tr(NO_GOAL_RUNS, language))
            return
        # Der Prompt steht in einer Datei, weil Windows die Länge eines Befehls begrenzt.
        with tempfile.TemporaryDirectory(prefix="harness-") as folder:
            prompt = Path(folder) / "prompt.md"
            prompt.write_text(self.system_prompt(request), encoding="utf-8")
            try:
                async for event in self._answer(program, request, prompt, language):
                    yield event
            except (OSError, ValueError) as error:
                yield error_event(str(error), language)

    def system_prompt(self, request: TurnRequest) -> str:
        """Return the rules, the setup and everything the bot always knows."""
        workspace = request.workspace
        parts = [
            request.profile.system_prompt(),
            SETUP_PROMPT.format(
                workspace=workspace.as_posix(),
                knowledge=self.knowledge.as_posix(),
                goals="".join(
                    f"- Woanders liegt {goal_path(slug)}: {folder.as_posix()}.\n"
                    for slug, folder in request.goals.items()
                ),
            ),
        ]
        for path in known_paths(request):
            file = self._real_path(request, path)
            if file.is_file():
                text = file.read_text(encoding="utf-8")
                parts.append(f'<datei pfad="{path}">\n{text}\n</datei>')
        skills = "\n".join(
            f"- {skill.name}: {skill.description} ({skill.path})"
            for skill in list_skills(workspace)
        )
        if skills:
            parts.append(f"## Skills\n\nLies vor einer passenden Aufgabe die Datei.\n\n{skills}")
        return "\n\n".join(parts)

    def command(self, program: str, request: TurnRequest, prompt: Path) -> list[str]:
        """Return the call for one turn; the message itself goes in through stdin."""
        command = [
            program,
            "-p",
            *("--resume" if request.resume else "--session-id", request.thread_id),
            *("--model", request.model or RECOMMENDED[CLAUDE_CODE]),
            *("--output-format", "stream-json", "--verbose", "--include-partial-messages"),
            *("--system-prompt-file", str(prompt), "--system-prompt-snapshot", "off"),
            *("--add-dir", str(self.knowledge)),
            # Die eigenen Einstellungen, Skills und Apps der Person aus Claude Code gehören nicht
            # in den Bot. Was nicht ausdrücklich erlaubt ist, wird abgelehnt.
            *("--restricted", "--safe-mode", "--strict-mcp-config"),
            *("--tools", TOOLS, "--permission-mode", "dontAsk"),
        ]
        # Wen ein anderer Bot fragt, der ändert dabei nichts an seinem Gedächtnis.
        writable = ["entwuerfe"] if request.consulted_by else WRITABLE
        rules = [f"Edit(./{name}/**)" for name in writable]
        for folder in request.goals.values():
            command += ["--add-dir", str(folder)]
            if not request.consulted_by:
                rules.append(f"Edit({_rule_path(folder)}/**)")
        command += ["--allowedTools", ",".join(rules)]
        if request.effort:
            command += ["--effort", request.effort]
        return command

    def _real_path(self, request: TurnRequest, path: str) -> Path:
        """Translate a path from the bot's rules into one on this device."""
        if path.startswith("/wissen/"):
            return self.knowledge / path.removeprefix("/wissen/")
        if path.startswith(f"{GOALS_PATH}/"):
            slug, file = path.removeprefix(f"{GOALS_PATH}/").split("/", 1)
            return request.goals[slug] / file
        return request.workspace / path.lstrip("/")

    async def _answer(
        self, program: str, request: TurnRequest, prompt: Path, language: str
    ) -> AsyncIterator[EngineEvent]:
        """Start Claude Code, hand it the message and turn its output into events."""
        process = await asyncio.create_subprocess_exec(
            *self.command(program, request, prompt),
            cwd=request.workspace,
            env={**os.environ, "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1"},
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
            limit=LINE_LIMIT,
        )
        assert process.stdin is not None  # noqa: S101 - PIPE set above
        assert process.stdout is not None  # noqa: S101 - PIPE set above
        output = ClaudeOutput(language)
        try:
            process.stdin.write(as_message(request.message).encode())
            process.stdin.close()
            async for line in process.stdout:
                for event in output.events(line):
                    yield event
                if output.end:
                    break
            # Nach dem letzten Ereignis hört niemand mehr zu und das Programm wird beendet. Es kommt
            # darum erst, wenn Claude Code den Chat zum Fortsetzen gespeichert hat.
            with suppress(TimeoutError):
                await asyncio.wait_for(process.wait(), SAVE_SECONDS)
            yield output.end or error_event(output.last_words, language)
        finally:
            if process.returncode is None:
                process.kill()
                await process.wait()


# Claude Code schreibt je Zeile ein JSON-Objekt. Hier wird daraus, was der Chat zeigt.
class ClaudeOutput:
    """Reads the lines Claude Code prints while it answers."""

    def __init__(self, language: str) -> None:
        """Start before the first line; `end` is set by the last one."""
        self.language = language
        self.labels = activity_labels(language)
        self.end: EngineEvent | None = None
        self.last_words = ""
        self._has_text = False

    def events(self, line: bytes) -> list[EngineEvent]:
        """Return what one line means for the chat."""
        text = line.decode(errors="replace").strip()
        try:
            data = json.loads(text)
        except ValueError:
            # Kein JSON ist eine Meldung von Claude Code selbst, etwa ein falscher Aufruf.
            self.last_words = text or self.last_words
            return []
        if data.get("type") == "stream_event":
            return self._stream(data["event"])
        if data.get("type") == "result":
            self.end = self._result(data)
        return []

    # Zwischen zwei Textstücken liegt Arbeit, darum beginnt danach ein neuer Absatz.
    def _stream(self, event: dict[str, Any]) -> list[EngineEvent]:
        if event["type"] == "content_block_start":
            block = event["content_block"]
            if block["type"] == "tool_use":
                label = self.labels.get(ACTIVITIES.get(block["name"], ""))
                return [EngineEvent("activity", label or tr("Arbeitet", self.language))]
            if block["type"] == "text" and self._has_text:
                return [EngineEvent("text", "\n\n")]
        if event["type"] == "content_block_delta" and event["delta"]["type"] == "text_delta":
            self._has_text = True
            return [EngineEvent("text", event["delta"]["text"])]
        return []

    def _result(self, data: dict[str, Any]) -> EngineEvent:
        if data.get("is_error"):
            details = data.get("result") or "; ".join(data.get("errors", []))
            return error_event(details or data.get("subtype", ""), self.language)
        return EngineEvent("done")


# Am Anfang wäre ein „/clear“ ein Befehl an Claude Code und bliebe ohne Antwort.
def as_message(text: str) -> str:
    """Return the message so that Claude Code never takes it for a command."""
    return f"Nachricht: {text}" if text.lstrip().startswith("/") else text


# Claude Code erwartet absolute Pfade in Regeln mit zwei Schrägstrichen und unter Windows das
# Laufwerk als Ordner: „C:\\Daten“ wird zu „//c/Daten“. Ein falscher Pfad fällt nicht auf, der Bot
# dürfte sein Ziel dann nur nicht mehr ändern.
def _rule_path(folder: PurePath) -> str:
    """Return an absolute folder the way permission rules of Claude Code spell it."""
    drive = folder.drive.rstrip(":").lower()
    return f"/{'/' + drive if drive else ''}{folder.as_posix().removeprefix(folder.drive)}"


# Zwei Fehler kann die Person selbst beheben, dafür gibt es klare Sätze. Alles andere, etwa ein
# erreichtes Limit, sagt Claude Code selbst.
def error_event(details: str, language: str) -> EngineEvent:
    """Return the error event for a failed turn."""
    if "/login" in details:
        return EngineEvent("error", tr(NOT_SIGNED_IN, language))
    if "No conversation found" in details:
        return EngineEvent("error", tr(CHAT_GONE, language))
    return EngineEvent("error", tr(f"Der Agent ist auf einen Fehler gestoßen: {details}", language))
