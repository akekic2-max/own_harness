"""Server-sent events: how a running answer reaches the browser piece by piece."""

import json
from collections.abc import AsyncIterator, Mapping

from fastapi.responses import StreamingResponse


def sse(event: str, data: Mapping[str, object]) -> str:
    """Format one server-sent event."""
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


# Ohne diese Angaben würde ein Zwischenspeicher die Teile sammeln und erst am Ende weitergeben.
def event_response(events: AsyncIterator[str]) -> StreamingResponse:
    """Send formatted events to the browser as soon as they arise."""
    return StreamingResponse(
        events,
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
