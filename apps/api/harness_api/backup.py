"""Back up all data into one file, and restore it, also on another machine."""

import argparse
import shutil
import sqlite3
import sys
import tarfile
import tempfile
from contextlib import closing
from datetime import datetime
from pathlib import Path

from harness_api.config import load_settings

KEEP = 7
PREFIX = "harness-"


# Eine laufende Datenbank darf man nicht einfach kopieren, die Kopie könnte kaputt sein. SQLite
# erstellt deshalb selbst eine saubere Kopie. So muss der Agent für die Sicherung nicht anhalten.
def create_backup(data_dir: Path, target: Path) -> Path:
    """Write everything in the data folder to `target` (.tar.gz)."""
    target.parent.mkdir(parents=True, exist_ok=True)
    draft = target.with_name(f"{target.name}.teil")
    with tempfile.TemporaryDirectory() as temp, tarfile.open(draft, "w:gz") as archive:
        # Die Sicherung enthält Schlüssel und Anmeldungen, also darf nur der Besitzer sie lesen.
        draft.chmod(0o600)
        for path in sorted(data_dir.rglob("*")):
            name = path.relative_to(data_dir).as_posix()
            if not path.is_file() or name.endswith(("-wal", "-shm", "-journal")):
                continue
            if path.suffix == ".sqlite":
                path = _copy_database(path, Path(temp) / path.name)
            archive.add(path, arcname=name)
    draft.replace(target)
    return target


# Kopiert über SQLite statt über die Datei, damit die Sicherung auch im laufenden Betrieb stimmt.
def _copy_database(source: Path, copy: Path) -> Path:
    with closing(sqlite3.connect(source)) as live, closing(sqlite3.connect(copy)) as clean:
        live.backup(clean)
    return copy


def remove_old(folder: Path, keep: int = KEEP) -> None:
    """Keep only the newest daily backups."""
    for path in sorted(folder.glob(f"{PREFIX}*.tar.gz"))[:-keep]:
        path.unlink()


# Vorhandene Daten werden nie überschrieben, sondern daneben aufgehoben.
def restore_backup(archive: Path, data_dir: Path) -> Path | None:
    """Unpack a backup into the data folder; return where the previous data went."""
    data_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=data_dir.parent) as temp:
        fresh = Path(temp) / "daten"
        with tarfile.open(archive) as source:
            source.extractall(fresh, filter="data")
        if not (fresh / "harness.sqlite").is_file():
            msg = f"{archive} ist keine Sicherung der Harness."
            raise ValueError(msg)
        previous = None
        if any(data_dir.iterdir()):
            previous = data_dir.with_name(f"{data_dir.name}-vorher-{_stamp()}")
            shutil.copytree(data_dir, previous)
        for old in data_dir.iterdir():
            shutil.rmtree(old) if old.is_dir() else old.unlink()
        shutil.copytree(fresh, data_dir, dirs_exist_ok=True)
    return previous


def _stamp() -> str:
    return datetime.now().strftime("%Y-%m-%d-%H%M%S")


def backup_command() -> None:
    """Run `harness-backup`: one file, or a daily backup in a folder."""
    parser = argparse.ArgumentParser(description="Alle Daten der Harness sichern.")
    parser.add_argument("ziel", type=Path, help="Datei (.tar.gz) oder Ordner für tägliche Läufe")
    target: Path = parser.parse_args().ziel
    daily = not target.name.endswith(".tar.gz")
    file = target / f"{PREFIX}{_stamp()}.tar.gz" if daily else target
    print(f"Gesichert: {create_backup(load_settings().data_dir, file)}")
    if daily:
        remove_old(target)


def restore_command() -> None:
    """Run `harness-restore` while the agent is stopped."""
    parser = argparse.ArgumentParser(description="Eine Sicherung einspielen.")
    parser.add_argument("datei", type=Path)
    try:
        previous = restore_backup(parser.parse_args().datei, load_settings().data_dir)
    except (OSError, ValueError, tarfile.TarError) as error:
        sys.exit(f"Nicht eingespielt: {error}")
    print("Eingespielt.")
    if previous:
        print(f"Die bisherigen Daten liegen in {previous}")
