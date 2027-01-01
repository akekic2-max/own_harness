"""Routes for connected apps: the catalog, logins, keys and permanent approvals."""

import secrets
from collections.abc import Mapping
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from harness_api import oauth
from harness_api.app_keys import accepts_key
from harness_api.bots import Bots
from harness_api.i18n import language_from
from harness_api.phone import PHONE_PORT
from harness_api.store import Store
from harness_api.tools import CatalogApp, app_name_from_url, custom_key, fetch_icon, find_by_url


class ConnectApp(BaseModel):
    """Where the app sends the person after the login: the interface on their own device."""

    # Die Oberfläche auf diesem Gerät oder, auf dem Handy, die Adresse aus phone.py.
    ui_origin: str = Field(
        pattern=r"^(http://(localhost|127\.0\.0\.1)(:\d{1,5})?"
        rf"|https://[\w-]+\.[\w-]+\.ts\.net:{PHONE_PORT})$"
    )

    @property
    def redirect_uri(self) -> str:
        """Return the address the app sends the person back to."""
        return f"{self.ui_origin}/api/oauth/callback"


class AppKey(BaseModel):
    """The API key of an app that is connected without a login."""

    key: str = Field(min_length=1, max_length=400, pattern=r"^[\x21-\x7e]+$")


class AppClient(BaseModel):
    """The team's own app at a service that does not let programs register themselves."""

    client_id: str = Field(min_length=1, max_length=200, pattern=r"^[\x21-\x7e]+$")
    client_secret: str = Field(min_length=1, max_length=200, pattern=r"^[\x21-\x7e]+$")


class LoginResult(BaseModel):
    """What an app hands back after its login."""

    state: str = Field(max_length=200)
    code: str = Field(default="", max_length=4000)


class ConnectByUrl(ConnectApp):
    """A remote MCP server the person connects by its URL."""

    url: str = Field(pattern=r"^https://", max_length=500)
    name: str = Field(default="", max_length=60)


# Die eigene App eines Teams gilt für jede Rückadresse auf dem Gerät. Als Aussteller steht bei ihr
# die MCP-Adresse, weil sie schon gespeichert wird, bevor die Anmeldung der App bekannt ist.
ANY_REDIRECT = ""


