"""The app alone: the bots run on a server, this device only shows them in our own window."""

import re
import sys

from harness_device import settings, shortcuts, versions, window
from harness_device.places import HOME, MAC, WINDOWS, current_version
from harness_device.releases import latest

# Steht diese Angabe in den Einstellungen, gibt es auf dem Gerät keinen eigenen Agent. Auf dem Mac
# liest sie auch apps/desktop/macApp.js.
_ADDRESS = "HARNESS_SERVER_APP"
# Die Adresse des Servers, nach einer Einladung mit ihrem Code dahinter (apps/invite/invitation.js).
# Sie landet in einer Datei und in einem Befehl, darum ist nur das Nötigste erlaubt.
_LINK = re.compile(r"(https://[a-z0-9.-]+:\d+)(?:/#einladung=([\w-]+))?", re.ASCII)

# Der Browser hilft hier nicht weiter, denn der Zugang gehört in die App.
_RETRY = "Sie ging nicht auf. Führ den Befehl bitte noch einmal aus."
_UNLOCK = (
    "https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps/desktop/allow-linux.sh"
)
_BLOCKED = f"""
Das Fenster ging nicht auf. Ubuntu ab 24.04 und manche andere Systeme sperren es. Gib es einmal
frei, dafür brauchst du dein Admin-Passwort, und öffne dann „Marketing Harness“ im Programmmenü:

curl -fsSL {_UNLOCK} | sh
"""


def address() -> str | None:
    """Return what the window opens, or None when this device has an agent of its own."""
    return settings.read().get(_ADDRESS)


# Die Oberfläche kommt fertig vom Server. Hier fehlt nur das Fenster, darum wird nichts gebaut, und
# nichts läuft im Hintergrund. Derselbe Befehl bringt später auch eine neue Version des Fensters.
def install(link: str) -> None:
    """Install or renew the window and open the server with it."""
    link = link.strip().rstrip("/")
    parts = _LINK.fullmatch(link)
    if parts is None:
        sys.exit(
            "Abgebrochen: Die Adresse stimmt nicht. Sie beginnt mit https:// und endet mit :8443."
        )
    previous = current_version()
    if previous and not address():
        sys.exit(
            "Auf diesem Gerät läuft schon eine eigene Harness, sie bleibt unverändert.\n"
            "Öffne sie und tippe unten links auf deinen Namen, dann auf „PC hinzufügen“ und\n"
            f"„Adresse selbst eingeben“.\nAdresse: {parts[1]}\nZugangscode: {parts[2] or 'deiner'}"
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
    if not window.try_open(link):
        print(_RETRY if WINDOWS or MAC else _BLOCKED)
