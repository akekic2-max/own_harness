"""The icon the person clicks to open the app, on every system."""

import logging
import os
import subprocess
from pathlib import Path

from harness_device import linux_menu, mac_app
from harness_device.places import APP, MAC, WINDOWS
from harness_device.registry import read_text
from harness_device.window import OPEN_ARGUMENTS, OPEN_PROGRAM

# Hier merkt sich Windows, wo Startmenü und Desktop liegen. Mit OneDrive ist das oft ein anderer
# Ordner als sonst.
_FOLDERS = r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders"
START_MENU, DESKTOP = "Programs", "Desktop"

# Verknüpfungen kann nur Windows selbst schreiben. Die Pfade kommen über die Umgebung, so stören
# Leerzeichen und Umlaute nicht.
_WRITE = """
$ErrorActionPreference = 'Stop'
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:LINK)
$link.TargetPath = $env:TARGET
$link.Arguments = $env:ARGUMENTS
$link.IconLocation = $env:ICON
$link.Save()
"""
log = logging.getLogger("harness")


# Auf dem Mac ist die App selbst das Symbol. Sie muss zur Version passen, darum richtet versions.py
# sie ein. Ohne Symbol läuft die Harness trotzdem. Ein Fehler wird deshalb nur gemeldet und hält
# nichts auf.
def add(*places: str) -> None:
    """Put the icon in these places on Windows, or in the app menu on Linux."""
    if MAC:
        return
    if not WINDOWS:
        linux_menu.add()
        return
    for place in places:
        try:
            _write(_link(place))
        except (OSError, subprocess.SubprocessError) as error:
            log.warning("Symbol ließ sich nicht anlegen (%s): %s", place, error)


# Wer von einer Version ohne eigenes Fenster kommt, hat noch keinen Eintrag im Startmenü. Unter
# Linux wird er jedes Mal neu geschrieben, das ist einfacher als nachzusehen.
def add_missing() -> None:
    """Put the icon in the Start menu if it is not there yet."""
    if not WINDOWS or not _link(START_MENU).exists():
        add(START_MENU)


def remove() -> None:
    """Remove the icon everywhere."""
    try:
        if MAC:
            mac_app.remove()
        elif WINDOWS:
            for place in (START_MENU, DESKTOP):
                _link(place).unlink(missing_ok=True)
        else:
            linux_menu.remove()
    except OSError as error:
        log.warning("Symbol ließ sich nicht löschen: %s", error)


def _link(place: str) -> Path:
    import winreg

    folder = read_text(winreg.HKEY_CURRENT_USER, _FOLDERS, place)
    if folder is None:
        raise FileNotFoundError(place)
    return Path(folder) / f"{mac_app.NAME}.lnk"


# Das Ziel ist immer derselbe Ordner, egal welche Version läuft. So funktioniert auch eine Kopie des
# Symbols noch nach einem Update, etwa in der Taskleiste.
def _write(link: Path) -> None:
    # Bei einem neuen Windows-Konto kann der Ordner noch fehlen.
    link.parent.mkdir(parents=True, exist_ok=True)
    paths = {
        "LINK": str(link),
        "TARGET": str(OPEN_PROGRAM),
        "ARGUMENTS": OPEN_ARGUMENTS,
        "ICON": str(APP / "apps" / "device" / "harness_device" / "icon.ico"),
    }
    subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command", _WRITE],
        env=os.environ | paths,
        creationflags=subprocess.CREATE_NO_WINDOW,
        capture_output=True,
        check=True,
        timeout=60,
    )
