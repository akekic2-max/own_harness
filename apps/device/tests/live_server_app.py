"""Install only the app on a real device, like an invited person, and look for its window.

Runs after live_check.py, which removed the harness from this device. The server of the invitation
does not exist. So the window says that it cannot reach it, and everything else is real.
"""

import os
import shutil
import subprocess
import sys

import live_window
from live_check import HOME, answers, control, wait_for, window_shown

INVITATION = "https://localhost:8443/#einladung=inv_test"
WINDOWS = os.name == "nt"


# Das Fenster der vorigen Prüfung ist vielleicht noch offen. Unter Windows sperrt es den Ordner.
def start_empty() -> None:
    """Close the old window and delete everything of the earlier installation."""
    end = ["taskkill", "/F", "/IM", "electron.exe"] if WINDOWS else ["pkill", "-f", "lectron"]
    subprocess.run(end, check=False, capture_output=True)
    wait_for("Alte Installation ist weg", lambda: shutil.rmtree(HOME) or True)


def install() -> None:
    """Run the command from the invitation page."""
    source = f"{os.environ['RAW']}/{os.environ['HARNESS_REF']}/apps/install-device"
    command = (
        ["powershell", "-ExecutionPolicy", "ByPass", "-c", f"irm {source}.ps1 | iex"]
        if WINDOWS
        else ["sh", "-c", f"curl -fsSL {source}.sh | sh"]
    )
    subprocess.run(command, env=os.environ | {"HARNESS_INVITATION": INVITATION}, check=True)


def shown() -> bool:
    """Whether the window is there; on the Mac the address is not part of its command."""
    return window_shown(INVITATION) if WINDOWS else live_window.shown() is not None


start_empty()
install()
wait_for("Eigenes Fenster nach der Einladung", shown)
if answers("http://localhost:8000/api/health") or answers("http://localhost:3000"):
    sys.exit("FEHLER: Auf dem Gerät läuft ein eigener Agent")
version = HOME / "versions" / (HOME / "current").read_text()
if (version / "apps/api/.venv").exists() or (version / "apps/web/node_modules").exists():
    sys.exit("FEHLER: Mehr als die App ist installiert")
print("ok: Nur die App ist installiert", flush=True)
before = (HOME / "current").read_text()
control("install")
if (HOME / "current").read_text() == before or answers("http://localhost:8000/api/health"):
    sys.exit("FEHLER: Derselbe Befehl erneuert die App nicht")
print("ok: Erneuern ohne Einladung", flush=True)
