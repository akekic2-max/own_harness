"""Let the other devices of a person reach this agent."""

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
        raise PhoneError(SERVER_NOT_READY)
    url = await phone.turn_on()
    if people.admin_hash is None and not people.phone_code:
        people.new_phone_code()
    return url
