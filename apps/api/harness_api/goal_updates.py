"""Progress reports for goals: the `ziel_update` tool used by the daily heartbeat.

Bots report per active goal what they did, the current state and whether they need a
decision or information from the person. Reports are stored in the `goal_updates` table
and shown on the goals dashboard; the goal file itself keeps the canonical format.
"""

from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from langchain_core.tools import BaseTool, StructuredTool
from pydantic import BaseModel, Field

from harness_api.goals import Goal, list_goals
from harness_api.store import Store

GOAL_UPDATE_TOOL_NAME = "ziel_update"
TEXT_MAX_CHARS = 2000
NEEDS_USER_MAX_CHARS = 1000
UPDATE_SAVED = "Update gespeichert."
UPDATE_DESCRIPTION = (
    "Melde für ein aktives Ziel, was du getan hast, wie der aktuelle Stand ist und was du "
    "von der Person brauchst. 'ziel' ist der Slug oder Titel eines Ziels des Bots. 'getan' "
    "(1 bis 2000 Zeichen) beschreibt, was du erledigt hast, samt Dateipfaden. 'stand' nennt "
    "in höchstens zwei kurzen Sätzen, was fertig ist und was noch fehlt. 'braucht_dich' "
    "(höchstens 1000 Zeichen) nennt optional die offenen Entscheidungen oder Freigaben, jede in "
    "einer eigenen Zeile, die mit '- ' beginnt; leer oder weglassen, wenn nichts nötig ist. "
    "Melde jedes aktive Ziel genau einmal pro Heartbeat."
)


class GoalUpdateArgs(BaseModel):
    """Arguments of the ziel_update tool."""

    ziel: str = Field(description="Slug oder Titel eines Ziels des Bots.")
    getan: str = Field(description="Was du für das Ziel erledigt hast, 1 bis 2000 Zeichen.")
    stand: str = Field(
        description="Aktueller Stand in höchstens zwei kurzen Sätzen: was ist fertig, was fehlt."
    )
    braucht_dich: str | None = Field(
        default=None,
        description=(
            "Optional: offene Entscheidungen oder Freigaben, je eine Zeile mit '- ' am Anfang, "
            "höchstens 1000 Zeichen."
        ),
    )


def _failed(reason: str) -> str:
    """Return the tool result shown when an update could not be stored."""
    return f"Update nicht gespeichert: {reason}"


def _optional(value: str | None) -> str | None:
    """Return a stripped optional text, or None when it is blank."""
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


def _now() -> str:
    """Return the current UTC timestamp as an ISO string."""
    return datetime.now(UTC).isoformat()


def find_goal(goals: Sequence[Goal], ziel: str) -> Goal | None:
    """Return the goal matching a slug or title, or None when unknown."""
    needle = ziel.strip()
    if not needle:
        return None
    exact = next((goal for goal in goals if goal.slug == needle), None)
    if exact is not None:
        return exact
    folded = " ".join(needle.split()).casefold()
    return next(
        (goal for goal in goals if " ".join(goal.title.split()).casefold() == folded),
        None,
    )


def record_goal_update(
    store: Store,
    workspace: Path,
    agent_id: str,
    *,
    ziel: str,
    getan: str,
    stand: str,
    braucht_dich: str | None = None,
    source: str = "heartbeat",
    routine_run_at: str | None = None,
) -> str:
    """Validate one goal update, store it and return the tool result text."""
    needle = ziel.strip()
    if not needle:
        return _failed("Das Ziel darf nicht leer sein.")
    done = getan.strip()
    if not 1 <= len(done) <= TEXT_MAX_CHARS:
        return _failed(f"'getan' muss 1 bis {TEXT_MAX_CHARS} Zeichen lang sein.")
    state = stand.strip()
    if not 1 <= len(state) <= TEXT_MAX_CHARS:
        return _failed(f"'stand' muss 1 bis {TEXT_MAX_CHARS} Zeichen lang sein.")
    needs_user = _optional(braucht_dich)
    if needs_user is not None and len(needs_user) > NEEDS_USER_MAX_CHARS:
        return _failed(f"'braucht_dich' darf höchstens {NEEDS_USER_MAX_CHARS} Zeichen lang sein.")
    goal = find_goal(list_goals(workspace), needle)
    if goal is None:
        return _failed(f"Unbekanntes Ziel: {needle}.")
    store.create_goal_update(
        agent_id,
        slug=goal.slug,
        title=goal.title,
        done=done,
        state=state,
        needs_user=needs_user,
        source=source,
        routine_run_at=routine_run_at,
        created_at=_now(),
    )
    return UPDATE_SAVED


def build_goal_update_tool(
    agent_id: str,
    store: Store,
    workspace: Path,
    *,
    source: str = "heartbeat",
    routine_run_at: str | None = None,
) -> BaseTool:
    """Create the ziel_update tool bound to the bot, its workspace and the store."""

    def ziel_update(
        ziel: str,
        getan: str,
        stand: str,
        braucht_dich: str | None = None,
    ) -> str:
        """Report progress on one active goal for the person."""
        return record_goal_update(
            store,
            workspace,
            agent_id,
            ziel=ziel,
            getan=getan,
            stand=stand,
            braucht_dich=braucht_dich,
            source=source,
            routine_run_at=routine_run_at,
        )

    args_schema: Any = GoalUpdateArgs
    return StructuredTool.from_function(
        func=ziel_update,
        name=GOAL_UPDATE_TOOL_NAME,
        description=UPDATE_DESCRIPTION,
        args_schema=args_schema,
    )
