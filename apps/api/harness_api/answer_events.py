"""What chats and group chats read from an engine's events in the same way."""

import json

from harness_api.engine import EngineEvent


def media_item(event: EngineEvent) -> dict[str, str] | None:
    """Return the SSE payload of a media event, or None if it is incomplete."""
    data: object = event.data or {}
    if not event.data and event.text.lstrip().startswith("{"):
        try:
            data = json.loads(event.text)
        except ValueError:
            data = {}
    if not isinstance(data, dict):
        return None
    path = str(data.get("path", ""))
    kind = str(data.get("kind", ""))
    name = str(data.get("name", ""))
    if not path or not name or kind not in ("image", "video"):
        return None
    return {"path": path, "kind": kind, "name": name}


def apply_event(event: EngineEvent, answer: list[str], error: str | None) -> str | None:
    """Collect answer text; return the error that stands after this event."""
    if event.kind == "text":
        answer.append(event.text)
    if event.kind == "done":
        return None
    if event.kind == "error":
        return event.text
    return error
