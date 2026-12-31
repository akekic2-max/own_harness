"""Who may use a ChatGPT or Claude plan instead of an API key."""

from harness_api.config import Settings
from harness_api.model_access import CHATGPT, CLAUDE_CODE
from harness_api.people import People

NOT_FOR_TEAMS = (
    "Ein Abo darf nur eine Person nutzen. In einem Team brauchen die Bots einen API-Schlüssel."
)


class PlanError(Exception):
    """A plan cannot answer; the message is shown to the person."""


# Über ein Abo darf nur fragen, wem es gehört. OpenAI erlaubt dafür auch einen eigenen Server,
# solange ihn sonst niemand nutzt. Mit der ersten Einladung ins Team endet das, darum wird jedes Mal
# neu nachgesehen. Claude Code ist am eigenen Gerät angemeldet, auf einem Server gibt es das nicht.
def offered_plans(settings: Settings) -> list[str]:
    """Return the plans this agent may use right now."""
    if settings.access_code is None:
        return [CHATGPT, CLAUDE_CODE]
    people = People(settings.data_dir / "harness.sqlite", "", settings.access_code)
    return [CHATGPT] if people.is_alone() else []
