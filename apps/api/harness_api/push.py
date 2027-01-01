"""Send notifications to phones and browsers through their push services (Web Push).

Apple, Google and the others deliver the message but cannot read it: it is encrypted for the device.
"""

import asyncio
import json
import logging
import re
from dataclasses import asdict, dataclass
from pathlib import Path

import requests
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from py_vapid import Vapid02, b64urlencode
from pywebpush import WebPushException, webpush

from harness_api.i18n import tr
from harness_api.people import Person
from harness_api.push_devices import PushDevice, PushDevices
from harness_api.updates import REPO

logger = logging.getLogger(__name__)

# Die Adresse kommt vom Gerät. Ohne diese Liste könnte jemand den Server dazu bringen, beliebige
# andere Adressen aufzurufen, auch im eigenen Netz.
PUSH_SERVICES = re.compile(
    r"https://(fcm\.googleapis\.com|[\w.-]+\.push\.apple\.com|[\w.-]+\.push\.services\.mozilla\.com"
    r"|[\w.-]+\.notify\.windows\.com)/"
)
# War das Handy länger aus, ist die Mitteilung überholt.
KEEP_SECONDS = 24 * 60 * 60
# So antwortet der Dienst, wenn jemand die App gelöscht oder Mitteilungen abgeschaltet hat.
GONE = (404, 410)


@dataclass(frozen=True)
class Note:
    """A notification; `text` is a known German sentence, `detail` stays as it is."""

    title: str
    text: str
    detail: str
    # Der Chat oder Gruppenchat, den ein Antippen öffnet, so wie ihn die Oberfläche beschreibt.
    place: dict[str, str | None]


class Push:
    """Sign and send notifications."""

    def __init__(self, key_file: Path, devices: PushDevices) -> None:
        """Load this installation's key, or create it on the first start."""
        self.devices = devices
        self._key = Vapid02.from_file(str(key_file))
        # Die Dienste verlangen eine Adresse für Rückfragen. Die Bibliothek lässt sonst nur eine
        # E-Mail-Adresse oder einen nackten Rechnernamen zu, erlaubt ist aber jede https-Adresse.
        self._key.conf["no-strict"] = True
        key_file.chmod(0o600)

    @property
    def public_key(self) -> str:
        """Return the key with which browsers register for messages of this installation."""
        point = self._key.public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
        return b64urlencode(point)

    async def send(self, person: Person, note: Note) -> None:
        """Send a notification to every device of a person; a failure never stops the others."""
        devices = self.devices.of(person)
        await asyncio.gather(*(asyncio.to_thread(self._deliver, item, note) for item in devices))

    # Läuft nebenher in einem eigenen Thread, weil die Bibliothek beim Senden wartet.
    def _deliver(self, device: PushDevice, note: Note) -> None:
        text = " ".join(filter(None, (tr(note.text, device.language), note.detail)))
        try:
            webpush(
                {
                    "endpoint": device.endpoint,
                    "keys": {"p256dh": device.p256dh, "auth": device.auth},
                },
                json.dumps({**asdict(note), "text": text}),
                vapid_private_key=self._key,
                vapid_claims={"sub": f"https://github.com/{REPO}"},
                ttl=KEEP_SECONDS,
                timeout=10,
            )
        except WebPushException as failure:
            if failure.response is not None and failure.response.status_code in GONE:
                self.devices.remove(device.endpoint)
            else:
                logger.warning("Mitteilung nicht zugestellt: %s", failure)
        except (requests.RequestException, ValueError) as failure:
            logger.warning("Mitteilung nicht zugestellt: %s", failure)
