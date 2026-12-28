"""Show the interface as an app of its own: a window without browser bar, and the icon for it."""

import os
import subprocess
import webbrowser
from pathlib import Path

from harness_device.places import WINDOWS, script

_NAME = "Marketing Harness"
_DEFAULT_BROWSER = r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice"
_PROGRAMS = r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths"
_FOLDERS = r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders"
_WRITE_SHORTCUT = """
$ErrorActionPreference = 'Stop'
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:LINK)
$link.TargetPath = $env:TARGET
$link.Arguments = '-m harness_device open'
$link.IconLocation = $env:ICON
$link.Save()
"""


# Edge gehört zu Windows und kann eine Seite als eigenes Fenster zeigen. So braucht es kein weiteres
# großes Programm, und die Oberfläche ist nach jedem Update sofort die neue.
def show(url: str) -> None:
    """Open the interface in its own window, or in the browser where that is not possible."""
    browser = _windows_browser() if WINDOWS else None
    if browser is None:
        webbrowser.open(url)
        return
    subprocess.Popen(
        [browser, "--no-first-run", f"--app={url}"], creationflags=subprocess.DETACHED_PROCESS
    )


# Ist Chrome der Standardbrowser, nimmt das Fenster Chrome. Dort hat man die Harness bisher benutzt,
# also bleiben Verbindung und Einstellungen erhalten.
def _windows_browser() -> str | None:
    import winreg

    default = _registry(winreg.HKEY_CURRENT_USER, _DEFAULT_BROWSER, "ProgId") or ""
    names = ["msedge.exe", "chrome.exe"]
    if default.startswith("Chrome"):
        names.reverse()
    for name in names:
        for place in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            path = _registry(place, rf"{_PROGRAMS}\{name}", "")
            if path and Path(path.strip('"')).is_file():
                return path.strip('"')
    return None


def _registry(place: int, key: str, name: str) -> str | None:
    import winreg

    try:
        with winreg.OpenKey(place, key) as opened:
            return winreg.ExpandEnvironmentStrings(winreg.QueryValueEx(opened, name)[0])
    except OSError:
        return None


# Der Pfad enthält die Version, deshalb wird der Eintrag bei jedem Update neu geschrieben. Das
# Symbol auf dem Desktop legt nur der Installationsbefehl an. Wer es löscht, behält diese Wahl.
def add_shortcuts(folder: Path, desktop: bool = False) -> None:
    """Put the app into the Start menu and, if wanted, onto the desktop (Windows only)."""
    if not WINDOWS:
        return
    for link in _shortcuts():
        if link.exists() or desktop or link.parent != _folder("Desktop"):
            _write_shortcut(link, folder / "apps" / "device")


def remove_shortcuts() -> None:
    """Remove the app from Start menu and desktop."""
    if WINDOWS:
        for link in _shortcuts():
            link.unlink(missing_ok=True)


def _shortcuts() -> list[Path]:
    folders = (_folder("Programs"), _folder("Desktop"))
    return [folder / f"{_NAME}.lnk" for folder in folders if folder is not None]


# Windows sagt selbst, wo Startmenü und Desktop liegen. Mit OneDrive ist das oft ein anderer Ordner.
def _folder(name: str) -> Path | None:
    import winreg

    path = _registry(winreg.HKEY_CURRENT_USER, _FOLDERS, name)
    return Path(path) if path else None


# Verknüpfungen kann nur Windows selbst schreiben. Die Pfade gehen über die Umgebung, so stören
# Leerzeichen und Umlaute nicht. Ohne Symbol läuft die Harness trotzdem, deshalb kein Abbruch.
def _write_shortcut(link: Path, device: Path) -> None:
    link.parent.mkdir(parents=True, exist_ok=True)
    paths = {
        "LINK": str(link),
        "TARGET": str(script(device / ".venv", "pythonw")),
        "ICON": str(device / "harness_device" / "icon.ico"),
    }
    subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command", _WRITE_SHORTCUT],
        env=os.environ | paths,
        creationflags=subprocess.CREATE_NO_WINDOW,
        capture_output=True,
        check=False,
    )
