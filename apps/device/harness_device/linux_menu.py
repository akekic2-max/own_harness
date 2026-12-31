"""The entry of the app in the app menu of Linux."""

import logging
import shutil
from pathlib import Path

from harness_device.mac_app import NAME
from harness_device.places import HOME, current_version, write

# Diesen Namen nennt auch „desktopName“ in apps/desktop/package.json. Daran erkennt Linux, dass
# Fenster und Symbol zusammengehören.
ENTRY = Path.home() / ".local" / "share" / "applications" / "marketing-harness.desktop"
log = logging.getLogger("harness")


# Befehl und Bild liegen außerhalb der Versionen. So stimmt der Eintrag nach jedem Update noch.
# Ohne Eintrag läuft die Harness trotzdem, ein Fehler wird deshalb nur gemeldet.
def add() -> None:
    """Write the entry."""
    version = current_version()
    if version is None:
        return
    icon = HOME / "icon.png"
    try:
        shutil.copy(version / "apps" / "web" / "app" / "icon.png", icon)
        write(
            ENTRY,
            f"[Desktop Entry]\nType=Application\nName={NAME}\nIcon={icon}\n"
            f'Exec="{HOME / "harness"}" open\n'
            "Categories=Office;\nStartupWMClass=marketing-harness\n",
        )
    except OSError as error:
        log.warning("Symbol ließ sich nicht anlegen: %s", error)


def remove() -> None:
    """Delete the entry."""
    ENTRY.unlink(missing_ok=True)
