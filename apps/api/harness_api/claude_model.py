"""Ask the person's own Claude Code a single question, for help such as drafting a new bot.

Whole chats run through `engine/claude_code.py`. Here there are no files and no tools.
"""

import json
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, SystemMessage
from langchain_core.outputs import ChatGeneration, ChatResult

from harness_api.claude_login import (
    ISOLATED,
    NOT_INSTALLED,
    NOT_SIGNED_IN,
    claude_environment,
    find_claude,
)

ANSWER_SECONDS = 300.0
NO_TOOLS = (
    "Mit dem Claude-Abo geht das noch nicht. Dafür braucht es das ChatGPT-Abo oder einen "
    "API-Schlüssel."
)


# Sieht für die Hilfsaufgaben aus wie jedes andere Modell, darum müssen sie das Abo nicht kennen.
class ClaudeCodeModel(BaseChatModel):
    """Answers text with text, billed to the person's Claude plan."""

    model: str

    @property
    def _llm_type(self) -> str:
        return "claude-code"

    # Claude Code nutzt nur seine eigenen Werkzeuge. Wer andere braucht, etwa der Kurator, bekommt
    # statt eines Absturzes einen klaren Satz.
    def bind_tools(self, *_: Any, **__: Any) -> Any:  # noqa: ANN401
        """Refuse tools with a sentence the person can read."""
        raise RuntimeError(NO_TOOLS)

    def _generate(self, messages: list[BaseMessage], *_: Any, **__: Any) -> ChatResult:  # noqa: ANN401
        program = find_claude()
        if program is None:
            raise RuntimeError(NOT_INSTALLED)
        rules = [str(item.text) for item in messages if isinstance(item, SystemMessage)]
        question = [str(item.text) for item in messages if not isinstance(item, SystemMessage)]
        # Der leere Ordner sorgt dafür, dass Claude Code keine fremden Dateien mitliest. Die Regeln
        # stehen in einer Datei, weil Windows die Länge eines Befehls begrenzt.
        with tempfile.TemporaryDirectory(prefix="harness-") as folder:
            prompt = Path(folder) / "prompt.md"
            prompt.write_text("\n\n".join(rules) or "Antworte knapp.", encoding="utf-8")
            result = subprocess.run(
                [
                    program,
                    *("-p", "--model", self.model, "--output-format", "json"),
                    *("--system-prompt-file", str(prompt), "--tools", ""),
                    *ISOLATED,
                    "--no-session-persistence",
                ],
                input=as_message("\n\n".join(question)),
                cwd=folder,
                env=claude_environment(),
                capture_output=True,
                encoding="utf-8",
                errors="replace",
                timeout=ANSWER_SECONDS,
                check=False,
            )
        answer = AIMessage(content=read_answer(result.stdout, result.stderr))
        return ChatResult(generations=[ChatGeneration(message=answer)])


# Am Anfang wäre ein „/clear“ ein Befehl an Claude Code und bliebe ohne Antwort.
def as_message(text: str) -> str:
    """Return the message so that Claude Code never takes it for a command."""
    return f"Nachricht: {text}" if text.lstrip().startswith("/") else text


# Claude Code antwortet mit einem JSON-Objekt. Fehlt es, ist der Aufruf selbst gescheitert.
def read_answer(output: str, errors: str) -> str:
    """Return the answer, or raise with what went wrong."""
    try:
        data = json.loads(output)
    except ValueError:
        data = {"is_error": True, "result": (output or errors).strip()}
    text = str(data.get("result") or "")
    if not data.get("is_error"):
        return text
    raise RuntimeError(NOT_SIGNED_IN if "/login" in text else text)
