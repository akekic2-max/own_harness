"""Find and end the programs of the installed harness, also when nobody watches them any more."""

import contextlib
from pathlib import Path

import psutil

from harness_device import mac_app
from harness_device.places import HOME, KEEPER_LOCK, WINDOWS

_lock = None


# Alles, was die Harness startet, liegt in ihrem Ordner, nur die Mac-App im Programme-Ordner. Daran
# ist es sicherer zu erkennen als an den Ports: Die können sich geändert haben oder einem anderen
# Programm gehören. Der Befehl selbst läuft auch von dort, er und seine Aufrufer zählen deshalb
# nicht mit.
def running() -> list[psutil.Process]:
    """Return the running programs of this installation."""
    myself = psutil.Process()
    own = {myself.pid, *(parent.pid for parent in myself.parents())}
    places = (HOME.resolve(), mac_app.INSTALLED.resolve())
    return [
        process
        for process in psutil.process_iter(["exe", "cmdline"])
        if process.pid not in own
        and any(Path(process.info["exe"] or "").is_relative_to(place) for place in places)
    ]


# Nur der Wächter wird mit dem Befehl „run“ gestartet.
def keeper_running() -> bool:
    """Whether the keeper is there to follow a request."""
    return any((process.info["cmdline"] or [])[-1:] == ["run"] for process in running())


# Klickt jemand zweimal schnell auf das Symbol, starten zwei Wächter fast gleichzeitig. Dann liefen
# die täglichen Routinen doppelt. Die Sperre endet von selbst mit dem Programm, auch bei Absturz.
def become_only_keeper() -> bool:
    """Lock the keeper's place; False when another keeper already has it."""
    global _lock
    _lock = KEEPER_LOCK.open("a")
    try:
        if WINDOWS:
            import msvcrt

            _lock.seek(0)
            msvcrt.locking(_lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return False
    return True


# Unterprozesse zählen extra: Sie können Programme des Systems sein und nicht im Ordner liegen.
def end_all() -> None:
    """End what is left right away, with everything it started."""
    found = running()
    for process in list(found):
        with contextlib.suppress(psutil.Error):
            found += process.children(recursive=True)
    for process in found:
        with contextlib.suppress(psutil.Error):
            process.kill()
    psutil.wait_procs(found, timeout=10)
