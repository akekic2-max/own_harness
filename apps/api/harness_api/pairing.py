"""Short codes that bring another PC in once, so nobody has to type a long access code."""

import hmac
import secrets
import time
from collections.abc import Callable
from dataclasses import dataclass, field

VALID_SECONDS = 600
CODE_LENGTH = 6
_MAX_MISSES = 5


@dataclass
class _Offer:
    short: str
    until: float
    misses: int = 0


@dataclass
class Pairing:
    """Remembers which short code stands for which access code, only until it is used."""

    now: Callable[[], float] = time.monotonic
    # Nach dem Zugangscode sortiert. Ein Neustart löscht alle, das ist gewollt.
    _offers: dict[str, _Offer] = field(default_factory=dict)

    def offer(self, access_code: str) -> str:
        """Return a new short code; an earlier one for the same access code stops working."""
        short = f"{secrets.randbelow(10**CODE_LENGTH):0{CODE_LENGTH}}"
        self._offers[access_code] = _Offer(short, self.now() + VALID_SECONDS)
        return short

    # Sechs Ziffern lassen sich durchprobieren. Jeder falsche Versuch zählt deshalb für alle offenen
    # Codes, und nach wenigen gilt einer nicht mehr. Wer sich selbst einen neuen Code holt,
    # setzt damit die Zählung der anderen nicht zurück.
    def redeem(self, short: str) -> str | None:
        """Return the access code behind a short code, once."""
        for access_code, offer in list(self._offers.items()):
            if self.now() > offer.until:
                del self._offers[access_code]
            elif hmac.compare_digest(offer.short.encode(), short.encode()):
                del self._offers[access_code]
                return access_code
        for access_code, offer in list(self._offers.items()):
            offer.misses += 1
            if offer.misses >= _MAX_MISSES:
                del self._offers[access_code]
        return None
