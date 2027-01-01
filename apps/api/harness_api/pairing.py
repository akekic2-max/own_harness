"""Short codes that bring another PC in once, so nobody has to type a long access code."""

import hmac
import secrets
import time
from collections.abc import Callable
from dataclasses import dataclass, field

VALID_SECONDS = 600
_MAX_WRONG = 5


@dataclass
class Pairing:
    """Remembers which short code stands for which access code, only until it is used."""

    now: Callable[[], float] = time.monotonic
    # Je Zugangscode der kurze Code und wann er abläuft. Ein Neustart löscht sie, das ist gewollt.
    _open: dict[str, tuple[str, float]] = field(default_factory=dict)
    _wrong: int = 0

    def offer(self, access_code: str) -> str:
        """Return a new short code; an earlier one for the same access code stops working."""
        short = f"{secrets.randbelow(10**6):06}"
        self._open[access_code] = short, self.now() + VALID_SECONDS
        self._wrong = 0
        return short

    # Sechs Ziffern lassen sich durchprobieren. Nach wenigen falschen gilt deshalb keiner mehr.
    def redeem(self, short: str) -> str | None:
        """Return the access code behind a short code, once."""
        for access_code, (own, until) in list(self._open.items()):
            if self.now() > until:
                del self._open[access_code]
            elif hmac.compare_digest(own.encode(), short.encode()):
                del self._open[access_code]
                return access_code
        self._wrong += 1
        if self._wrong >= _MAX_WRONG:
            self._open.clear()
        return None
