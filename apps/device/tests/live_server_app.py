"""Install only the app on a real device, like an invited person, and look for its window.

Runs after live_check.py, which removed the harness from this device. The server of the invitation
does not exist. So the window says that it cannot reach it, and everything else is real.
"""

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import live_window
from live_check import HOME, answers, control, wait_for, window_shown

SERVER, CODE = "https://localhost:8443", "inv_test"
INVITATION = f"{SERVER}/#einladung={CODE}"
MAIN = "akekic2-max/own_harness/main"
PAGE = Path(__file__).resolve().parents[2] / "invite" / "invitation.js"
WINDOWS = os.name == "nt"


# Das Fenster der vorigen Prüfung ist vielleicht noch offen. Unter Windows sperrt es den Ordner.
def start_empty() -> None:
    """Close the old window and delete everything of the earlier installation."""
    end = ["taskkill", "/F", "/IM", "electron.exe"] if WINDOWS else ["pkill", "-f", "lectron"]
    subprocess.run(end, check=False, capture_output=True)
    wait_for("Alte Installation ist weg", lambda: shutil.rmtree(HOME) or True)


# Genau der Befehl, den die Seite zeigt, nur mit dem Stand, der geprüft wird. Windows bekommt dabei
# die Sperre für Skripte, die dort von Haus aus gilt.
def install(address: str) -> None:
    """Run the command from the invitation page for this address."""
    system = "windows" if WINDOWS else "mac"
    invitation = json.dumps({"server": SERVER, "code": CODE})
    script = (
        f"import {{ commandFor }} from {json.dumps(PAGE.as_uri())};"
        f"console.log(commandFor({json.dumps(system)}, {invitation}))"
    )
    node = ["node", "--input-type=module", "-e", script]
    command = subprocess.run(node, capture_output=True, text=True, check=True).stdout.strip()
    tested = f"akekic2-max/own_harness/{os.environ['HARNESS_REF']}"
    shell = ["powershell", "-ExecutionPolicy", "Restricted", "-c"] if WINDOWS else ["sh", "-c"]
    for given, wanted in ((MAIN, tested), (INVITATION, address)):
        if given not in command:
            sys.exit(f"FEHLER: Im Befehl fehlt {given}")
        command = command.replace(given, wanted)
    # Die Prüfung läuft in PowerShell 7. Dessen Module kann das PowerShell von Windows nicht laden, und
    # in einem frisch geöffneten Fenster gäbe es diese Angabe nicht.
    fresh = {key: value for key, value in os.environ.items() if key.upper() != "PSMODULEPATH"}
    subprocess.run([*shell, command], check=True, env=fresh)


def shown() -> bool:
    """Whether the window is there; on the Mac the address is not part of its command."""
    return window_shown(INVITATION) if WINDOWS else live_window.shown() is not None


start_empty()
install(INVITATION)
wait_for("Eigenes Fenster nach der Einladung", shown)
if answers("http://localhost:8000/api/health") or answers("http://localhost:3000"):
    sys.exit("FEHLER: Auf dem Gerät läuft ein eigener Agent")
version = HOME / "versions" / (HOME / "current").read_text()
if (version / "apps/api/.venv").exists() or (version / "apps/web/node_modules").exists():
    sys.exit("FEHLER: Mehr als die App ist installiert")
print("ok: Nur die App ist installiert", flush=True)
install(SERVER)
if SERVER not in (HOME / "settings.env").read_text().split("HARNESS_SERVER_APP=")[1].split():
    sys.exit("FEHLER: Die Adresse ohne Einladung ist nicht gespeichert")
print("ok: Nur mit der Adresse des Servers", flush=True)
before = (HOME / "current").read_text()
control("install")
if (HOME / "current").read_text() == before or answers("http://localhost:8000/api/health"):
    sys.exit("FEHLER: Derselbe Befehl erneuert die App nicht")
print("ok: Erneuern ohne Einladung", flush=True)
