"""The commands: install, start, stop, uninstall."""

import json
import subprocess
import sys
import time
import webbrowser
from pathlib import Path

from harness_device import autostart, processes, services, settings, versions
from harness_device.keeper import keep_running
from harness_device.places import HOME, LOGS, STOP_REQUEST, UPDATE_STATUS, WINDOWS, current_version
from harness_device.releases import latest

# Mitten in einem Update reagiert der Wächter erst, wenn der laufende Schritt fertig ist.
_STOP_LIMIT = 60
_STOP_LIMIT_UPDATE = 10 * 60


def say(text: str) -> None:
    """Print a line right away."""
    print(text, flush=True)


# Derselbe Befehl installiert und repariert. Läuft die Harness schon, arbeitet sie weiter, bis die
# neue Version fertig ist.
def install() -> None:
    """Install the newest version, start it and open it in the browser."""
    HOME.mkdir(mode=0o700, parents=True, exist_ok=True)
    old_values = settings.read()
    values = settings.save_from_environment()
    previous = current_version()
    if previous is None:
        _require_free_ports()
    say("Lädt und baut die Harness. Das dauert ein paar Minuten …")
    folder = versions.fetch(latest(values["HARNESS_REF"]))
    say("Sichert vorhandene Daten …")
    versions.back_up(folder)
    if previous:
        stop()
    try:
        _require_free_ports()
        versions.activate(folder)
        start()
    except (SystemExit, OSError):
        if previous and previous.is_dir():
            settings.save(old_values)
            _bring_back(previous)
        raise
    versions.remove_old(*filter(None, (folder, previous)))
    url = settings.web_url(values)
    say(f"\nFertig. Die Harness läuft unter {url}")
    say("Sie startet ab jetzt von selbst, wenn du dich an diesem Gerät anmeldest.")
    say(f"Beenden: {_control()} stop    Starten: {_control()} start")
    webbrowser.open(url)


# Sonst stünde man nach einer kaputten neuen Version ganz ohne Harness da. Auch die alten Ports
# gelten dann wieder: Vielleicht war gerade der neue belegt.
def _bring_back(previous: Path) -> None:
    say("Die neue Version startet nicht. Die bisherige kommt zurück.")
    stop()
    versions.activate(previous)
    start()


def _control() -> Path:
    return HOME / ("harness.cmd" if WINDOWS else "harness")


def _require_free_ports() -> None:
    used = services.used_ports()
    if used:
        sys.exit(
            f"Abgebrochen: Auf Port {' und '.join(used)} läuft schon ein Programm.\n"
            "Ist das die Harness aus einem Projektordner, beende sie zuerst.\n"
            "Ist es etwas anderes, setze vor dem Befehl HARNESS_PORT oder HARNESS_WEB_PORT."
        )


def start() -> None:
    """Start the installed version in the background."""
    folder = current_version()
    if folder is None:
        sys.exit("Die Harness ist nicht installiert.")
    if processes.keeper_running() or services.used_ports():
        sys.exit("Die Harness läuft schon, oder ihr Port ist belegt.")
    how = (
        {"creationflags": subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP}
        if WINDOWS
        else {"start_new_session": True}
    )
    quiet = {
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
    }
    keeper = subprocess.Popen(autostart.start_command(folder), cwd=HOME, **quiet, **how)
    say("Startet …")
    if not services.ready(lambda: keeper.poll() is None):
        sys.exit(f"Abgebrochen: Die Harness antwortet nicht. Details: {LOGS}")


# Der Wächter beendet alles sauber. Fehlt er oder reagiert er nicht, endet der Rest sofort. Sonst
# ließe sich die Harness ohne Neustart des Geräts weder beenden noch reparieren.
def stop() -> None:
    """Stop the running harness."""
    if not processes.running():
        say("Die Harness läuft nicht.")
        return
    say("Beendet die Harness …")
    STOP_REQUEST.touch()
    end = time.monotonic() + (_STOP_LIMIT_UPDATE if _updating() else _STOP_LIMIT)
    while processes.keeper_running() and time.monotonic() < end:
        time.sleep(0.5)
    processes.end_all()
    STOP_REQUEST.unlink(missing_ok=True)


def _updating() -> bool:
    if not UPDATE_STATUS.is_file():
        return False
    return json.loads(UPDATE_STATUS.read_text(encoding="utf-8"))["phase"] != "idle"


def uninstall() -> None:
    """Stop and never start again. The person deletes the folder, their data stays."""
    autostart.disable()
    stop()
    say(f"Die Harness ist beendet und startet nicht mehr. Lösch jetzt den Ordner {HOME}.")
    say(f"Deine Bots und Chats bleiben in {Path.home() / '.marketing-harness'}.")


def prepare() -> None:
    """Make the version this code belongs to ready; the installer calls it."""
    versions.prepare(Path(__file__).resolve().parents[3])


COMMANDS = {
    "install": install,
    "start": start,
    "stop": stop,
    "uninstall": uninstall,
    "run": keep_running,
    "prepare": prepare,
}


def main() -> None:
    """Run the command given on the command line."""
    name = sys.argv[1] if len(sys.argv) == 2 else ""
    if name not in COMMANDS:
        sys.exit("Befehle: start, stop, uninstall")
    try:
        COMMANDS[name]()
    except (versions.StepError, OSError) as error:
        sys.exit(f"Abgebrochen: {error}")
