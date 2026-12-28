"""The keeper runs in the background: it keeps the harness alive and updates it on request."""

import logging
import signal
import time
from dataclasses import asdict
from pathlib import Path

from harness_device import processes, services, shortcuts, versions
from harness_device.places import (
    LOGS,
    STOP_REQUEST,
    UPDATE_REQUEST,
    UPDATE_STATUS,
    current_version,
    write_json,
)
from harness_device.releases import latest, release_of
from harness_device.settings import read

_WAIT_FOR_BOTS = 15 * 60
# Derselbe Satz steht in apps/update.sh und mit Übersetzung in apps/api/harness_api/i18n.py.
FAILED = "Das Update ist fehlgeschlagen. Die bisherige Version läuft weiter."
log = logging.getLogger("harness")


class Keeper:
    """Looks after agent and interface of one version."""

    def __init__(self, folder: Path) -> None:
        """Start the given version."""
        self.folder = folder
        self.services = services.start_all(folder)
        self.report("idle")

    # Eine verpasste Meldung ist kein Grund, die laufende Harness zu beenden.
    def report(self, phase: str, error: str | None = None) -> None:
        """Tell the app which version runs and how far an update is."""
        release = asdict(release_of(self.folder))
        try:
            write_json(UPDATE_STATUS, release | {"phase": phase, "error": error})
        except OSError:
            log.exception("Stand des Updates ließ sich nicht melden")

    def run(self) -> None:
        """Watch until someone asks to stop."""
        try:
            while not STOP_REQUEST.exists():
                if UPDATE_REQUEST.exists():
                    UPDATE_REQUEST.unlink()
                    self.update()
                self._restart_crashed()
                time.sleep(1)
        finally:
            self.stop()
            STOP_REQUEST.unlink(missing_ok=True)

    def _restart_crashed(self) -> None:
        for service in self.services:
            if not service.running():
                log.warning("%s hat sich beendet und startet neu", service.name)
                time.sleep(5)
                try:
                    service.start()
                except OSError:
                    log.exception("%s startet nicht, nächster Versuch folgt", service.name)

    def _alive(self) -> bool:
        return all(service.running() for service in self.services)

    def stop(self) -> None:
        """End agent and interface."""
        for service in self.services:
            service.stop()

    # Die neue Version entsteht neben der laufenden. Geht dabei etwas schief, merkt man davon in der
    # App nichts außer der Meldung.
    def update(self) -> None:
        """Install the newest version, or keep the current one when that fails."""
        try:
            self.report("preparing")
            fresh = versions.fetch(latest(read()["HARNESS_REF"]))
            self.report("waiting")
            self._wait_for_bots()
            self.report("restarting")
            versions.back_up(self.folder)
        except Exception:
            log.exception("Update fehlgeschlagen")
            self.report("idle", FAILED)
            return
        self._switch(fresh)

    # Ein Neustart würde eine laufende Antwort abbrechen. Ewig wartet das Update aber nicht.
    @staticmethod
    def _wait_for_bots() -> None:
        end = time.monotonic() + _WAIT_FOR_BOTS
        while services.working() and time.monotonic() < end and not STOP_REQUEST.exists():
            time.sleep(2)

    def _take_over(self, fresh: Path) -> bool:
        """Start a version and make it the installed one, or tell that this failed."""
        self.services = []
        try:
            self.services = services.start_all(fresh)
            if not services.ready(self._alive):
                return False
            versions.activate(fresh)
        except Exception:
            log.exception("Umschalten fehlgeschlagen")
            return False
        return True

    # Klappt das Umschalten nicht, läuft sofort wieder die alte Version.
    def _switch(self, fresh: Path) -> None:
        previous = self.folder
        self.stop()
        if self._take_over(fresh):
            self.folder = fresh
            versions.remove_old(fresh, previous)
            self.report("idle")
            log.info("Aktualisiert auf %s", fresh.name)
            return
        self.stop()
        self.services = services.start_all(previous)
        log.error("Die neue Version startet nicht, die bisherige läuft weiter")
        self.report("idle", "Die neue Version ist nicht gestartet. Die bisherige läuft weiter.")
        # Vielleicht war die neue Version schon halb eingetragen.
        try:
            versions.activate(previous)
        except OSError:
            log.exception("Die bisherige Version ließ sich nicht wieder eintragen")


# Autostart und Symbol können fehlen oder veraltet sein, etwa nach dem Update von einer älteren
# Version. Klappt das Reparieren nicht, läuft die Harness trotzdem.
def _repair_entries(folder: Path) -> None:
    try:
        versions.activate(folder)
        shortcuts.add_missing()
    except OSError:
        log.exception("Autostart oder Symbol ließ sich nicht einrichten")


def keep_running() -> None:
    """Run the installed version until it is stopped."""
    LOGS.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(
        filename=LOGS / "keeper.log",
        level=logging.INFO,
        format="%(asctime)s %(message)s",
        encoding="utf-8",
    )
    if not processes.become_only_keeper():
        log.error("Nicht gestartet: Es läuft schon ein Wächter")
        return
    folder = current_version()
    # Belegte Ports heißen meist: Die Harness läuft schon. Zweimal darf sie nicht laufen, sonst
    # arbeiten die täglichen Routinen doppelt.
    if folder is None or services.used_ports():
        log.error("Nicht gestartet: keine Version installiert oder Port belegt")
        return
    STOP_REQUEST.unlink(missing_ok=True)
    UPDATE_REQUEST.unlink(missing_ok=True)
    # Beim Abmelden oder Herunterfahren sollen auch Agent und Oberfläche sauber enden.
    signal.signal(signal.SIGTERM, lambda *_: STOP_REQUEST.touch())
    try:
        keeper = Keeper(folder)
        _repair_entries(folder)
        keeper.run()
    except Exception:
        log.exception("Unerwartet beendet")
        raise
