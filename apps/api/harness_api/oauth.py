"""OAuth login for remote MCP servers (MCP authorization spec).

Flow: discover the server's authorization server, register this harness as a public client
(dynamic client registration), send the person to the login page with PKCE, exchange the code
for tokens on the callback and refresh them before they expire.
"""

import base64
import hashlib
import secrets
import time
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode, urlsplit

import httpx

CLIENT_NAME = "Marketing Harness"
TIMEOUT = 15.0
INIT_REQUEST = {
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
        "protocolVersion": "2025-06-18",
        "capabilities": {},
        "clientInfo": {"name": CLIENT_NAME, "version": "0.1"},
    },
}


class OAuthError(Exception):
    """A login step failed; the message is shown to the person."""


@dataclass(frozen=True)
class PendingLogin:
    """State kept between starting a login and its callback."""

    agent_id: str
    key: str
    name: str
    server_url: str
    verifier: str
    client: dict[str, Any]
    metadata: dict[str, Any]
    redirect_uri: str


def _origin(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}"


def _well_known(base: str, suffix: str) -> list[str]:
    """Return RFC 8414 / 9728 candidate URLs: path-inserted first, then root."""
    parts = urlsplit(base)
    path = parts.path.rstrip("/")
    root = f"{parts.scheme}://{parts.netloc}/.well-known/{suffix}"
    return [f"{root}{path}", root] if path else [root]


# Apps legen ihre Angaben zur Anmeldung an verschiedenen Orten ab. Die erste brauchbare Antwort
# zählt.
async def _first_json(client: httpx.AsyncClient, urls: list[str]) -> dict[str, Any] | None:
    for url in urls:
        try:
            response = await client.get(url, headers={"Accept": "application/json"})
        except httpx.HTTPError:
            continue
        if response.status_code == 200 and "json" in response.headers.get("content-type", ""):
            return response.json()
    return None


async def needs_login(server_url: str) -> bool:
    """Return True if the MCP server answers 401, i.e. requires OAuth."""
    async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=True) as client:
        response = await client.post(
            server_url,
            json=INIT_REQUEST,
            headers={"Accept": "application/json, text/event-stream"},
        )
    return response.status_code == 401


async def discover(server_url: str) -> dict[str, Any]:
    """Find the authorization server metadata for an MCP server."""
    async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=True) as client:
        resource = await _resource_metadata(client, server_url)
        issuer = (resource or {}).get("authorization_servers", [_origin(server_url)])[0]
        candidates = _well_known(issuer, "oauth-authorization-server") + _well_known(
            issuer, "openid-configuration"
        )
        metadata = await _first_json(client, candidates)
    if not metadata or "authorization_endpoint" not in metadata:
        msg = "Diese App bietet keine Anmeldung per MCP an."
        raise OAuthError(msg)
    return metadata


# Fragt die App ohne Anmeldung an. In ihrer Absage steht oft, wo die Anmeldung beschrieben ist.
async def _resource_metadata(client: httpx.AsyncClient, server_url: str) -> dict[str, Any] | None:
    response = await client.post(
        server_url, json=INIT_REQUEST, headers={"Accept": "application/json, text/event-stream"}
    )
    header = response.headers.get("www-authenticate", "")
    hint = [p.split("=", 1)[1].strip('" ') for p in header.split(",") if "resource_metadata" in p]
    urls = hint + _well_known(server_url, "oauth-protected-resource")
    return await _first_json(client, urls)


async def register_client(metadata: dict[str, Any], redirect_uri: str) -> dict[str, Any]:
    """Register this harness with the authorization server (RFC 7591)."""
    endpoint = metadata.get("registration_endpoint")
    if not endpoint:
        msg = "Diese App erlaubt keine automatische Anmeldung neuer Programme."
        raise OAuthError(msg)
    methods = metadata.get("token_endpoint_auth_methods_supported") or ["none"]
    body = {
        "client_name": CLIENT_NAME,
        "redirect_uris": [redirect_uri],
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none" if "none" in methods else "client_secret_post",
    }
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        response = await client.post(endpoint, json=body)
    if response.status_code >= 400:
        msg = f"Registrierung bei der App fehlgeschlagen ({response.status_code})."
        raise OAuthError(msg)
    return response.json()


def pkce_pair() -> tuple[str, str]:
    """Return a PKCE code verifier and its S256 challenge."""
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode()).digest()
    return verifier, base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def authorization_url(
    login: PendingLogin,
    state: str,
    challenge: str,
    redirect_uri: str,
    scopes: Sequence[str] = (),
) -> str:
    """Build the URL of the app's login page."""
    params = {
        "response_type": "code",
        "client_id": login.client["client_id"],
        "redirect_uri": redirect_uri,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "state": state,
        "resource": login.server_url,
    }
    if scopes:
        params["scope"] = " ".join(scopes)
    elif "offline_access" in (login.metadata.get("scopes_supported") or []):
        params["scope"] = "offline_access"
    return f"{login.metadata['authorization_endpoint']}?{urlencode(params)}"


async def exchange_code(login: PendingLogin, code: str, redirect_uri: str) -> dict[str, Any]:
    """Trade the authorization code for tokens."""
    form = {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": redirect_uri,
        "code_verifier": login.verifier,
        "resource": login.server_url,
    }
    return await _token_request(login.metadata["token_endpoint"], login.client, form)


async def refresh(values: dict[str, Any]) -> dict[str, Any]:
    """Refresh an expiring access token and return the updated connection values."""
    form = {
        "grant_type": "refresh_token",
        "refresh_token": values["refresh_token"],
        "resource": values["url"],
    }
    tokens = await _token_request(values["token_endpoint"], values["client"], form)
    return {**values, **token_values(tokens, keep_refresh=values["refresh_token"])}


# Gemeinsamer Aufruf für das erste Anmelden und das spätere Erneuern.
async def _token_request(
    endpoint: str, client_info: dict[str, Any], form: dict[str, str]
) -> dict[str, Any]:
    form = {**form, "client_id": client_info["client_id"]}
    if client_info.get("client_secret"):
        form["client_secret"] = client_info["client_secret"]
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        response = await client.post(endpoint, data=form, headers={"Accept": "application/json"})
    if response.status_code >= 400:
        msg = f"Anmeldung bei der App fehlgeschlagen ({response.status_code})."
        raise OAuthError(msg)
    tokens = response.json()
    # Slack meldet auch Fehler mit Status 200. Der Grund steht dann nur im Inhalt.
    if "access_token" not in tokens:
        msg = f"Anmeldung bei der App fehlgeschlagen ({tokens.get('error', 'kein Token')})."
        raise OAuthError(msg)
    return tokens


def token_values(tokens: dict[str, Any], keep_refresh: str | None = None) -> dict[str, Any]:
    """Pick what we store from a token response."""
    expires_in = tokens.get("expires_in")
    return {
        "access_token": tokens["access_token"],
        "refresh_token": tokens.get("refresh_token") or keep_refresh,
        "expires_at": time.time() + float(expires_in) if expires_in else None,
    }


def expiring(values: dict[str, Any], margin: float = 120.0) -> bool:
    """Return True if the access token expires within `margin` seconds."""
    expires_at = values.get("expires_at")
    return bool(expires_at and expires_at - time.time() < margin and values.get("refresh_token"))
