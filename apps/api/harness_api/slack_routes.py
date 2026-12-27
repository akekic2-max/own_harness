"""Routes that make a bot a member of a Slack workspace."""

from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from slack_sdk.errors import SlackApiError

from harness_api.access import person_of
from harness_api.bots import Bots
from harness_api.people import People
from harness_api.slack_bots import SlackBots, rejection
from harness_api.slack_message import create_link

WRONG_KEYS = "Der erste Schlüssel beginnt mit xoxb-, der zweite mit xapp-."


class SlackTokens(BaseModel):
    """The two keys of the bot's Slack app."""

    bot_token: str = Field(max_length=400)
    app_token: str = Field(max_length=400)


def slack_router(bots: Bots, people: People, slack: SlackBots) -> APIRouter:
    """Build the routes."""
    router = APIRouter()

    # Wer den Code kennt, wird die Person, der der Bot in Slack antwortet. Bei einem
    # freigeschalteten Bot sieht ihn deshalb nur der Besitzer.
    @router.get("/api/agents/{agent_id}/slack")
    async def show(request: Request, agent_id: str) -> dict[str, Any]:
        bots.get(agent_id)
        if people.bot_owner(agent_id) != person_of(request):
            raise HTTPException(403, "Das darf nur, wem der Bot gehört.")
        member = slack.members.get(agent_id)
        waiting = member is not None and member.slack_user is None
        return {
            "create_link": create_link(bots.name(agent_id)),
            "member": member is not None,
            "code": member.code if member and waiting else None,
            "online": await slack.is_online(agent_id),
        }

    @router.put("/api/agents/{agent_id}/slack", status_code=204)
    async def add(agent_id: str, body: SlackTokens) -> None:
        bots.get(agent_id)
        # Vertauschte Schlüssel sind der häufigste Fehler, deshalb ein eigener Satz dafür.
        if not (body.bot_token.startswith("xoxb-") and body.app_token.startswith("xapp-")):
            raise HTTPException(422, WRONG_KEYS)
        try:
            await slack.add(agent_id, body.bot_token, body.app_token)
        except Exception as error:  # noqa: BLE001 - any network failure means unreachable
            reason = rejection(error) if isinstance(error, SlackApiError) else None
            if reason:
                raise HTTPException(
                    422, f"Slack lehnt einen der Schlüssel ab ({reason})."
                ) from error
            raise HTTPException(502, "Slack ist gerade nicht erreichbar.") from error

    @router.delete("/api/agents/{agent_id}/slack", status_code=204)
    async def remove(agent_id: str) -> None:
        bots.get(agent_id)
        await slack.remove(agent_id)

    return router
