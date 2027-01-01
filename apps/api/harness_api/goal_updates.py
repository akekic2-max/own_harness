"""Progress reports for goals: the `ziel_update` tool used by the runs on goals.

Bots report per active goal what they did, the current state and whether they need a
decision or information from the person. Reports are stored in the `goal_updates` table
and shown on the goals dashboard; the goal file itself keeps the canonical format.
"""

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

from langchain_core.tools import BaseTool, StructuredTool
from pydantic import BaseModel, Field

from harness_api.goal_book import GoalBook
from harness_api.goal_team import YES
from harness_api.goals import WORKED, Goal
from harness_api.store import Store

GOAL_UPDATE_TOOL_NAME = "ziel_update"
TEXT_MAX_CHARS = 2000
NEEDS_USER_MAX_CHARS = 1000
MAX_WAIT_MINUTES = 7 * 24 * 60
UPDATE_SAVED = "Update gespeichert."
UPDATE_DESCRIPTION = (
    "Melde für ein aktives Ziel, was du getan hast, wie der aktuelle Stand ist und was du "
    "von der Person brauchst. 'ziel' ist der Slug oder Titel eines Ziels des Bots. 'getan' "
    "(1 bis 2000 Zeichen) beschreibt, was du erledigt hast, samt Dateipfaden. 'stand' nennt "
    "in höchstens zwei kurzen Sätzen, was fertig ist und was noch fehlt. 'braucht_dich' "
    "(höchstens 1000 Zeichen) nennt optional die offenen Entscheidungen oder Freigaben, jede in "
    "einer eigenen Zeile, die mit '- ' beginnt; leer oder weglassen, wenn nichts nötig ist. "
    "'weiter_in_minuten' nennt optional, wann du ohne die Person von selbst weitermachen willst: 0 "
    "sofort, wenn noch etwas zu tun ist, sonst so spät, wie es sinnvoll ist, etwa 1440, wenn du "
    "morgen ein Ergebnis prüfen willst. Lass es weg, wenn der tägliche Lauf reicht. 'messwert' "
    "nennt optional den neuesten gemessenen Wert des Ziels, nie geschätzt. "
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
    weiter_in_minuten: int | None = Field(
        default=None,
        description="Optional: in wie vielen Minuten du von selbst weitermachst, 0 bis 10080.",
    )
    messwert: float | None = Field(
        default=None, description="Optional: der neueste gemessene Wert des Ziels."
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
    goals: GoalBook,
    agent_id: str,
    *,
    ziel: str,
    getan: str,
    stand: str,
    braucht_dich: str | None = None,
    weiter_in_minuten: int | None = None,
    messwert: float | None = None,
    source: str = WORKED,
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
    if weiter_in_minuten is not None and not 0 <= weiter_in_minuten <= MAX_WAIT_MINUTES:
        return _failed(f"'weiter_in_minuten' muss zwischen 0 und {MAX_WAIT_MINUTES} liegen.")
    goal = find_goal(goals.of(agent_id), needle)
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
    if messwert is not None:
        goals.measures.report(goal.slug, messwert, agent_id, _now())
    # Wer auf die Person wartet, macht nicht von selbst weiter. Ihre Antwort startet ihn.
    wait = None if needs_user else weiter_in_minuten
    if needs_user:
        goals.schedule.plan(goal.slug, agent_id, None)
    plan_next_runs(goals, agent_id, goal.slug, wait)
    return UPDATE_SAVED


# Meldet ein anderer Bot etwas, soll der koordinierende es gleich in den Stand übernehmen und
# weiterverteilen. Endlos hin und her geht das nicht: Wie oft ein Bot am Tag von selbst anfängt,
# begrenzt `goal_worker`.
#
# Ein früherer Termin bleibt stehen: Er kam während des Laufs dazu, etwa durch den Bericht eines
# anderen Bots, und davon weiß dieser hier noch nichts.
def plan_next_runs(goals: GoalBook, agent_id: str, slug: str, wait: int | None) -> None:
    """Set when this bot continues, and wake the coordinating bot after a report of another."""
    now = datetime.now(UTC)
    if wait is not None:
        goals.schedule.plan_by(slug, agent_id, now + timedelta(minutes=wait))
    leader = next((bot for bot in goals.teams.bots(slug) if bot.leads), None)
    if leader is not None and leader.agent_id != agent_id and leader.consent == YES:
        goals.schedule.plan(slug, leader.agent_id, now)


def build_goal_update_tool(
    agent_id: str,
    store: Store,
    goals: GoalBook,
    *,
    source: str = WORKED,
    routine_run_at: str | None = None,
) -> BaseTool:
    """Create the ziel_update tool bound to the bot, the goals and the store."""

    def ziel_update(
        ziel: str,
        getan: str,
        stand: str,
        braucht_dich: str | None = None,
        weiter_in_minuten: int | None = None,
        messwert: float | None = None,
    ) -> str:
        """Report progress on one active goal for the person."""
        return record_goal_update(
            store,
            goals,
            agent_id,
            ziel=ziel,
            getan=getan,
            stand=stand,
            braucht_dich=braucht_dich,
            weiter_in_minuten=weiter_in_minuten,
            messwert=messwert,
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
