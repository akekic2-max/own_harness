"""Sign in with ChatGPT: lets the bots answer on the person's own ChatGPT plan.

This is OpenAI's official way for open-source apps on a person's own device
(https://developers.openai.com/siwc/token-sharing-open-source). The person agrees in the browser,
OpenAI hands out an access token for an hour and a refresh token that renews it.
"""

import json
import secrets
import threading
import uuid
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt

from harness_api.config import Settings
from harness_api.model_access import write_private
from harness_api.oauth import CLIENT_NAME, expiring, pkce_pair, token_values
from harness_api.plans import PlanError

# Mit dieser Kennung meldet sich ein Programm zum ersten Mal an und bekommt dabei eine eigene.
NEW_CLIENT = "dynamic_agent_client"
PLAN_SCOPE = "chatgpt.tokens.use.direct"
SCOPES = f"openid profile email offline_access resource.invoke {PLAN_SCOPE}"
TIMEOUT_SECONDS = 15.0
# Nach diesen Antworten hilft nur eine neue Anmeldung. Alles andere, etwa ein Ausfall, geht vorbei.
LOGIN_ENDED = {
    "invalid_grant",
    "invalid_refresh_token",
    "token_expired",
    "refresh_token_expired",
    "refresh_token_invalidated",
    "refresh_token_reused",
}
SIGN_IN_AGAIN = (
    "Du bist nicht mehr bei ChatGPT angemeldet. Bitte melde dich in den Einstellungen unter "
    "„Modelle“ neu an."
)
REFUSED = (
    "OpenAI hat dieses Konto abgelehnt. Melde dich noch einmal an. Klappt es dann nicht, darf es "
    "sein Abo nicht in anderen Programmen nutzen."
)
CANCELLED = "Die Anmeldung bei ChatGPT wurde abgebrochen."
NOT_SHARED = (
    "Du hast der Nutzung deines ChatGPT-Abos nicht zugestimmt. Melde dich noch einmal an und setz "
    "dabei den Haken."
)
FAILED = "Die Anmeldung bei ChatGPT hat nicht geklappt. Bitte versuche es noch einmal."

# Jeder Token zum Erneuern gilt nur einmal. Darum erneuert immer nur eine Antwort zur selben Zeit.
_renewing = threading.Lock()


@dataclass(frozen=True)
class PendingSignIn:
    """What has to match when the person comes back from OpenAI."""

    client_id: str
    verifier: str
    nonce: str
    redirect_uri: str


