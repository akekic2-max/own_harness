"""Where everything of the installed harness lives on this device."""

import json
import os
import sys
import time
from pathlib import Path

# Alles liegt in einem Ordner: Programm, Python, Node.js und Protokolle. Wer die Harness entfernen
# will, löscht ihn einfach. Bots und Chats liegen getrennt davon in ~/.marketing-harness.
HOME = Path.home() / ".marketing-harness-app"
VERSIONS = HOME / "versions"
CURRENT = HOME / "current"
# Unter Windows führt dieser Ordner immer zur installierten Version. Autostart und Symbole zeigen
# hierher und bleiben deshalb nach jedem Update richtig.
APP = HOME / "app"
# Diese Datei hält der laufende Wächter gesperrt, damit nie ein zweiter dazukommt.
KEEPER_LOCK = HOME / "keeper.lock"
SETTINGS = HOME / "settings.env"
LOGS = HOME / "logs"
BACKUPS = HOME / "backups"

# Über diese Dateien sprechen die Teile miteinander: Die App wünscht ein Update, der Wächter meldet,
# wie weit er ist, und der Befehl „stop“ beendet den Wächter.
UPDATE_REQUEST = HOME / "update-request"
UPDATE_STATUS = HOME / "update-status.json"
STOP_REQUEST = HOME / "stop-request"

WINDOWS = os.name == "nt"
MAC = sys.platform == "darwin"


def script(venv: Path, name: str) -> Path:
    """Return a program inside a Python environment."""
    return venv / "Scripts" / f"{name}.exe" if WINDOWS else venv / "bin" / name


def current_version() -> Path | None:
    """Return the folder of the version in use."""
    if not CURRENT.is_file():
        return None
    return VERSIONS / CURRENT.read_text(encoding="utf-8").strip()


# Erst daneben schreiben, dann umbenennen: So liest niemand eine halb geschriebene Datei.
def write(path: Path, text: str) -> None:
    """Replace a file in one step."""
    path.parent.mkdir(parents=True, exist_ok=True)
    draft = path.with_name(f"{path.name}.new")
    draft.write_text(text, encoding="utf-8")
    # Windows verweigert das, solange jemand die alte Datei liest. Das dauert nur einen Moment.
    for _ in range(20):
        try:
            draft.replace(path)
            return
        except PermissionError:
            time.sleep(0.1)
    # Klappt es auch jetzt nicht, soll der Aufrufer den Fehler sehen.
    draft.replace(path)


def write_json(path: Path, value: object) -> None:
    """Replace a JSON file in one step."""
    write(path, json.dumps(value, ensure_ascii=False))
