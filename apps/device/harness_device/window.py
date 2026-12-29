"""Show the interface as an app of its own: a window without address bar, tabs and title bar."""

import subprocess
import webbrowser

from harness_device.places import APP, HOME, WINDOWS, current_version, script

# Das startet das Symbol im Startmenü (shortcuts.py). Der Pfad bleibt nach jedem Update richtig.
OPEN_PROGRAM = script(APP / "apps" / "device" / ".venv", "pythonw")
OPEN_ARGUMENTS = "-m harness_device open"


# Unter Windows hat die App ein eigenes Fenster (apps/desktop). Fehlt es, etwa weil ein Virenschutz
# es gelöscht hat, zeigt der Browser die Oberfläche.
def show(url: str) -> None:
    """Open the interface in its own window, or in the browser where there is none."""
    version = current_version()
    if not WINDOWS or version is None:
        webbrowser.open(url)
        return
    desktop = version / "apps" / "desktop"
    electron = desktop / "node_modules" / "electron" / "dist" / "electron.exe"
    if not electron.is_file():
        webbrowser.open(url)
        return
    command = [
        str(electron),
        # Hier merkt sich das Fenster seine Größe und mit welchem Agent es verbunden ist.
        f"--user-data-dir={HOME / 'window'}",
        str(desktop),
        f'"{OPEN_PROGRAM}" {OPEN_ARGUMENTS}',
        # Die Adresse muss am Ende stehen: Folgt noch etwas, startet Electron unter Windows nicht.
        url,
    ]
    subprocess.Popen(command, creationflags=subprocess.DETACHED_PROCESS)
