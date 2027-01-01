"""Let a phone reach this agent through Tailscale, the private network between someone's devices.

`tailscale serve` gives the harness an https address that only devices in the same network can open.
It works the same on a server, a VPS and a PC. On a server install.sh sets it up with the command
below and passes the address; on a person's own device the agent does it when they ask for it.
"""

import asyncio
import json
import os
import re
import shutil
import sys
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from harness_api.people import People

# Ein eigener Port, damit nichts überschrieben wird, was jemand sonst über Tailscale bereitstellt.
PHONE_PORT = 8443
_WAIT_SECONDS = 20
# Auf dem Mac und unter Windows steht das Programm oft nicht im Suchpfad.
_USUAL_PLACES = {
    "darwin": "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
    "win32": r"C:\Program Files\Tailscale\tailscale.exe",
}
_LINK = re.compile(r"https://login\.tailscale\.com/\S+")

MISSING = "Tailscale ist auf diesem Gerät nicht installiert."
SIGNED_OUT = "Tailscale ist auf diesem Gerät nicht verbunden. Öffne Tailscale und melde dich an."
NOT_ALLOWED = (
    "Tailscale erlaubt das noch nicht. Führe einmal im Terminal aus: "
    "sudo tailscale set --operator=$USER"
)
SERVER_NOT_READY = (
    "Auf diesem Server fehlt noch die Adresse fürs Handy. "
    "Führe dort den Installationsbefehl noch einmal aus."
)
FAILED = "Tailscale meldet einen Fehler: {detail}"

# Führt Tailscale mit diesen Angaben aus und liefert, ob es klappte und was es dazu sagte.
Run = Callable[..., Awaitable[tuple[bool, str]]]


class PhoneError(Exception):
    """The phone cannot be connected yet; the message says what to do, `link` where."""

    def __init__(self, message: str, link: str | None = None) -> None:
        """Keep message and link."""
        super().__init__(message)
        self.link = link


async def run_tailscale(*args: str) -> tuple[bool, str]:
    """Run the Tailscale command; an unanswered question counts as failed."""
    program = shutil.which("tailscale") or shutil.which(_USUAL_PLACES.get(sys.platform, ""))
    if not program:
        raise PhoneError(MISSING)
    process = await asyncio.create_subprocess_exec(
        program,
        *args,
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
    )
    assert process.stdout
    said: list[bytes] = []

    async def listen() -> None:
        async for line in process.stdout:
            said.append(line)
        await process.wait()

    # Ist https im Netz noch nicht eingeschaltet, nennt Tailscale einen Link und wartet endlos.
    try:
        await asyncio.wait_for(listen(), _WAIT_SECONDS)
    except TimeoutError:
        process.kill()
        await process.wait()
    return process.returncode == 0, b"".join(said).decode(errors="replace")


@dataclass(frozen=True)
class PhoneAccess:
    """Turns the address for phones on and looks it up."""

    # Die Ports von Oberfläche und Agent auf diesem Gerät.
    web_port: int
    api_port: int
    # Auf einem Server steht die Adresse schon fest.
    fixed_url: str | None = None
    # Auf einem Server antwortet der Agent nur unter seiner Adresse im Tailscale-Netz.
    api_host: str = "127.0.0.1"
    run: Run = run_tailscale

    async def url(self) -> str | None:
        """Return the address for phones, or None while there is none."""
        if self.fixed_url:
            return self.fixed_url
        try:
            name = await self._name()
            _, said = await self.run("serve", "status", "--json")
            served = json.loads(said).get("Web") or {}
        except (PhoneError, ValueError):
            return None
        return address_of(name) if f"{name}:{PHONE_PORT}" in served else None

    # Alles liegt unter einer Adresse: die Oberfläche, unter /api der Agent. Nur die Anmeldung bei
    # Apps nimmt die Oberfläche selbst entgegen.
    async def turn_on(self) -> str:
        """Open the address for phones and return it."""
        if self.fixed_url:
            return self.fixed_url
        name = await self._name()
        web, api = f"http://127.0.0.1:{self.web_port}", f"http://{self.api_host}:{self.api_port}"
        for path, target in (
            ("/", web),
            ("/api", f"{api}/api"),
            ("/api/oauth", f"{web}/api/oauth"),
        ):
            where = [f"--https={PHONE_PORT}", f"--set-path={path}", target]
            worked, said = await self.run("serve", "--bg", "--yes", *where)
            if not worked:
                raise _problem(said)
        return address_of(name)

    async def _name(self) -> str:
        """Return the name of this device in the network."""
        status = await network_status(self.run)
        name = (status.get("Self") or {}).get("DNSName", "").rstrip(".")
        if not name:
            raise PhoneError(SIGNED_OUT)
        return name


async def network_status(run: Run) -> dict[str, Any]:
    """Return what Tailscale knows about this device and the others in the network."""
    _, said = await run("status", "--json")
    try:
        status = json.loads(said)
    except ValueError:
        raise PhoneError(SIGNED_OUT) from None
    if status.get("BackendState") != "Running":
        raise PhoneError(SIGNED_OUT)
    return status


def address_of(name: str) -> str:
    """Return where the harness on the device with this name answers."""
    return f"https://{name}:{PHONE_PORT}"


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


# Macht aus dem, was Tailscale meldet, einen Satz, der sagt, was zu tun ist.
def _problem(said: str) -> PhoneError:
    if link := _LINK.search(said):
        return PhoneError("Schalte https in deinem Tailscale-Netz einmal ein.", link[0])
    if "denied" in said.lower():
        return PhoneError(NOT_ALLOWED)
    lines = said.strip().splitlines()
    return PhoneError(FAILED.format(detail=lines[-1] if lines else "?"))


# Auf einem Server darf nur root die Adresse öffnen, darum macht das nicht der Agent selbst.
def phone_command() -> None:
    """Open the address for phones on a server and print it; install.sh runs this as root."""
    agent = os.environ["HARNESS_HOST"], int(os.environ["HARNESS_PORT"])
    access = PhoneAccess(int(os.environ["HARNESS_WEB_PORT"]), agent[1], api_host=agent[0])
    try:
        print(asyncio.run(access.turn_on()))
    except PhoneError as problem:
        sys.exit(" ".join(filter(None, (str(problem), problem.link))))