def app_router(
    data_dir: Path,
    store: Store,
    bots: Bots,
    catalog: Mapping[str, CatalogApp],
) -> APIRouter:
    """Build the routes."""
    router = APIRouter()

    # Angefangene Anmeldungen, die noch auf die Antwort der App warten. Nur im Speicher: Nach einem
    # Neustart beginnt man die Anmeldung neu.
    pending: dict[str, oauth.PendingLogin] = {}

    # Alle Apps aus mcp_catalog.json. Für eine neue App reicht dort ein Eintrag.
    @router.get("/api/tools")
    def list_catalog(request: Request) -> list[dict[str, Any]]:
        language = language_from(request)
        return [
            {**entry.public(language), "app_saved": own_client(entry) is not None}
            for entry in catalog.values()
        ]

    # Slack kennt nur Programme, die jemand dort angelegt hat. Das macht der Admin einmal, danach
    # melden sich alle Bots des Teams damit an.
    @router.put("/api/tools/{key}/client", status_code=204)
    def save_own_client(key: str, body: AppClient) -> None:
        """Save the ID and secret of the team's own app."""
        entry = catalog.get(key)
        if entry is None or not entry.create_app:
            raise HTTPException(404, "App nicht im Katalog")
        store.save_oauth_client(entry.url, ANY_REDIRECT, body.model_dump())

    def own_client(entry: CatalogApp) -> dict[str, Any] | None:
        return store.oauth_client(entry.url, ANY_REDIRECT) if entry.create_app else None

    # Das Logo wird einmal von der Seite der App geholt und danach aus dem Datenordner geliefert.
    @router.get("/api/tools/{key}/icon", response_model=None)
    async def app_icon(key: str) -> FileResponse:
        if key not in catalog:
            raise HTTPException(404, "App nicht im Katalog")
        entry = catalog[key]
        icon = await fetch_icon(entry.domain, data_dir / "icons" / key, entry.icon)
        if icon is None:
            raise HTTPException(404, "Kein Logo gefunden")
        return FileResponse(icon, headers={"Cache-Control": "max-age=604800"})

    # Die verbundenen Apps eines Bots und welche ihrer Aktionen „Immer“ erlaubt sind.
    @router.get("/api/agents/{agent_id}/tools")
    def list_connections(agent_id: str) -> list[dict[str, Any]]:
        bots.get(agent_id)
        allowed = store.allowed_tools(agent_id)
        return [
            {
                "key": key,
                "name": values.get("name", key),
                "allowed": [
                    {"tool": item["tool"], "action": item["action"]}
                    for item in allowed
                    if item["app_key"] == key
                ],
            }
            for key, values in store.connections(agent_id).items()
        ]

    @router.delete("/api/agents/{agent_id}/allowed-tools/{tool}", status_code=204)
    def disallow_tool(agent_id: str, tool: str) -> None:
        """Make the agent ask again before using one app tool."""
        bots.get(agent_id)
        store.disallow_tool(agent_id, tool)

    # Startet die Anmeldung bei einer App aus dem Katalog.
    @router.post("/api/agents/{agent_id}/tools/{key}/connect")
    async def connect_app(agent_id: str, key: str, body: ConnectApp) -> dict[str, str]:
        bots.get(agent_id)
        if key not in catalog:
            raise HTTPException(404, "App nicht im Katalog")
        entry = catalog[key]
        return await start_login(agent_id, key, entry.name, entry.url, body.redirect_uri)

    # Der Schlüssel wird erst bei der App geprüft und nur gespeichert, wenn sie ihn annimmt.
    @router.put("/api/agents/{agent_id}/tools/{key}/key", status_code=204)
    async def connect_with_key(agent_id: str, key: str, body: AppKey) -> None:
        """Connect an app of the catalog with an API key instead of a login."""
        bots.get(agent_id)
        entry = catalog.get(key)
        if entry is None or not entry.key_page:
            raise HTTPException(404, "App nicht im Katalog")
        name = entry.name
        try:
            accepted = await accepts_key(entry, body.key)
        except Exception as error:  # noqa: BLE001 - any failure means the check did not work
            raise HTTPException(502, f"{name} ist gerade nicht erreichbar.") from error
        if not accepted:
            raise HTTPException(
                422, "Dieser Schlüssel wurde abgelehnt. Bitte prüfe, ob er vollständig ist."
            )
        values = {"name": name, "url": entry.url, "token": body.key}
        store.save_connection(agent_id, key, values)

    # Verbindet eine App über ihre Adresse. Steht sie im Katalog, gilt dessen Eintrag. Verlangt der
    # Server keine Anmeldung, ist sie sofort verbunden.
    @router.post("/api/agents/{agent_id}/tools/url")
    async def connect_by_url(agent_id: str, body: ConnectByUrl) -> dict[str, str]:
        bots.get(agent_id)
        entry = find_by_url(catalog, body.url)
        key = entry.key if entry else custom_key(body.name or urlsplit(body.url).hostname or "")
        name = body.name or (entry.name if entry else app_name_from_url(body.url))
        url = entry.url if entry else body.url
        # Wer eine eigene App braucht, verlangt immer eine Anmeldung.
        if entry and entry.create_app:
            return await start_login(agent_id, key, name, url, body.redirect_uri)
        try:
            needs_login = await oauth.needs_login(url)
        except Exception as error:  # noqa: BLE001 - any network failure means unreachable
            raise HTTPException(422, "Unter dieser Adresse antwortet kein MCP-Server.") from error
        if needs_login:
            return await start_login(agent_id, key, name, url, body.redirect_uri)
        store.save_connection(agent_id, key, {"name": name, "url": url})
        return {"status": "connected", "key": key}

    # Nach der Anmeldung schickt die App den Browser zur Oberfläche zurück, nicht zum Agent. Der
    # läuft vielleicht auf einem Server, den die App nicht als Rückadresse erlaubt.
    async def start_login(
        agent_id: str, key: str, name: str, url: str, redirect_uri: str
    ) -> dict[str, str]:
        entry = catalog.get(key)
        if entry and entry.key_page:
            raise HTTPException(
                422, f"{name} verbindest du unten in der Liste mit einem Schlüssel."
            )
        client = own_client(entry) if entry else None
        if entry and entry.create_app and client is None:
            raise HTTPException(422, f"Der Admin muss {name} zuerst einrichten.")
        try:
            metadata = await oauth.discover(url)
            client = client or await registered_client(metadata, redirect_uri)
        except oauth.OAuthError as error:
            raise HTTPException(422, str(error)) from error
        except Exception as error:  # noqa: BLE001 - network errors are shown, not raised
            raise HTTPException(502, f"{name} ist gerade nicht erreichbar.") from error
        verifier, challenge = oauth.pkce_pair()
        state = secrets.token_urlsafe(24)
        login = oauth.PendingLogin(
            agent_id, key, name, url, verifier, client, metadata, redirect_uri
        )
        pending[state] = login
        return {
            "status": "login",
            "state": state,
            "url": oauth.authorization_url(
                login, state, challenge, redirect_uri, entry.scopes if entry else ()
            ),
        }

    # Jede App kennt uns nur nach einer einmaligen Registrierung. Sie wird gespeichert und danach
    # wiederverwendet.
    async def registered_client(
        metadata: dict[str, object], redirect_uri: str
    ) -> dict[str, object]:
        issuer = str(metadata.get("issuer") or metadata["authorization_endpoint"])
        client = store.oauth_client(issuer, redirect_uri)
        if client is None:
            client = await oauth.register_client(metadata, redirect_uri)
            store.save_oauth_client(issuer, redirect_uri, client)
        return client

    @router.post("/api/oauth/complete", status_code=204)
    async def complete_login(body: LoginResult) -> None:
        """Finish an app login with what the interface received from the app."""
        login = pending.pop(body.state, None)
        if login is None or not body.code:
            raise HTTPException(422, "Anmeldung abgebrochen.")
        try:
            tokens = await oauth.exchange_code(login, body.code, login.redirect_uri)
        except oauth.OAuthError as failure:
            raise HTTPException(422, str(failure)) from failure
        values = {
            "name": login.name,
            "url": login.server_url,
            "token_endpoint": login.metadata["token_endpoint"],
            "client": login.client,
            **oauth.token_values(tokens),
        }
        store.save_connection(login.agent_id, login.key, values)

    # Löscht die Anmeldung und die dauerhaften Freigaben der App.
    @router.delete("/api/agents/{agent_id}/tools/{tool_key}", status_code=204)
    def disconnect_tool(agent_id: str, tool_key: str) -> None:
        bots.get(agent_id)
        store.delete_connection(agent_id, tool_key)

    return router
