"""Make a version ready to run, switch to it and clean up old ones."""

import os
import shutil
import subprocess
from pathlib import Path

from harness_device import autostart, mac_app, places
from harness_device.node import NODE, NPM, with_node
from harness_device.places import APP, CURRENT, HOME, LOGS, MAC, VERSIONS, WINDOWS, write
from harness_device.releases import Release, download
from harness_device.settings import app_environment, tool_environment

UV = HOME / "bin" / ("uv.exe" if WINDOWS else "uv")
_NPM_INSTALL = [*NPM, "ci", "--include=dev", "--no-audit", "--no-fund"]
_NO_WINDOW = subprocess.CREATE_NO_WINDOW if WINDOWS else 0


class StepError(RuntimeError):
    """A step of the installation failed; details are in the log."""


def _run(command: list[str], folder: Path, env: dict[str, str]) -> None:
    LOGS.mkdir(parents=True, exist_ok=True)
    with (LOGS / "install.log").open("ab") as log:
        done = subprocess.run(
            command, cwd=folder, env=env, stdout=log, stderr=log, creationflags=_NO_WINDOW
        )
    if done.returncode:
        msg = f"{Path(command[0]).stem} ist fehlgeschlagen. Details: {LOGS / 'install.log'}"
        raise StepError(msg)


# Ab hier arbeitet schon der Code der neuen Version. Sie weiß selbst am besten, was sie braucht.
def fetch(release: Release, step: str = "prepare") -> Path:
    """Download a version and let it prepare itself; `step` names the command for that."""
    LOGS.mkdir(parents=True, exist_ok=True)
    (LOGS / "install.log").unlink(missing_ok=True)
    folder = download(release)
    try:
        device = folder / "apps" / "device"
        _run([str(UV), "sync", "--frozen", "--no-dev"], device, tool_environment())
        python = places.script(device / ".venv", "python")
        _run([str(python), "-m", "harness_device", step], device, tool_environment())
    except BaseException:
        shutil.rmtree(folder, ignore_errors=True)
        raise
    return folder


def prepare(folder: Path) -> None:
    """Install the packages of agent and interface and build the interface."""
    env = with_node(app_environment())
    _run([str(UV), "sync", "--frozen", "--no-dev"], folder / "apps" / "api", env)
    web = folder / "apps" / "web"
    _run(_NPM_INSTALL, web, env)
    _run([str(NODE), "node_modules/next/dist/bin/next", "build"], web, env)
    prepare_app(folder)


# Wer eingeladen wurde, bekommt nur das Fenster. Agent und Oberfläche laufen auf dem Server.
def prepare_app(folder: Path) -> None:
    """Install the window of the app."""
    env = with_node(app_environment())
    desktop = folder / "apps" / "desktop"
    _run(_NPM_INSTALL, desktop, env)
    _run([str(NODE), "node_modules/electron/install.js"], desktop, env)
    if MAC:
        app = mac_app.build(desktop)
        _run(mac_app.sign_command(app), desktop, env)


def back_up(folder: Path) -> None:
    """Save all data before another version works with it."""
    command = places.script(folder / "apps" / "api" / ".venv", "harness-backup")
    places.BACKUPS.mkdir(mode=0o700, parents=True, exist_ok=True)
    _run([str(command), str(places.BACKUPS)], folder / "apps" / "api", app_environment())


def activate(folder: Path) -> None:
    """Make a version the one that starts from now on, also at every sign-in."""
    activate_app(folder)
    autostart.enable(folder)


# Das Symbol öffnet ab jetzt diese Version. Beim Anmelden startet damit noch nichts.
def activate_app(folder: Path) -> None:
    """Make a version the one the icon opens."""
    if MAC:
        mac_app.install(folder / "apps" / "desktop")
    write(CURRENT, folder.name)
    if WINDOWS:
        _point_app_to(folder)
    autostart.write_control(folder)


# Eine „Junction“ ist ein Verweis auf einen anderen Ordner. Unter Windows darf sie jeder anlegen,
# andere Verweise brauchen oft Adminrechte. Gelöscht wird hier nur der Verweis, nie der Inhalt.
def _point_app_to(folder: Path) -> None:
    import _winapi

    if os.path.lexists(APP):
        APP.rmdir()
    _winapi.CreateJunction(str(folder), str(APP))


# Die vorige Version bleibt liegen. Unter Windows lässt sich ein Ordner in Benutzung nicht löschen,
# er verschwindet dann beim nächsten Update. Auch der Ordner des Wächters bleibt: Er läuft nach
# einem Update von dort weiter und startet die Oberfläche mit dem Node.js von dort.
def remove_old(*keep: Path) -> None:
    """Delete all versions but these and the one this program runs from."""
    own = Path(__file__).resolve()
    for folder in VERSIONS.iterdir():
        if folder not in keep and not own.is_relative_to(folder.resolve()):
            shutil.rmtree(folder, ignore_errors=True)
