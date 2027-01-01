"""Routes with which a phone or browser turns notifications on and off."""

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from harness_api.access import person_of
from harness_api.i18n import language_from
from harness_api.push import PUSH_SERVICES, Push
from harness_api.push_devices import PushDevice


class Keys(BaseModel):
    """The keys a browser creates for its messages."""

    p256dh: str = Field(min_length=80, max_length=100)
    auth: str = Field(min_length=16, max_length=40)


class Subscription(BaseModel):
    """What the browser returns when it registers (`PushSubscription.toJSON()`)."""

    endpoint: str = Field(max_length=1000)
    keys: Keys


class Endpoint(BaseModel):
    """The address of a registered browser."""

    endpoint: str = Field(max_length=1000)


class BotNotifications(BaseModel):
    """Whether a bot may notify the person."""

    on: bool


def push_router(push: Push) -> APIRouter:
    """Build the routes."""
    router = APIRouter(prefix="/api/push")

    # Mit diesem Schlüssel meldet sich der Browser bei seinem Dienst an.
    @router.get("/key")
    def key() -> dict[str, str]:
        return {"key": push.public_key}

    @router.put("/devices", status_code=204)
    def add_device(request: Request, body: Subscription) -> None:
        if not PUSH_SERVICES.match(body.endpoint):
            raise HTTPException(422, "Diesen Browser unterstützen die Mitteilungen nicht.")
        language = language_from(request)
        device = PushDevice(body.endpoint, body.keys.p256dh, body.keys.auth, language)
        push.devices.add(person_of(request), device)

    @router.delete("/devices", status_code=204)
    def remove_device(body: Endpoint) -> None:
        push.devices.remove(body.endpoint)

    @router.get("/agents/{agent_id}")
    def bot_notifications(request: Request, agent_id: str) -> BotNotifications:
        return BotNotifications(on=not push.devices.is_muted(person_of(request), agent_id))

    @router.put("/agents/{agent_id}", status_code=204)
    def set_bot_notifications(request: Request, agent_id: str, body: BotNotifications) -> None:
        push.devices.set_muted(person_of(request), agent_id, not body.on)

    return router
