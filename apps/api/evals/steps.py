"""Read what a bot did from its saved conversations, step by step."""

from pathlib import Path

from langchain_core.messages import AIMessage, BaseMessage, ToolMessage
from langgraph.checkpoint.sqlite import SqliteSaver

RESULT_LIMIT = 1500


# Die Harness speichert nach jedem Schritt. So ist auch bei einem Abbruch zu sehen, was zuletzt
# fertig wurde.
def read_steps(path: Path) -> list[str]:
    """Return every tool call, tool result and answer of all conversations in order."""
    if not path.is_file():
        return []
    latest: dict[tuple[str, str], list[BaseMessage]] = {}
    with SqliteSaver.from_conn_string(str(path)) as saver:
        # Die neuesten Stände kommen zuerst und enthalten alle früheren Nachrichten.
        for entry in saver.list(None):
            place = entry.config["configurable"]
            key = (place["thread_id"], place.get("checkpoint_ns", ""))
            latest.setdefault(key, entry.checkpoint["channel_values"].get("messages", []))
    return [step for messages in latest.values() for item in messages for step in _steps(item)]


def _steps(message: BaseMessage) -> list[str]:
    """Return one line per tool call, result or answer in a message."""
    if isinstance(message, ToolMessage):
        return [f"Ergebnis {message.name}: {message.text[:RESULT_LIMIT]}"]
    if not isinstance(message, AIMessage):
        return []
    calls = [f"Aufruf {call['name']}: {call['args']}" for call in message.tool_calls]
    return ([f"Antwort: {message.text}"] if message.text else []) + calls
