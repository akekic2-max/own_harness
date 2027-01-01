"""Routes to invite people with a link and to join with one."""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from harness_api.invitations import VALID_DAYS, Invitations, is_share_link
from harness_api.people import People, Person
from harness_api.people_routes import PersonName, found_or_404
from harness_api.phone import PhoneAccess

NO_ADDRESS = (
    "Diesem Server fehlt noch die https-Adresse. "
    "Führe dort den Installationsbefehl noch einmal aus."
)
NO_SHARE_LINK = "Das ist kein Link von Tailscale. Er beginnt mit https://login.tailscale.com/."
USED_UP = "Diese Einladung ist abgelaufen oder schon benutzt. Lass dir einen neuen Link schicken."


class ShareLink(BaseModel):
    """The link Tailscale shows for sharing this server; empty removes it."""

    link: str = Field(max_length=500)


class InvitationCode(BaseModel):
    """The code inside an invitation link."""

    code: str = Field(min_length=1, max_length=100)


def invitation_router(invitations: Invitations, people: People, phone: PhoneAccess) -> APIRouter:
    """Build the routes; `Permissions` lets only admins in, except for joining."""
    router = APIRouter()

    # Die Desktop-App der neuen Person öffnet den Server über https, genau wie ein Handy. Diese
    # Adresse richtet das Installationsskript ein. Ohne sie bleibt nur der Zugangscode zum Abtippen.
    def address() -> str | None:
        return None if people.admin_hash is None else phone.fixed_url

    def address_or_409() -> str:
        url = address()
        if url is None:
            raise HTTPException(409, NO_ADDRESS)
        return url

    # „replaces“: Mit dem neuen Zugangscode sind die bisherigen Geräte der Person abgemeldet.
    def new_link(person: Person) -> dict[str, object]:
        return {
            "name": person.name,
            "link": invitations.link_for(person.id, address_or_409()),
            "days": VALID_DAYS,
            "replaces": people.has_access(person.id),
        }

    @router.get("/api/people/invitations")
    def settings() -> dict[str, object]:
        return {"possible": address() is not None, "share_link": invitations.share_link}

    @router.put("/api/people/invitations/share-link", status_code=204)
    def save_share_link(body: ShareLink) -> None:
        link = body.link.strip()
        if link and not is_share_link(link):
            raise HTTPException(422, NO_SHARE_LINK)
        invitations.save_share_link(link)

    @router.post("/api/people/invitations", status_code=201)
    def invite(body: PersonName) -> dict[str, object]:
        name = body.cleaned()
        address_or_409()  # Sonst stünde die Person in der Liste und hätte keinen Link.
        return new_link(people.add(name))

    # Für ein neues Gerät oder wenn der erste Link abgelaufen ist. Ein bisheriger Zugang gilt
    # weiter, bis der neue Link eingelöst ist.
    @router.post("/api/people/{person_id}/invitation")
    def invite_again(person_id: str) -> dict[str, object]:
        return new_link(found_or_404(people.member(person_id)))

    # Nur der Link gilt nicht mehr. Wer schon Zugang hat, behält ihn.
    @router.delete("/api/people/{person_id}/invitation", status_code=204)
    def withdraw(person_id: str) -> None:
        invitations.withdraw(person_id)

    # Geht ohne Zugangscode, denn den bekommt man erst hier.
    @router.post("/api/join")
    def join(body: InvitationCode) -> dict[str, str]:
        access_code = invitations.redeem(body.code)
        if access_code is None:
            raise HTTPException(403, USED_UP)
        return {"access_code": access_code}

    return router
