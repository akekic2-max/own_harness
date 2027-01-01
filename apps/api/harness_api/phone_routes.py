"""Routes to connect a phone with this agent."""

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from harness_api.access import person_of
from harness_api.device_access import open_address
from harness_api.i18n import language_from, tr
from harness_api.invitations import Invitations
from harness_api.people import People
from harness_api.phone import PhoneAccess, PhoneError


def problem_answer(request: Request, problem: PhoneError) -> JSONResponse:
    """Say what is missing in the language of the interface, with the link that helps."""
    detail = tr(str(problem), language_from(request))
    return JSONResponse({"detail": detail, "link": problem.link}, status_code=409)


def phone_router(phone: PhoneAccess, people: People, invitations: Invitations) -> APIRouter:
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
            person = person_of(request)
            # Ein noch offener Einladungslink käme sonst am neuen Code vorbei.
            invitations.withdraw(person.id)
            return {"url": await phone.url(), "code": people.renew_code(person)}
        people.new_phone_code()
        return answer(await phone.url())

    return router