# Alles rund um die Anmeldung liegt hier, damit kein anderer Teil die Zugangsdaten anfasst.
class ChatGPTLogin:
    """Start and finish the sign-in and keep its tokens fresh."""

    def __init__(self, settings: Settings, transport: httpx.BaseTransport | None = None) -> None:
        """Keep the sign-in in the data folder; tests pass their own transport."""
        self.path = settings.data_dir / "chatgpt.json"
        self.issuer = settings.openai_auth_url
        self.resource = settings.openai_url
        self.transport = transport
        self._pending: dict[str, PendingSignIn] = {}

    # Auch eine abgelaufene Anmeldung zählt. Sonst käme statt einer klaren Meldung im Chat die
    # Einrichtung von vorn.
    def exists(self) -> bool:
        """Return whether the person connected ChatGPT and did not sign out."""
        return "client_id" in self._read()

    def start(self, port: int) -> dict[str, str]:
        """Return the address of OpenAI's sign-in page and the state it will send back."""
        saved = self._read()
        # OpenAI unterscheidet daran die Geräte einer Person. Die Kennung bleibt deshalb gleich.
        if "host_id" not in saved:
            saved["host_id"] = f"urn:uuid:{uuid.uuid4()}"
            self._write(saved)
        verifier, challenge = pkce_pair()
        state, nonce = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        client_id = saved.get("client_id", NEW_CLIENT)
        # OpenAI verlangt genau diese Schreibweise, „localhost“ lehnt es ab. Dort läuft die
        # Oberfläche.
        redirect_uri = f"http://127.0.0.1:{port}/auth/callback"
        self._pending[state] = PendingSignIn(client_id, verifier, nonce, redirect_uri)
        query = {
            **self._who_asks(saved),
            "response_type": "code",
            "redirect_uri": redirect_uri,
            "scope": SCOPES,
            "resource": self.resource,
            "state": state,
            "nonce": nonce,
            "code_challenge_method": "S256",
            "code_challenge": challenge,
        }
        return {"url": f"{self.issuer}/api/accounts/authorize?{urlencode(query)}", "state": state}

    # Beim ersten Mal nennt sich das Programm nur beim Namen. Danach weist es sich mit der Kennung
    # aus, die OpenAI ihm für dieses Konto gegeben hat.
    @staticmethod
    def _who_asks(saved: dict[str, Any]) -> dict[str, str]:
        host = {"ext_agent_host_id": saved["host_id"]}
        if "client_id" not in saved:
            return {**host, "client_id": NEW_CLIENT, "agent_name_hint": CLIENT_NAME}
        return {**host, "client_id": saved["client_id"], "id_token_hint": saved["id_token"]}

    # Gespeichert wird erst, wenn alles zusammenpasst: Anmeldung, Ausweis und Zustimmung.
    def finish(self, state: str, code: str, client_id: str) -> None:
        """Trade the code for tokens and save them.

        Raises:
            PlanError: The person cancelled, did not agree or the answer does not fit.
            httpx.HTTPError: OpenAI cannot be reached.

        """
        pending = self._pending.pop(state, None)
        if pending is None or not code:
            raise PlanError(CANCELLED)
        issued = issued_client(pending.client_id, client_id)
        response = self._token_request(
            grant_type="authorization_code",
            client_id=issued,
            code=code,
            code_verifier=pending.verifier,
            redirect_uri=pending.redirect_uri,
        )
        tokens = response.json() if response.is_success else {}
        if not tokens.get("refresh_token") or not self._is_ours(tokens, issued, pending.nonce):
            raise PlanError(FAILED)
        if PLAN_SCOPE not in tokens.get("scope", "").split():
            raise PlanError(NOT_SHARED)
        login = {"client_id": issued, "id_token": tokens["id_token"], **token_values(tokens)}
        # Eine Erneuerung, die gerade läuft, darf die neue Anmeldung nicht überschreiben.
        with _renewing:
            self._write({"host_id": self._read()["host_id"], **login})

    def access_token(self) -> str:
        """Return a valid access token, renewed if it is about to expire.

        Raises:
            PlanError: The person has to sign in again.
            httpx.HTTPError: OpenAI cannot be reached.

        """
        with _renewing:
            saved = self._read()
            if "access_token" not in saved:
                raise PlanError(SIGN_IN_AGAIN)
            if not expiring(saved):
                return saved["access_token"]
            response = self._token_request(
                grant_type="refresh_token",
                client_id=saved["client_id"],
                refresh_token=saved["refresh_token"],
            )
            if error_code(response) in LOGIN_ENDED:
                for name in ("access_token", "refresh_token", "expires_at"):
                    saved.pop(name, None)
                self._write(saved)
                raise PlanError(SIGN_IN_AGAIN)
            response.raise_for_status()
            renewed = token_values(response.json(), keep_refresh=saved["refresh_token"])
            self._write({**saved, **renewed})
            return renewed["access_token"]

    # Hier wird immer abgemeldet, auch wenn OpenAI gerade nicht antwortet. Der Rückgabewert sagt,
    # ob es dort auch angekommen ist.
    def sign_out(self) -> bool:
        """Forget the sign-in and return whether OpenAI confirmed that it ended there too."""
        with _renewing:
            saved = self._read()
            self._write({"host_id": saved["host_id"]} if "host_id" in saved else {})
        if "refresh_token" not in saved:
            return True
        form = {
            "token": saved["refresh_token"],
            "token_type_hint": "refresh_token",
            "client_id": saved["client_id"],
        }
        try:
            with self._http() as http:
                response = http.post(self._metadata(http)["revocation_endpoint"], data=form)
        except (httpx.HTTPError, ValueError, KeyError):
            return False
        return response.is_success

    # Erste Anmeldung und Erneuern gehen an dieselbe Adresse.
    def _token_request(self, **form: str) -> httpx.Response:
        """Ask for tokens; the caller handles a refusal."""
        with self._http() as http:
            return http.post(
                f"{self.issuer}/api/accounts/oauth/token", data={**form, "resource": self.resource}
            )

    # Der Ausweis („ID-Token“) belegt, dass die Antwort von OpenAI kommt und zu genau dieser
    # Anmeldung gehört.
    def _is_ours(self, tokens: dict[str, Any], client_id: str, nonce: str) -> bool:
        id_token = tokens.get("id_token", "")
        with self._http() as http:
            keys = http.get(self._metadata(http)["jwks_uri"]).raise_for_status().json()
        try:
            key = jwt.PyJWKSet.from_dict(keys)[jwt.get_unverified_header(id_token)["kid"]]
            claims = jwt.decode(
                id_token,
                key,
                algorithms=["RS256", "ES256"],
                audience=client_id,
                issuer=self.issuer,
                leeway=60,
            )
        except (jwt.PyJWTError, KeyError):
            return False
        return claims.get("nonce") == nonce

    def _metadata(self, http: httpx.Client) -> dict[str, Any]:
        """Return the addresses OpenAI publishes for signing in."""
        url = f"{self.issuer}/.well-known/openid-configuration"
        return http.get(url).raise_for_status().json()

    def _http(self) -> httpx.Client:
        return httpx.Client(timeout=TIMEOUT_SECONDS, transport=self.transport)

    def _read(self) -> dict[str, Any]:
        if not self.path.is_file():
            return {}
        return json.loads(self.path.read_text(encoding="utf-8"))

    def _write(self, data: dict[str, Any]) -> None:
        write_private(self.path, json.dumps(data, indent=2))


# Eine neue Kennung zählt nur bei der ersten Anmeldung. Kommt später eine andere, gehört die Antwort
# nicht zu dieser Anmeldung.
def issued_client(asked_as: str, answered: str) -> str:
    """Return the client id OpenAI issued, or raise if the answer does not fit."""
    issued = answered if asked_as == NEW_CLIENT else asked_as
    if issued in ("", NEW_CLIENT) or answered not in ("", issued):
        raise PlanError(FAILED)
    return issued


# Am Kürzel des Fehlers hängt, ob sich die Person neu anmelden muss.
def error_code(response: httpx.Response) -> str | None:
    """Return OpenAI's name for an error, which comes as text or inside an object."""
    if response.is_success:
        return None
    try:
        error = response.json().get("error")
    except (ValueError, AttributeError):
        return None
    return error.get("code") if isinstance(error, dict) else error
