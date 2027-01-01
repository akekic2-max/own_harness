"""Routes to invite people with a link and to join with one."""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from harness_api.invitations import VALID_DAYS, Invitations, is_share_link
from harness_api.people import People
from harness_api.people_routes import PersonName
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
    # Adresse richtet das Installationsskript ein.
    def address() -> str:
        if people.admin_hash is None or not phone.fixed_url:
            raise HTTPException(409, NO_ADDRESS)
        return phone.fixed_url

    def answer(person_id: str, name: str) -> dict[str, object]:
        link = invitations.link_for(person_id, address())
        return {"name": name, "link": link, "days": VALID_DAYS}

    # Ohne https-Adresse bleibt nur der Zugangscode zum Abtippen. Das fragt die Oberfläche vorher.
    @router.get("/api/people/invitations")
    def settings() -> dict[str, object]:
        possible = people.admin_hash is not None and phone.fixed_url is not None
        return {"possible": possible, "share_link": invitations.share_link}

    @router.put("/api/people/invitations/share-link", status_code=204)
    def save_share_link(body: ShareLink) -> None:
        link = body.link.strip()
        if link and not is_share_link(link):
            raise HTTPException(422, NO_SHARE_LINK)
        invitations.save_share_link(link)

    @router.post("/api/people/invitations", status_code=201)
    def invite(body: PersonName) -> dict[str, object]:
        name = body.cleaned()
        address()  # Sonst stünde die Person in der Liste und hätte keinen Link.
        return answer(people.add(name).id, name)

    # Für ein neues Gerät oder wenn der erste Link abgelaufen ist. Ein bisheriger Zugang gilt
    # weiter, bis der neue Link eingelöst ist.
    @router.post("/api/people/{person_id}/invitation")
    def invite_again(person_id: str) -> dict[str, object]:
        for person in people.members():
            if person.id == person_id:
                return answer(person.id, person.name)
        raise HTTPException(404, "Person nicht gefunden")

    # Geht ohne Zugangscode, denn den bekommt man erst hier.
    @router.post("/api/join")
    def join(body: InvitationCode) -> dict[str, str]:
        person_id = invitations.redeem(body.code)
        if person_id is None:
            raise HTTPException(403, USED_UP)
        return {"access_code": people.new_code(person_id)}

    return router
