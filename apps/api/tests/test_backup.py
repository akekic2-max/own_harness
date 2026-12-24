"""A backup taken from a running agent brings everything back, also elsewhere."""

import sqlite3
from pathlib import Path

import pytest

from harness_api.backup import create_backup, remove_old, restore_backup
from harness_api.store import Store


def test_backup_moves_chats_and_files_to_another_machine(tmp_path: Path) -> None:
    pc, server = tmp_path / "pc", tmp_path / "server"
    store = Store(pc / "harness.sqlite")
    chat = store.create_chat("kampagnen")
    note = pc / "agents" / "kampagnen" / "memories" / "notiz.md"
    note.parent.mkdir(parents=True)
    note.write_text("Größe: 3 Räume", encoding="utf-8")

    # Eine offene Verbindung steht für den laufenden Agent.
    live = sqlite3.connect(pc / "harness.sqlite")
    live.execute("PRAGMA journal_mode=WAL")
    live.execute("UPDATE chats SET title = 'Messe'")
    live.commit()
    archive = create_backup(pc, tmp_path / "umzug.tar.gz")
    live.close()

    assert restore_backup(archive, server) is None
    moved = Store(server / "harness.sqlite").get_chat(chat.id)
    assert moved is not None and moved.title == "Messe"
    copy = server / "agents" / "kampagnen" / "memories" / "notiz.md"
    assert copy.read_text(encoding="utf-8") == "Größe: 3 Räume"


def test_restore_keeps_the_previous_data(tmp_path: Path) -> None:
    old, server = tmp_path / "old", tmp_path / "server"
    Store(old / "harness.sqlite")
    Store(server / "harness.sqlite")
    (server / "nur-hier.txt").write_text("wichtig")
    previous = restore_backup(create_backup(old, tmp_path / "a.tar.gz"), server)
    assert previous is not None
    assert (previous / "nur-hier.txt").read_text() == "wichtig"
    assert not (server / "nur-hier.txt").exists()


def test_wrong_file_changes_nothing(tmp_path: Path) -> None:
    server, other = tmp_path / "server", tmp_path / "other"
    Store(server / "harness.sqlite")
    other.mkdir()
    (other / "x.txt").write_text("x")
    with pytest.raises(ValueError, match="keine Sicherung"):
        restore_backup(create_backup(other, tmp_path / "x.tar.gz"), server)
    assert (server / "harness.sqlite").is_file()


def test_only_the_newest_backups_stay(tmp_path: Path) -> None:
    for day in range(1, 11):
        (tmp_path / f"harness-2026-01-{day:02}-020000.tar.gz").touch()
    remove_old(tmp_path)
    assert sorted(path.name[13:18] for path in tmp_path.iterdir())[0] == "01-04"
    assert len(list(tmp_path.iterdir())) == 7
