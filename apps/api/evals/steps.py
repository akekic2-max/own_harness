"""Read what a bot did from its saved conversations, step by step."""

from pathlib import Path

from langchain_core.messages import AIMessage, BaseMessage, ToolMessage
from langgraph.checkpoint.sqlite import SqliteSaver

RESULT_LIMIT = 1500


# Die Harness speichert nach jedem Schritt nur, was neu ist. Alle Änderungen der Reihe nach ergeben
# den Verlauf. So ist auch bei einem Abbruch zu sehen, was zuletzt fertig wurde.
def read_steps(path: Path) -> list[str]:
    """Return every tool call, tool result and answer of all conversations in order."""
    if not path.is_file():
        return []
    with SqliteSaver.from_conn_string(str(path)) as saver:
        entries = sorted(saver.list(None), key=lambda entry: entry.checkpoint["id"])
    messages: dict[str, BaseMessage] = {}
    for entry in entries:
        for _, channel, value in entry.pending_writes or []:
            if channel != "messages":
                continue
            for item in value if isinstance(value, list) else [value]:
                if isinstance(item, BaseMessage):
                    messages.setdefault(item.id or str(len(messages)), item)
    return [step for message in messages.values() for step in _steps(message)]


def _steps(message: BaseMessage) -> list[str]:
    """Return one line per tool call, result or answer in a message."""
    if isinstance(message, ToolMessage):
        return [f"Ergebnis {message.name}: {message.text[:RESULT_LIMIT]}"]
    if not isinstance(message, AIMessage):
        return []
    calls = [f"Aufruf {call['name']}: {call['args']}" for call in message.tool_calls]
    return ([f"Antwort: {message.text}"] if message.text else []) + calls
