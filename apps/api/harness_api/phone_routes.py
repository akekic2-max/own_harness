"""Routes to connect a phone with this agent."""

from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from harness_api.access import person_of
from harness_api.i18n import language_from, tr
from harness_api.people import People
from harness_api.phone import PhoneAccess, PhoneError

SERVER_NOT_READY = (
    "Auf diesem Server fehlt noch die Adresse fürs Handy. "
    "Führe dort den Installationsbefehl noch einmal aus."
)


def phone_router(phone: PhoneAccess, people: People) -> APIRouter:
    """Build the routes."""
    router = APIRouter(prefix="/api/phone")

    # Auf einem Server meldet sich jede Person mit ihrem eigenen Code an, den kennt ihre Oberfläche.
    # Auf dem eigenen Gerät braucht nur das Handy einen.
    def answer(url: str | None) -> dict[str, str | None]:
        return {"url": url, "code": people.phone_code if url else None}

    @router.get("")
    async def current() -> dict[str, str | None]:
        return answer(await phone.url())

    @router.post("")
    async def connect(request: Request) -> JSONResponse:
        # Auf einem Server richtet das Installationsskript die Adresse ein, dem Agent fehlt dort das
        # Recht dazu.
        if people.admin_hash is not None and not phone.fixed_url:
            raise HTTPException(409, SERVER_NOT_READY)
        try:
            url = await phone.turn_on()
        except PhoneError as problem:
            detail = tr(str(problem), language_from(request))
            return JSONResponse({"detail": detail, "link": problem.link}, status_code=409)
        if people.admin_hash is None and not people.phone_code:
            people.new_phone_code()
        return JSONResponse(answer(url))

    # Ein neuer Code sperrt alle bisher verbundenen Handys aus, etwa wenn eines verloren geht.
    @router.post("/code")
    async def new_code(request: Request) -> dict[str, str | None]:
        if people.admin_hash is not None or not person_of(request).is_admin:
            raise HTTPException(409, "Auf einem Server hat jede Person ihren eigenen Zugangscode.")
        people.new_phone_code()
        return answer(await phone.url())

    return router


def port_of(url: str) -> int:
    """Return the port an address uses."""
    parts = urlsplit(url)
    return parts.port or (443 if parts.scheme == "https" else 80)
