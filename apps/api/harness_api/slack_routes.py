"""Routes that make a bot a member of a Slack workspace."""

import logging
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from slack_sdk.errors import SlackApiError

from harness_api.access import person_of
from harness_api.app_routes import ANY_REDIRECT, ConnectApp, LoginResult
from harness_api.bots import Bots
from harness_api.people import People
from harness_api.slack_bots import SlackBots, rejection
from harness_api.slack_message import create_link
from harness_api.slack_signup import SignupError, SlackSignup
from harness_api.store import Store
from harness_api.tools import CatalogApp

logger = logging.getLogger(__name__)

KEY_BEGINNINGS = ("xoxb-", "xoxp-", "xapp-", "xoxe")


class SlackTokens(BaseModel):
    """The two keys of the bot's Slack app."""

    bot_token: str = Field(max_length=400)
    app_token: str = Field(max_length=400)


# Slack zeigt viele ähnliche Schlüssel. Der Anfang verrät, welcher es ist. So sieht die Person, was
# sie eingetragen hat, obwohl die Felder nur Punkte zeigen. Andere Werte, etwa das Client Secret,
# haben keinen solchen Anfang, und von ihnen wird nichts gezeigt.
def _beginning(key: str) -> str:
    """Return the public beginning of a Slack key, or `…` if it is something else."""
    return next((start for start in KEY_BEGINNINGS if key.startswith(start)), "…")


def wrong_key(tokens: SlackTokens) -> str | None:
    """Return which field holds the wrong key, or None if both look right."""
    if not tokens.bot_token.startswith("xoxb-"):
        return (
            f"Im ersten Feld steht ein Schlüssel, der mit „{_beginning(tokens.bot_token)}“ "
            "beginnt. Dort gehört der „Bot User OAuth Token“ hin, er beginnt mit „xoxb-“. "
            "Du findest ihn unter „Install App“ in der Slack-App, die du in "
            "Schritt 1 angelegt hast."
        )
    if not tokens.app_token.startswith("xapp-"):
        return (
            f"Im zweiten Feld steht ein Schlüssel, der mit „{_beginning(tokens.app_token)}“ "
            "beginnt. Dort gehört der „App-Level Token“ hin, er beginnt mit „xapp-“. Du erzeugst "
            "ihn unter „Basic Information“ bei „App-Level Tokens“."
        )
    return None


def slack_router(
    bots: Bots, people: People, store: Store, slack: SlackBots, team_app: CatalogApp
) -> APIRouter:
    """Build the routes; `team_app` is the team's own Slack app that creates those of the bots."""
    router = APIRouter()
    signup = SlackSignup(slack, tuple(team_app.member_scopes))

    # Der einfache Weg: Man meldet sich nur bei Slack an, den Rest erledigt die App des Teams.
    @router.post("/api/agents/{agent_id}/slack/login")
    def login(agent_id: str, body: ConnectApp) -> dict[str, str]:
        bots.get(agent_id)
        client = store.oauth_client(team_app.url, ANY_REDIRECT)
        if client is None:
            raise HTTPException(422, "Der Admin muss Slack zuerst einrichten.")
        return signup.start(agent_id, bots.name(agent_id), client, body.redirect_uri)

    @router.post("/api/agents/{agent_id}/slack/complete", status_code=204)
    async def complete(agent_id: str, body: LoginResult) -> None:
        bots.get(agent_id)
        try:
            await signup.finish(agent_id, body.state, body.code)
        except SignupError as error:
            raise HTTPException(422, str(error)) from error
        except Exception as error:
            logger.exception("Could not add %s to Slack", agent_id)
            raise HTTPException(502, "Slack ist gerade nicht erreichbar.") from error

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
        problem = wrong_key(body)
        if problem:
            raise HTTPException(422, problem)
        try:
            await slack.add(agent_id, body.bot_token, body.app_token)
        except Exception as error:  # noqa: BLE001 - any network failure means unreachable
            reason = rejection(error) if isinstance(error, SlackApiError) else None
            if reason:
                # Den zweiten Schlüssel prüft Slack mit einem eigenen Aufruf.
                second = str(error.response.api_url).endswith("apps.connections.open")
                key = "App-Level Token" if second else "Bot User OAuth Token"
                raise HTTPException(
                    422, f"Slack lehnt diesen Schlüssel ab: {key} ({reason})."
                ) from error
            raise HTTPException(502, "Slack ist gerade nicht erreichbar.") from error

    @router.delete("/api/agents/{agent_id}/slack", status_code=204)
    async def remove(agent_id: str) -> None:
        bots.get(agent_id)
        await slack.remove(agent_id)

    return router
