"""The workspaces of everyone in the company: who is there and which bots they have."""

from fastapi import APIRouter, Request

from harness_api.access import person_of
from harness_api.agent_view import AgentView
from harness_api.i18n import language_from
from harness_api.people import People


def colleague_router(people: People, view: AgentView) -> APIRouter:
    """Build the route; everyone may see it, chats and memory are not part of it."""
    router = APIRouter()

    # Der eigene Workspace steht oben. Wer gesperrt ist, arbeitet nicht mehr mit und fehlt. Hat
    # die Person dir vorher einen Bot freigegeben, bleibt er in deiner eigenen Liste.
    @router.get("/api/workspaces")
    def list_workspaces(request: Request) -> list[dict[str, object]]:
        person, language = person_of(request), language_from(request)
        others = [
            item
            for item in [people.admin, *people.members()]
            if item != person and people.has_access(item.id)
        ]
        bots = [(people.bot_owner(profile.id), profile) for profile in view.profiles.values()]
        return [
            {
                "id": owner.id,
                "name": owner.name,
                "own": owner == person,
                "bots": [
                    {
                        **view.card(profile, person, language),
                        "usable": people.may_use(person, profile.id),
                    }
                    for bot_owner, profile in bots
                    if bot_owner == owner
                ],
            }
            for owner in [person, *others]
        ]

    return router
