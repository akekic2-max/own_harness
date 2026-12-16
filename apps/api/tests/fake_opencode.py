#!/usr/bin/env python3
"""Stand-in for `opencode run --format json` that echoes the prompt it got on stdin."""

import json
import os
import sys

args = sys.argv[1:]
prompt = sys.stdin.read()
session = args[args.index("--session") + 1] if "--session" in args else "ses_new"
config = json.loads(os.environ["OPENCODE_CONFIG_CONTENT"])


def emit(kind, **fields):
    print(json.dumps({"type": kind, "sessionID": session, **fields}), flush=True)


emit("step_start", part={"type": "step-start"})
emit("tool_use", part={"type": "tool", "tool": "websearch", "state": {"status": "completed"}})
mode = "resume" if "--session" in args else "new"
instructions = "mit Anweisungen" if config.get("instructions") else "ohne Anweisungen"
emit("text", part={"type": "text", "text": f"OpenCode ({mode}, {instructions}): {prompt}"})
emit("step_finish", part={"type": "step-finish"})
