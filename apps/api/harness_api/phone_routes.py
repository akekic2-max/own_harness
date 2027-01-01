"""Routes to connect a phone with this agent."""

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


async def open_address(phone: PhoneAccess, people: People) -> str:
    """Open this agent for the person's other devices and return its address."""
    # Auf einem Server richtet das Installationsskript die Adresse ein, dem Agent fehlt dort das
    # Recht dazu.
    if people.admin_hash is not None and not phone.fixed_url:
        raise HTTPException(409, SERVER_NOT_READY)
    url = await phone.turn_on()
    if people.admin_hash is None and not people.phone_code:
        people.new_phone_code()
    return url


def problem_answer(request: Request, problem: PhoneError) -> JSONResponse:
    """Say what is missing in the language of the interface, with the link that helps."""
    detail = tr(str(problem), language_from(request))
    return JSONResponse({"detail": detail, "link": problem.link}, status_code=409)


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
        try:
            return JSONResponse(answer(await open_address(phone, people)))
        except PhoneError as problem:
            return problem_answer(request, problem)

    # Ein neuer Code sperrt alle bisher verbundenen Handys aus, etwa wenn eines verloren geht. Auf
    # einem Server gilt das für alle Geräte der Person.
    @router.post("/code")
    async def new_code(request: Request) -> dict[str, str | None]:
        if people.admin_hash is not None:
            return {"url": await phone.url(), "code": people.renew_code(person_of(request))}
        people.new_phone_code()
        return answer(await phone.url())

    return router
