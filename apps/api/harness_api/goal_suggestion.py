"""Suggest which bots fit a goal and what each of them could do."""

from collections.abc import Sequence

from langchain_core.messages import HumanMessage, SystemMessage
from pydantic import BaseModel, Field

from harness_api.agent_builder import AgentBuilder
from harness_api.goal_team import TASK_MAX_CHARS
from harness_api.goals import Goal
from harness_api.group_chat import profile_tagline
from harness_api.profiles import AgentProfile

SUGGEST_ERROR = "Die KI konnte keine Bots vorschlagen. Wähle sie bitte selbst aus."
SUGGEST_SYSTEM = (
    "Du stellst für ein Unternehmensziel die passenden Bots zusammen. Wähle so wenige wie möglich, "
    "höchstens fünf, und nur solche, deren Fachgebiet zum Ziel beiträgt. Gib jedem eine eigene "
    "Aufgabe in einem kurzen Satz, ohne Überschneidung. Genau einer koordiniert: Er hält den Stand "
    "fest und verteilt die Arbeit; nimm den, dessen Fachgebiet dem Ziel am nächsten ist. Nutze nur "
    "IDs aus der Liste. Antworte ausschließlich mit JSON: "
    '{"bots": [{"id": "...", "aufgabe": "...", "koordiniert": true oder false}]}'
)


class SuggestedBot(BaseModel):
    """One bot the helper model proposes."""

    id: str
    aufgabe: str = Field(default="", max_length=TASK_MAX_CHARS)
    koordiniert: bool = False


class Suggestion(BaseModel):
    """The bots the helper model proposes."""

    bots: list[SuggestedBot] = Field(max_length=20)


# Die Person wählt danach selbst. Der Vorschlag füllt nur das Formular aus.
def suggest_bots(
    builder: AgentBuilder, goal: Goal, bots: Sequence[tuple[AgentProfile, str]]
) -> list[SuggestedBot]:
    """Return fitting bots out of these, given with their names; unknown ones are dropped."""
    lines = "\n".join(
        f"- ID {profile.id}: {name} – {profile_tagline(profile)}" for profile, name in bots
    )
    prompt = f"Ziel: {goal.title}\n\nVerlangt:\n{goal.desired_outcome}\n\nBots:\n{lines}"
    messages = [SystemMessage(content=SUGGEST_SYSTEM), HumanMessage(content=prompt)]
    answer = builder.ask(messages, Suggestion, SUGGEST_ERROR)
    known = {profile.id for profile, _ in bots}
    return [bot for bot in answer.bots if bot.id in known]
