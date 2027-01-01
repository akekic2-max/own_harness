"""Find other PCs in the person's Tailscale network on which a harness runs."""

import asyncio

import httpx

from harness_api.phone import PHONE_PORT, Run, address_of, network_status, run_tailscale

_WAIT_SECONDS = 4
# Auf Handys läuft keine Harness, dort muss niemand anklopfen.
_COMPUTERS = {"linux", "windows", "macOS"}


# Geräte anderer Personen im selben Netz bleiben außen vor. Sonst landete der kurze Code womöglich
# bei ihnen.
async def nearby_pcs(run: Run = run_tailscale) -> list[dict[str, str]]:
    """Return name and address of every other PC whose harness answers right now."""
    status = await network_status(run)
    owner = (status.get("Self") or {}).get("UserID")
    peers = (status.get("Peer") or {}).values()
    names = sorted(
        peer["DNSName"].rstrip(".")
        for peer in peers
        if peer.get("UserID") == owner
        and peer.get("Online")
        and peer.get("OS") in _COMPUTERS
        and peer.get("DNSName")
    )
    async with httpx.AsyncClient(timeout=_WAIT_SECONDS) as client:
        answers = await asyncio.gather(*(_has_harness(client, name) for name in names))
    return [
        {"name": name.partition(".")[0], "url": address_of(name)}
        for name, answered in zip(names, answers, strict=True)
        if answered
    ]


# Am selben Port kann auch ein fremdes Programm antworten. Die Harness erkennt man an ihrer Antwort.
async def _has_harness(client: httpx.AsyncClient, name: str) -> bool:
    try:
        answer = (await client.get(f"https://{name}:{PHONE_PORT}/api/health")).json()
    except (httpx.HTTPError, ValueError):
        return False
    return isinstance(answer, dict) and answer.get("status") == "ok" and "busy" in answer
