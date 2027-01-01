"""Start the harness when the person signs in, and the small command to control it."""

import plistlib
import sys
from pathlib import Path

from harness_device.places import APP, HOME, WINDOWS, script, write

_NAME = "marketing-harness"
_RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"


def start_command(folder: Path) -> list[str]:
    """Return the command that runs a version in the background."""
    # „pythonw“ öffnet unter Windows kein schwarzes Fenster.
    python = script(folder / "apps" / "device" / ".venv", "pythonw" if WINDOWS else "python")
    return [str(python), "-m", "harness_device", "run"]


# Jedes System hat dafür seinen eigenen Ort. Keiner davon braucht Adminrechte. Auf Mac und Linux
# enthält der Pfad die Version, deshalb wird der Eintrag bei jedem Update neu geschrieben. Windows
# startet über den festen Ordner, der immer zur installierten Version führt.
def enable(folder: Path) -> None:
    """Start this version at every sign-in."""
    command = start_command(folder)
    if WINDOWS:
        pythonw = script(APP / "apps" / "device" / ".venv", "pythonw")
        command = [str(pythonw), "-m", "harness_device", "start"]
    quoted = " ".join(f'"{part}"' for part in command)
    if WINDOWS:
        import winreg

        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, _RUN_KEY) as key:
            winreg.SetValueEx(key, _NAME, 0, winreg.REG_SZ, quoted)
    elif sys.platform == "darwin":
        agent = {"Label": _NAME, "ProgramArguments": command, "RunAtLoad": True}
        write(_mac_file(), plistlib.dumps(agent).decode())
    else:
        entry = f"[Desktop Entry]\nType=Application\nName=Marketing Harness\nExec={quoted}\n"
        write(_linux_file(), entry)


def disable() -> None:
    """Do not start at sign-in any more."""
    if WINDOWS:
        import contextlib
        import winreg

        with (
            contextlib.suppress(FileNotFoundError),
            winreg.OpenKey(winreg.HKEY_CURRENT_USER, _RUN_KEY, 0, winreg.KEY_SET_VALUE) as key,
        ):
            winreg.DeleteValue(key, _NAME)
    elif sys.platform == "darwin":
        _mac_file().unlink(missing_ok=True)
    else:
        _linux_file().unlink(missing_ok=True)


def _mac_file() -> Path:
    return Path.home() / "Library" / "LaunchAgents" / f"{_NAME}.plist"


def _linux_file() -> Path:
    return Path.home() / ".config" / "autostart" / f"{_NAME}.desktop"


# Damit sich die Harness ohne lange Pfade starten und beenden lässt.
def write_control(folder: Path) -> None:
    """Write the command that controls this version."""
    python = script(folder / "apps" / "device" / ".venv", "python")
    if WINDOWS:
        # „%~dp0“ ist der Ordner dieser Datei. So steht kein Benutzername darin, dessen Umlaute
        # Windows hier falsch lesen würde.
        write(HOME / "harness.cmd", f'@"%~dp0{python.relative_to(HOME)}" -m harness_device %*\n')
        return
    write(HOME / "harness", f'#!/bin/sh\nexec "{python}" -m harness_device "$@"\n')
    (HOME / "harness").chmod(0o755)
