"""The app alone: the bots run on a server, this device only shows them in our own window."""

import re
import sys

from harness_device import settings, shortcuts, versions, window
from harness_device.places import HOME, current_version
from harness_device.releases import latest

# Steht diese Angabe in den Einstellungen, gibt es auf dem Gerät keinen eigenen Agent. Auf dem Mac
# liest sie auch apps/desktop/macApp.js.
_ADDRESS = "HARNESS_SERVER_APP"
# Der Link kommt von der Einladungsseite (apps/invite/invitation.js). Er landet in einer Datei und
# in einem Befehl.
_LINK = re.compile(r"https://[a-z0-9.-]+(:\d+)?/#einladung=[\w-]+", re.ASCII)


def address() -> str | None:
    """Return what the window opens, or None when this device has an agent of its own."""
    return settings.read().get(_ADDRESS)


# Die Oberfläche kommt fertig vom Server. Hier fehlt nur das Fenster, darum wird nichts gebaut, und
# nichts läuft im Hintergrund. Derselbe Befehl bringt später auch eine neue Version des Fensters.
def install(link: str) -> None:
    """Install or renew the window and open it with the invitation."""
    if not _LINK.fullmatch(link):
        sys.exit("Abgebrochen: Der Einladungslink stimmt nicht. Kopier den Befehl noch einmal.")
    previous = current_version()
    if previous and not address():
        server, _, code = link.partition("/#einladung=")
        sys.exit(
            "Auf diesem Gerät läuft schon eine eigene Harness, sie bleibt unverändert.\n"
            "Öffne sie und tippe unten links auf deinen Namen, dann auf „PC hinzufügen“ und\n"
            f"„Adresse selbst eingeben“.\nAdresse: {server}\nZugangscode: {code}"
        )
    HOME.mkdir(mode=0o700, parents=True, exist_ok=True)
    values = settings.save_from_environment()
    print("Lädt die App. Das dauert ein, zwei Minuten …", flush=True)
    folder = versions.fetch(latest(values["HARNESS_REF"]), "prepare-app")
    # Zuerst die Adresse: Bricht es danach ab, erkennt der nächste Versuch, dass es nur die App ist.
    settings.save(values | {_ADDRESS: link})
    versions.activate_app(folder)
    versions.remove_old(*filter(None, (folder, previous)))
    shortcuts.add(shortcuts.START_MENU, shortcuts.DESKTOP)
    print("\nFertig. Die App geht gleich auf und heißt „Marketing Harness“.", flush=True)
    window.show(link)
