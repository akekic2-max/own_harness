"""Show the interface as an app of its own: a window without address bar and tabs."""

import subprocess
import webbrowser
from pathlib import Path

from harness_device.places import WINDOWS
from harness_device.registry import read_text

# Hier merkt sich Windows den Standardbrowser und wo Programme liegen.
_DEFAULT_BROWSER = r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice"
_PROGRAMS = r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths"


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

    default = read_text(winreg.HKEY_CURRENT_USER, _DEFAULT_BROWSER, "ProgId") or ""
    names = ["msedge.exe", "chrome.exe"]
    if default.startswith("Chrome"):
        names.reverse()
    for name in names:
        for place in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            path = (read_text(place, rf"{_PROGRAMS}\{name}", "") or "").strip('"')
            if path and Path(path).is_file():
                return path
    return None
