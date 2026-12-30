"""Open the harness database."""

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path


# Öffnet die Datenbank für einen Vorgang. Geht darin etwas schief, wird nichts gespeichert.
@contextmanager
def open_database(path: Path) -> Iterator[sqlite3.Connection]:
    """Open the database for one operation: commit on success, roll back on error."""
    db = sqlite3.connect(path)
    try:
        with db:
            yield db
    finally:
        db.close()
