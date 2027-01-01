"""Show the interface as an app of its own: a window without address bar, tabs and title bar."""

import subprocess
import webbrowser
from pathlib import Path

from harness_device import mac_app
from harness_device.places import APP, HOME, MAC, WINDOWS, current_version, script

# Das startet das Symbol im Startmenü (shortcuts.py). Der Pfad bleibt nach jedem Update richtig.
OPEN_PROGRAM = script(APP / "apps" / "device" / ".venv", "pythonw")
OPEN_ARGUMENTS = "-m harness_device open"
# Ein Fenster, das nicht aufgehen kann, beendet sich gleich wieder.
_FAILS_WITHIN = 3


# Die App hat ein eigenes Fenster (apps/desktop). Fehlt es oder startet es nicht, etwa weil ein
# Virenschutz es gelöscht hat, zeigt der Browser die Oberfläche. Eine Einladung bekommt er nicht: Er
# würde sie verbrauchen, und in der App fehlte sie danach.
def show(url: str) -> None:
    """Open the interface in its own window, or in the browser where there is none."""
    if not try_open(url):
        webbrowser.open(url.partition("#")[0])


def try_open(url: str) -> bool:
    """Open the interface in its own window; tell whether that worked."""
    version = current_version()
    return version is not None and _open_window(version / "apps" / "desktop", url)


# Am Mac öffnet das System die App. So gibt es sie nur einmal, und sie steht richtig im Dock.
def _open_window(desktop: Path, url: str) -> bool:
    """Open the window; tell whether that worked."""
    if MAC:
        found = subprocess.run(["open", str(mac_app.INSTALLED)], capture_output=True, check=False)
        return found.returncode == 0
    name = "electron.exe" if WINDOWS else "electron"
    electron = desktop / "node_modules" / "electron" / "dist" / name
    if not electron.is_file():
        return False
    command = [
        str(electron),
        # Hier merkt sich das Fenster seine Größe und mit welchem Agent es verbunden ist.
        f"--user-data-dir={HOME / 'window'}",
        str(desktop),
        f'"{OPEN_PROGRAM}" {OPEN_ARGUMENTS}',
        # Die Adresse muss am Ende stehen: Folgt noch etwas, startet Electron unter Windows nicht.
        url,
    ]
    if WINDOWS:
        subprocess.Popen(command, creationflags=subprocess.DETACHED_PROCESS)
        return True
    return _stays_open(command)


# Unter Linux kann das Fenster an vielem scheitern: kein Bildschirm, eine fehlende Bibliothek oder
# eine Sperre des Systems (siehe apps/README.md). Ist es schon offen, endet das zweite sofort ohne
# Fehler.
def _stays_open(command: list[str]) -> bool:
    quiet = subprocess.DEVNULL
    window = subprocess.Popen(command, stdout=quiet, stderr=quiet, start_new_session=True)
    try:
        return window.wait(_FAILS_WITHIN) == 0
    except subprocess.TimeoutExpired:
        return True
