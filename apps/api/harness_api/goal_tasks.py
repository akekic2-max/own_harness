"""The `ziel_auftrag` tool: the coordinating bot gives another bot of the goal a task."""

from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from langchain_core.tools import BaseTool, StructuredTool
from pydantic import BaseModel, Field

from harness_api.goal_book import GoalBook
from harness_api.goal_team import TASK_MAX_CHARS, YES, GoalBot

GOAL_TASK_TOOL_NAME = "ziel_auftrag"
TASK_DESCRIPTION = (
    "Gib einem anderen Bot, der am selben Ziel arbeitet, seine nächste Aufgabe. Das geht nur bei "
    "Zielen, die du koordinierst. 'ziel' ist der Slug des Ziels, 'bot' der Name oder die ID des "
    "Bots, 'aufgabe' sagt in ein bis drei Sätzen, was er liefern soll und woran man erkennt, dass "
    "es fertig ist. Der Bot fängt danach von selbst an und meldet sich mit einem Bericht. Seine "
    "Antwort bekommst du in deinem nächsten Lauf, warte nicht darauf."
)


class GoalTaskArgs(BaseModel):
    """Arguments of the ziel_auftrag tool."""

    ziel: str = Field(description="Slug des Ziels, das du koordinierst.")
    bot: str = Field(description="Name oder ID des Bots, der die Aufgabe bekommt.")
    aufgabe: str = Field(description=f"Was er liefern soll, höchstens {TASK_MAX_CHARS} Zeichen.")


# Ein Auftrag ändert nur Aufgabe und Termin des anderen Bots. Was der Bot dabei darf, bestimmen
# weiter seine eigenen Freigaben. Niemand kann über einen Auftrag also mehr erreichen als sein
# Besitzer erlaubt.
def assign_task(
    goals: GoalBook,
    agent_id: str,
    bot_name: Callable[[str], str],
    *,
    ziel: str,
    bot: str,
    aufgabe: str,
) -> str:
    """Store the task, let the other bot start and return the tool result text."""
    slug, task = ziel.strip(), aufgabe.strip()
    if not goals.leads(agent_id, slug):
        return "Auftrag nicht vergeben: Dieses Ziel koordinierst du nicht."
    if not 1 <= len(task) <= TASK_MAX_CHARS:
        return f"Auftrag nicht vergeben: 'aufgabe' muss 1 bis {TASK_MAX_CHARS} Zeichen lang sein."
    others = [
        item for item in goals.teams.bots(slug) if item.agent_id != agent_id and item.consent == YES
    ]
    target = _find(others, bot, bot_name)
    if target is None:
        names = ", ".join(bot_name(item.agent_id) for item in others) or "keine"
        return f"Auftrag nicht vergeben: Unbekannter Bot. An diesem Ziel arbeiten: {names}."
    goals.teams.assign(slug, target.agent_id, task)
    goals.schedule.plan(slug, target.agent_id, datetime.now(UTC))
    return f"Auftrag an {bot_name(target.agent_id)} vergeben."


def _find(bots: list[GoalBot], query: str, bot_name: Callable[[str], str]) -> GoalBot | None:
    """Return the bot with this id or name."""
    needle = query.strip().lstrip("@").casefold()
    return next(
        (
            item
            for item in bots
            if needle in (item.agent_id.casefold(), bot_name(item.agent_id).casefold())
        ),
        None,
    )


def build_goal_task_tool(
    agent_id: str, goals: GoalBook, bot_name: Callable[[str], str]
) -> BaseTool:
    """Create the ziel_auftrag tool for one bot."""

    def ziel_auftrag(ziel: str, bot: str, aufgabe: str) -> str:
        """Give another bot of the goal its next task."""
        return assign_task(goals, agent_id, bot_name, ziel=ziel, bot=bot, aufgabe=aufgabe)

    args_schema: Any = GoalTaskArgs
    return StructuredTool.from_function(
        func=ziel_auftrag,
        name=GOAL_TASK_TOOL_NAME,
        description=TASK_DESCRIPTION,
        args_schema=args_schema,
    )
