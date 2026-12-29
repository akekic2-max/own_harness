"""Add a bot to Slack with nothing but the person's Slack login.

The team's own Slack app may create further apps. After the login it creates one for the bot,
installs it in the person's workspace and hands its keys to the harness.
"""

import json
import logging
import secrets
from contextlib import suppress
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

from slack_sdk.errors import SlackApiError
from slack_sdk.web.async_slack_response import AsyncSlackResponse

from harness_api import oauth, slack_bots
from harness_api.slack_bots import SlackBots, rejection
from harness_api.slack_message import app_manifest

logger = logging.getLogger(__name__)

AUTHORIZE = "https://slack.com/oauth/v2_user/authorize"
# Der Admin des Workspaces hat festgelegt, dass er neue Apps erst zulassen will.
NEEDS_ADMIN = {
    "admin_approval_required",
    "app_approval_request_eligible",
    "app_approval_request_pending",
    "app_approval_request_denied",
}


class SignupError(Exception):
    """Adding the bot failed; the message is shown to the person."""


@dataclass(frozen=True)
class PendingSignup:
    """State kept between opening Slack's login and its answer."""

    agent_id: str
    name: str
    client: dict[str, Any]
    verifier: str
    redirect_uri: str


class SlackSignup:
    """Runs the login and creates the bot's Slack app with it."""

    def __init__(self, slack: SlackBots, scopes: tuple[str, ...]) -> None:
        """Add bots to this Slack connection; `scopes` is what the login asks for."""
        self.slack = slack
        self.scopes = scopes
        # Nur im Speicher: Nach einem Neustart beginnt man die Anmeldung neu.
        self._pending: dict[str, PendingSignup] = {}

    def start(
        self, agent_id: str, name: str, client: dict[str, Any], redirect_uri: str
    ) -> dict[str, str]:
        """Return the address of Slack's login and the state that identifies it."""
        verifier, challenge = oauth.pkce_pair()
        state = secrets.token_urlsafe(24)
        self._pending[state] = PendingSignup(agent_id, name, client, verifier, redirect_uri)
        params = {
            "response_type": "code",
            "client_id": client["client_id"],
            "redirect_uri": redirect_uri,
            "scope": " ".join(self.scopes),
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        }
        return {"state": state, "url": f"{AUTHORIZE}?{urlencode(params)}"}

    # Das Token der Person darf Apps anlegen. Es wird nur hierfür benutzt und nie gespeichert.
    async def finish(self, agent_id: str, state: str, code: str) -> None:
        """Create and install the bot's app with the answer of the login.

        Raises:
            SignupError: The login or one of the steps in Slack failed.

        """
        signup = self._pending.pop(state, None)
        if signup is None or signup.agent_id != agent_id or not code:
            msg = "Anmeldung abgebrochen."
            raise SignupError(msg)
        try:
            token, user = await _login(signup, code)
            await self._add_app(agent_id, signup.name, token, user)
        except SlackApiError as error:
            reason = rejection(error)
            if reason is None:
                raise
            logger.warning("Slack refused to add a bot: %s", reason)
            raise SignupError(_explain(reason)) from error

    # Jeder Bot braucht eine eigene Slack-App, sonst hätten alle denselben Namen. Den Schlüssel für
    # die Verbindung gibt es beim Anlegen, den des Bots erst beim Installieren.
    async def _add_app(self, agent_id: str, name: str, token: str, user: str) -> None:
        """Create and install the bot's Slack app and connect the bot with its keys."""
        web = slack_bots.web_client(token)
        created = await web.api_call(
            "apps.manifest.create",
            data={"manifest": json.dumps(app_manifest(name)), "generate_app_token": "true"},
        )
        app_id = _field(created, "app_id")
        try:
            installed = await web.api_call("apps.managedInstall", data={"app_id": app_id})
            tokens = installed.get("api_access_tokens") or {}
            bot_token = _field(tokens, "bot_access_token")
            await self.slack.add(agent_id, bot_token, _field(created, "app_token"), user)
        except Exception:
            # Sonst sammelt sich bei jedem Versuch eine unbenutzte App an.
            with suppress(Exception):
                await web.api_call("apps.manifest.delete", data={"app_id": app_id})
            raise


async def _login(signup: PendingSignup, code: str) -> tuple[str, str]:
    """Trade the code for the person's token and return it with their Slack id."""
    answer = await slack_bots.web_client("").api_call(
        "oauth.v2.user.access",
        data={
            "client_id": signup.client["client_id"],
            "client_secret": signup.client["client_secret"],
            "code": code,
            "code_verifier": signup.verifier,
            "redirect_uri": signup.redirect_uri,
            "grant_type": "authorization_code",
        },
    )
    return _field(answer, "access_token"), _field(answer, "user_id")


# Ohne diese Prüfung fiele eine fehlende Angabe erst später auf, mit einer irreführenden Meldung.
def _field(answer: AsyncSlackResponse | dict[str, Any], name: str) -> str:
    """Return a value Slack must have sent."""
    value = answer.get(name)
    if not value:
        msg = f"Slack hat unvollständig geantwortet ({name} fehlt)."
        raise SignupError(msg)
    return value


def _explain(reason: str) -> str:
    """Return what the person can do about a refusal."""
    if reason in NEEDS_ADMIN:
        return (
            "Der Admin deines Slack-Workspaces muss die Slack-App des Teams erst zulassen, "
            "zusammen mit den Bots, die sie anlegt."
        )
    # Vermutlich darf die Slack-App des Teams keine Apps anlegen, weil sie älter als dieser Weg ist.
    if reason == "invalid_manager_app":
        return (
            "Der Slack-App des Teams fehlen vermutlich Rechte. Ergänze sie unter "
            "api.slack.com/apps bei „OAuth & Permissions“ als User Token Scopes: "
            "app_configurations:read, app_configurations:write und managed_apps:install. "
            "Installiere die App danach dort neu und versuche es hier noch einmal. Sind die Rechte "
            "schon da, nimm „Mit zwei Schlüsseln hinzufügen“."
        )
    return (
        f"Slack hat das Hinzufügen abgelehnt ({reason}). Klappt es wiederholt nicht, nimm "
        "„Mit zwei Schlüsseln hinzufügen“."
    )
