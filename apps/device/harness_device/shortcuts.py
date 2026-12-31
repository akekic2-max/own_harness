"""The icon of the app: Start menu and desktop on Windows, the app menu on Linux."""

import logging
import os
import shutil
import subprocess
from pathlib import Path

from harness_device import mac_app
from harness_device.places import APP, HOME, MAC, WINDOWS, current_version, write
from harness_device.registry import read_text
from harness_device.window import OPEN_ARGUMENTS, OPEN_PROGRAM

_NAME = "Marketing Harness"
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
# Diesen Namen nennt auch „desktopName“ in apps/desktop/package.json. Daran erkennt Linux, dass
# Fenster und Symbol zusammengehören.
_LINUX_ENTRY = Path.home() / ".local" / "share" / "applications" / "marketing-harness.desktop"
log = logging.getLogger("harness")


# Ohne Symbol läuft die Harness trotzdem. Ein Fehler wird deshalb nur gemeldet und hält nichts auf.
def add(*places: str) -> None:
    """Put the icon in these places; Linux only has the app menu, the Mac app brings its own."""
    if not WINDOWS:
        if not MAC:
            _add_to_linux_menu()
        return
    for place in places:
        try:
            _write(_link(place))
        except (OSError, subprocess.SubprocessError) as error:
            log.warning("Symbol ließ sich nicht anlegen (%s): %s", place, error)


# Wer von einer Version ohne eigenes Fenster kommt, hat noch keinen Eintrag im Startmenü.
def add_missing() -> None:
    """Put the icon in the Start menu if it is not there yet."""
    if not WINDOWS or not _link(START_MENU).exists():
        add(START_MENU)


def remove() -> None:
    """Remove the icon everywhere."""
    if not WINDOWS:
        mac_app.remove() if MAC else _LINUX_ENTRY.unlink(missing_ok=True)
        return
    for place in (START_MENU, DESKTOP):
        try:
            _link(place).unlink(missing_ok=True)
        except OSError as error:
            log.warning("Symbol ließ sich nicht löschen (%s): %s", place, error)


# Befehl und Bild liegen außerhalb der Versionen. So stimmt der Eintrag nach jedem Update noch.
def _add_to_linux_menu() -> None:
    version = current_version()
    if version is None:
        return
    icon = HOME / "icon.png"
    try:
        shutil.copy(version / "apps" / "web" / "app" / "icon.png", icon)
        write(
            _LINUX_ENTRY,
            f"[Desktop Entry]\nType=Application\nName={_NAME}\nIcon={icon}\n"
            f'Exec="{HOME / "harness"}" open\n'
            "Categories=Office;\nStartupWMClass=marketing-harness\n",
        )
    except OSError as error:
        log.warning("Symbol ließ sich nicht anlegen: %s", error)


def _link(place: str) -> Path:
    import winreg

    folder = read_text(winreg.HKEY_CURRENT_USER, _FOLDERS, place)
    if folder is None:
        raise FileNotFoundError(place)
    return Path(folder) / f"{_NAME}.lnk"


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
