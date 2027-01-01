"""Routes to use the bots of one PC from another one."""

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from harness_api.nearby import nearby_pcs
from harness_api.pairing import VALID_SECONDS, Pairing
from harness_api.people import People
from harness_api.phone import PhoneAccess, PhoneError
from harness_api.phone_routes import open_address, problem_answer

WRONG_CODE = (
    "Dieser Code stimmt nicht oder ist abgelaufen. Lass dir am anderen PC einen neuen zeigen."
)


class ShortCode(BaseModel):
    """The six digits the other PC shows."""

    code: str = Field(min_length=6, max_length=6)


def pc_router(phone: PhoneAccess, people: People) -> APIRouter:
    """Build the routes."""
    router = APIRouter()
    pairing = Pairing()

    # Gesucht wird von dem PC aus, an dem die Person sitzt.
    @router.get("/api/pcs/nearby")
    async def nearby(request: Request) -> JSONResponse:
        try:
            return JSONResponse(await nearby_pcs(phone.run))
        except PhoneError as problem:
            return problem_answer(request, problem)

    # Wer mit einem Zugangscode kommt, gibt genau diesen weiter, auf einem Server also den eigenen.
    # Am eigenen Gerät braucht es keinen, dort gilt derselbe wie für Handys.
    @router.post("/api/pcs/code")
    async def show_code(request: Request) -> JSONResponse:
        try:
            url = await open_address(phone, people)
        except PhoneError as problem:
            return problem_answer(request, problem)
        given = request.headers.get("authorization", "").removeprefix("Bearer ")
        access_code = given if people.by_code(given) else people.phone_code
        short = pairing.offer(access_code)
        return JSONResponse({"url": url, "code": short, "minutes": VALID_SECONDS // 60})

    # Geht ohne Zugangscode, denn den bekommt man erst hier.
    @router.post("/api/pair")
    def pair(body: ShortCode) -> dict[str, str]:
        access_code = pairing.redeem(body.code)
        if access_code is None:
            raise HTTPException(403, WRONG_CODE)
        return {"access_code": access_code}

    return router
