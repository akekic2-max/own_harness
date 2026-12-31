"""Look for the app's own window on a real Mac or Linux device; used by live_check.py."""

import subprocess
import sys
from pathlib import Path

HOME = Path.home() / ".marketing-harness-app"
MAC = sys.platform == "darwin"
MAC_APP = Path.home() / "Applications" / "Marketing Harness.app"
LINUX_ENTRY = Path.home() / ".local/share/applications/marketing-harness.desktop"
# Daran erkennt man das Hauptprogramm des Fensters. Seine Unterprozesse heißen anders.
_PROGRAM = (
    f"^{MAC_APP}/Contents/MacOS/Electron" if MAC else "electron/dist/electron --user-data-dir"
)


def _output(*command: str) -> str:
    return subprocess.run(command, capture_output=True, text=True, check=False).stdout


# Ein laufendes Programm allein reicht nicht, das Fenster muss zu sehen sein. Unter Linux gehört es
# außerdem zur installierten Version. Auf dem Mac bleibt die App dieselbe.
def shown() -> str | None:
    """Return the process of the visible window."""
    found = _output("pgrep", "-o", "-f", "--", _PROGRAM).strip()
    if not found:
        return None
    if MAC:
        process = f"(first process whose unix id is {found})"
        script = f'tell application "System Events" to count windows of {process}'
        return found if _output("osascript", "-e", script).strip() not in ("", "0") else None
    newest = (HOME / "current").read_text() in _output("ps", "-o", "args=", "-p", found)
    visible = '"Marketing Harness"' in _output("xwininfo", "-root", "-tree")
    return found if newest and visible else None


def icon() -> Path:
    """Return what the person clicks to open the app."""
    return MAC_APP if MAC else LINUX_ENTRY


# So startet auch ein Klick im Dock oder im Programmmenü.
def click() -> None:
    """Open the app like a person."""
    subprocess.run(["open", MAC_APP] if MAC else ["gtk-launch", LINUX_ENTRY.stem], check=True)


def close() -> None:
    """End the window like a person who closes it."""
    subprocess.run(["pkill", "-f", "--", _PROGRAM], check=True)


# macOS öffnet nur Apps mit gültiger Unterschrift. Ohne die Markierung „quarantine“ fragt es nicht
# nach.
def check_signature() -> None:
    """Expect a Mac app that opens without a warning."""
    subprocess.run(["codesign", "--verify", "--deep", "--strict", MAC_APP], check=True)
    if "com.apple.quarantine" in _output("xattr", "-r", str(MAC_APP)):
        sys.exit("FEHLER: macOS würde vor dem Öffnen warnen")
    print("ok: Unterschrift der Mac-App", flush=True)
