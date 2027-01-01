"""Routes for the admin: invite people and share bots with them."""

from collections.abc import Callable, Mapping

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from harness_api.invitations import Invitations
from harness_api.people import People, Person
from harness_api.profiles import AgentProfile


class PersonName(BaseModel):
    """What a person is called."""

    name: str = Field(min_length=1, max_length=60)

    # Leerzeichen am Rand und doppelte dazwischen sind meist Tippfehler.
    def cleaned(self) -> str:
        """Return the name without extra spaces, or raise 422 if nothing is left."""
        name = " ".join(self.name.split())
        if not name:
            raise HTTPException(422, "Der Name muss 1 bis 60 Zeichen lang sein")
        return name


class AdminChoice(BaseModel):
    """Whether a person is an admin."""

    admin: bool


class SharedWith(BaseModel):
    """Everyone who may use a bot besides its owner."""

    person_ids: list[str] = Field(max_length=200)


def found_or_404(person: Person | None) -> Person:
    """Return the person, or say that there is none."""
    if person is None:
        raise HTTPException(404, "Person nicht gefunden")
    return person


def people_router(
    people: People,
    invitations: Invitations,
    profiles: Mapping[str, AgentProfile],
    bot_name: Callable[[str], str],
) -> APIRouter:
    """Build the routes; `Permissions` lets only the admin in."""
    router = APIRouter(prefix="/api/people")

    # Holt eine Person aus dem Team oder meldet, dass es sie nicht gibt.
    def member_or_404(person_id: str) -> Person:
        return found_or_404(people.member(person_id))

    # „active“ heißt: Die Person hat einen gültigen Zugangscode und ist nicht gesperrt. „invited“:
    # Ihr Einladungslink gilt noch.
    @router.get("")
    def list_people() -> list[dict[str, object]]:
        invited = invitations.invited()
        return [
            {
                "id": item.id,
                "name": item.name,
                "active": people.has_access(item.id),
                "invited": item.id in invited,
                "admin": item.is_admin,
            }
            for item in people.members()
        ]

    # Nur diese Antwort enthält den Zugangscode, später lässt er sich nicht mehr anzeigen.
    @router.post("", status_code=201)
    def invite(body: PersonName) -> dict[str, str]:
        name = body.cleaned()
        # Ohne Zugangscode ist der Agent nur auf diesem Gerät erreichbar.
        if people.admin_hash is None:
            raise HTTPException(409, "Einladen geht nur, wenn der Agent auf einem Server läuft.")
        person, code = people.invite(name)
        return {"id": person.id, "name": person.name, "code": code}

    # Ersetzt einen verlorenen Code und hebt eine Sperre auf. Der alte gilt sofort nicht mehr.
    @router.post("/{person_id}/code")
    def new_code(person_id: str) -> dict[str, str]:
        person = member_or_404(person_id)
        invitations.withdraw(person_id)
        return {"id": person.id, "name": person.name, "code": people.new_code(person_id)}

    # Ein weiterer Admin darf alles, was hier der erste darf: auch Ziele starten, Personen einladen
    # und den KI-Anbieter ändern. Fremde Chats sieht er nicht.
    @router.put("/{person_id}/admin", status_code=204)
    def set_admin(person_id: str, body: AdminChoice) -> None:
        member_or_404(person_id)
        people.set_admin(person_id, admin=body.admin)

    # Sperrt den Zugang, auch einen offenen Einladungslink. Bots und Chats der Person bleiben
    # erhalten.
    @router.delete("/{person_id}", status_code=204)
    def lock(person_id: str) -> None:
        member_or_404(person_id)
        invitations.withdraw(person_id)
        people.lock(person_id)

    # Der Admin sieht Name und Besitzer aller Bots, aber keine fremden Chats.
    @router.get("/bots")
    def list_bots() -> list[dict[str, object]]:
        return [
            {
                "id": agent_id,
                "name": bot_name(agent_id),
                "owner_id": people.bot_owner(agent_id).id,
                "owner": people.bot_owner(agent_id).name,
                "shared_with": people.shared_with(agent_id),
            }
            for agent_id in profiles
        ]

    # Legt fest, wer den Bot außer dem Besitzer nutzen darf. Die Liste ersetzt die bisherige.
    @router.put("/bots/{bot_id}", status_code=204)
    def share(bot_id: str, body: SharedWith) -> None:
        if bot_id not in profiles:
            raise HTTPException(404, "Agent nicht gefunden")
        for person_id in body.person_ids:
            if person_id != people.admin.id:
                member_or_404(person_id)
        people.share(bot_id, body.person_ids)

    return router
