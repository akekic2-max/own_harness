"""The update button: what the app shows and how it passes the wish on."""

import json
import os
from pathlib import Path

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from harness_api.main import create_app
from harness_api.updates import UpdateFiles, Updates
from tests.conftest import make_settings


def make_files(tmp_path: Path, phase: str = "idle") -> UpdateFiles:
    files = UpdateFiles(tmp_path / "request", tmp_path / "status.json")
    status = {"version": "alt", "date": "2026-12-25T10:00:00Z", "phase": phase, "error": None}
    files.status.write_text(json.dumps(status), encoding="utf-8")
    return files


def newer(_: str) -> dict[str, str]:
    return {"version": "neu", "date": "2026-12-26T10:00:00Z"}


def test_shows_a_newer_version(tmp_path: Path) -> None:
    status = Updates(make_files(tmp_path), newer).status()
    assert status["available"] is True
    assert status["latest_date"] == "2026-12-26T10:00:00Z"


def test_same_version_is_up_to_date(tmp_path: Path) -> None:
    updates = Updates(make_files(tmp_path), lambda _: {"version": "alt", "date": "x"})
    assert updates.status()["available"] is False


def test_without_internet_it_says_nothing_about_new_versions(tmp_path: Path) -> None:
    def offline(_: str) -> dict[str, str]:
        raise httpx.ConnectError("offline")

    assert Updates(make_files(tmp_path), offline).status()["available"] is None


def test_request_reaches_the_updater_only_once(tmp_path: Path) -> None:
    files = make_files(tmp_path)
    updates = Updates(files, newer)
    updates.request()
    assert files.request.exists()
    assert updates.status()["phase"] == "preparing"
    with pytest.raises(HTTPException):
        updates.request()


def test_interrupted_update_can_be_started_again(tmp_path: Path) -> None:
    files = make_files(tmp_path, "preparing")
    os.utime(files.status, (0, 0))
    updates = Updates(files, newer)
    assert updates.status()["error"] == "Das Update wurde unterbrochen."
    updates.request()
    assert files.request.exists()


def test_started_from_the_project_folder_there_is_no_update(tmp_path: Path) -> None:
    app = create_app(make_settings(tmp_path, routines_enabled=False))
    with TestClient(app) as client:
        assert client.get("/api/update").json() == {"managed": False}
        assert client.put("/api/update").status_code == 409
        assert client.get("/api/health").json() == {"status": "ok", "busy": False}
