"""Show the interface as an app of its own: a window without address bar, tabs and title bar."""

import subprocess
import webbrowser
from pathlib import Path

from harness_device.places import APP, HOME, WINDOWS, current_version, script

# Dasselbe Programm steckt hinter dem Symbol im Startmenü (shortcuts.py). Der Pfad bleibt nach jedem
# Update richtig.
PROGRAM = script(APP / "apps" / "device" / ".venv", "pythonw")
ARGUMENTS = "-m harness_device open"


def electron(version: Path) -> Path:
    """Return the program that shows the window (apps/desktop)."""
    return version / "apps" / "desktop" / "node_modules" / "electron" / "dist" / "electron.exe"


# Der Standardordner von Electron läge außerhalb. Hier merkt sich das Fenster Größe und Anmeldung.
def show(url: str) -> None:
    """Open the interface in its own window, or in the browser where there is none yet."""
    version = current_version()
    if not WINDOWS or version is None:
        webbrowser.open(url)
        return
    command = [
        str(electron(version)),
        f"--user-data-dir={HOME / 'window'}",
        str(version / "apps" / "desktop"),
        f'"{PROGRAM}" {ARGUMENTS}',
        # Die Adresse muss am Ende stehen: Folgt noch etwas, startet Electron unter Windows nicht.
        url,
    ]
    subprocess.Popen(command, creationflags=subprocess.DETACHED_PROCESS)
