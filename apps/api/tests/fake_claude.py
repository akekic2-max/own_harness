#!/usr/bin/env python3
"""Stand-in for the Claude CLI that prints a fixed stream-json answer."""

import json
import sys

args = sys.argv[1:]
message = args[args.index("-p") + 1]
mode = "resume" if "--resume" in args else "new"


def emit(obj):
    print(json.dumps(obj), flush=True)


if message == "fail":
    print("boom", file=sys.stderr)
    sys.exit(2)


def stream(event):
    emit({"type": "stream_event", "event": event})


emit({"type": "system", "subtype": "init", "session_id": "x"})
stream({"type": "content_block_start", "content_block": {"type": "text"}})
for chunk in ("Hallo ", f"({mode}): {message}"):
    stream({"type": "content_block_delta", "delta": {"type": "text_delta", "text": chunk}})
stream({"type": "content_block_start", "content_block": {"type": "tool_use", "name": "WebSearch"}})
emit({"type": "result", "subtype": "success", "is_error": False, "result": "ignored"})
