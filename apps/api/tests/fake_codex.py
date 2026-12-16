#!/usr/bin/env python3
"""Stand-in for `codex exec --json` that echoes the prompt it got on stdin."""

import json
import sys

args = sys.argv[1:]
prompt = sys.stdin.read()
resume = "resume" in args
thread = args[args.index("resume") + 1] if resume else "thread-1"
model = args[args.index("--model") + 1] if "--model" in args else "standard"


def emit(obj):
    print(json.dumps(obj), flush=True)


emit({"type": "thread.started", "thread_id": thread})
emit({"type": "turn.started"})
emit({"type": "item.started", "item": {"id": "i1", "type": "web_search"}})
text = f"Codex {model} ({'resume' if resume else 'new'}): {prompt}"
emit({"type": "item.completed", "item": {"id": "i2", "type": "agent_message", "text": text}})
emit({"type": "turn.completed", "usage": {}})
