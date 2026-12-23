"""Approval cards: which app actions pause until the person allows them.

Every tool of a connected app is paused unless its server marks it as read-only
(`readOnlyHint` in the MCP annotations). Tools without that mark ask as a precaution. The pause
is the human-in-the-loop interrupt of Deep Agents (`interrupt_on`), so the action only runs
after the person's decision resumes the conversation.
"""

import json
from collections.abc import Collection, Iterable, Mapping, Sequence
from typing import Any, Literal

from langchain.agents.middleware import InterruptOnConfig
from langchain_core.tools import BaseTool
from langgraph.types import Interrupt

Decision = Literal["approved", "always", "rejected"]
ApprovalStatus = Literal["pending", "approved", "always", "rejected", "expired"]

REJECT_MESSAGE = (
    "Die Person hat diese Aktion abgelehnt. Sie wurde nicht ausgeführt. Versuche sie nicht "
    "erneut und auch nicht auf einem anderen Weg, außer die Person bittet ausdrücklich darum."
)
APPROVAL_PROMPT = (
    "## Freigaben\n\n"
    "Aktionen in verbundenen Apps, die etwas senden, veröffentlichen, ändern, löschen oder "
    "kosten, werden automatisch angehalten: Die Person sieht eine Karte mit allen Angaben und "
    "erlaubt oder lehnt ab. Bitte deshalb nicht zusätzlich im Text um Erlaubnis, sondern rufe "
    "das Tool mit den vollständigen, endgültigen Angaben auf, sobald die Aktion gewünscht ist."
)
UNAVAILABLE_PROMPT = (
    "## Freigaben\n\n"
    "Diese Aktionen brauchen eine Freigabe der Person und sind in diesem Gespräch nicht "
    "verfügbar: {tools}. Wird eine davon gebraucht, sage, dass die Person sie im Einzelchat mit "
    "dir anstoßen kann. Behaupte nie, sie sei ausgeführt."
)


def needs_approval(tool: BaseTool) -> bool:
    """Return whether an app tool must ask first: everything not marked read-only."""
    return (tool.metadata or {}).get("readOnlyHint") is not True


def interrupt_config(names: Iterable[str]) -> dict[str, bool | InterruptOnConfig]:
    """Return the Deep Agents `interrupt_on` mapping that pauses the named tools."""
    return {name: InterruptOnConfig(allowed_decisions=["approve", "reject"]) for name in names}


def approval_id(interrupt: Interrupt, index: int) -> str:
    """Return the stable id of one paused action inside an interrupt."""
    return f"{interrupt.id}-{index}"


def paused_actions(interrupts: Iterable[Interrupt]) -> list[tuple[str, dict[str, Any]]]:
    """Return every paused action with its id, in the order the agent requested them."""
    return [
        (approval_id(interrupt, index), action)
        for interrupt in interrupts
        for index, action in enumerate(interrupt.value["action_requests"])
    ]


def resume_value(
    interrupts: Iterable[Interrupt], decisions: Mapping[str, bool], allowed: Collection[str]
) -> dict[str, Any]:
    """Build the LangGraph resume value; anything neither decided nor allowed is rejected."""
    return {
        interrupt.id: {
            "decisions": [
                {"type": "approve"}
                if decisions.get(approval_id(interrupt, index), action["name"] in allowed)
                else {"type": "reject", "message": REJECT_MESSAGE}
                for index, action in enumerate(interrupt.value["action_requests"])
            ]
        }
        for interrupt in interrupts
    }


def approval_card(
    identifier: str,
    action: Mapping[str, Any],
    app_names: Mapping[str, str],
    tools: Sequence[BaseTool],
) -> dict[str, Any]:
    """Describe one paused action for the chat: app, readable action and all arguments."""
    name = str(action["name"])
    # Custom keys can be prefixes of each other, so the longest match is the right app.
    key = max((k for k in app_names if name.startswith(f"{k}_")), key=len, default="")
    tool = next((entry for entry in tools if entry.name == name), None)
    title = (tool.metadata or {}).get("title") if tool is not None else None
    short = name.removeprefix(f"{key}_") if key else name
    return {
        "id": identifier,
        "tool": name,
        "app_key": key,
        "app": app_names.get(key, ""),
        "action": title if isinstance(title, str) and title else readable_name(short),
        "args": [
            {"name": arg, "value": readable_value(value)} for arg, value in action["args"].items()
        ],
        "status": "pending",
    }


def readable_name(name: str) -> str:
    """Turn a tool name such as `create-pages` into `Create pages`."""
    words = " ".join(name.replace("-", " ").replace("_", " ").split())
    return words[:1].upper() + words[1:]


def readable_value(value: object) -> str:
    """Return an argument as text; nested values become indented JSON, nothing is cut off."""
    if isinstance(value, str):
        return value
    return json.dumps(value, ensure_ascii=False, indent=2)
