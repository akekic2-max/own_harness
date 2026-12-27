"""The parts that decide something: unpacking, settings, and what happens when an update fails."""

import io
import json
import zipfile
from pathlib import Path

import pytest

from harness_device import keeper as keeper_module
from harness_device import places, releases, services, settings, versions
from harness_device.keeper import Keeper

FEED = f"""<feed><updated>2026-01-01T00:00:00Z</updated>
<entry><id>tag:github.com,2008:Grit::Commit/{"a" * 40}</id>
<title>neu</title><updated>2026-12-26T10:00:00Z</updated></entry>
<entry><id>tag:github.com,2008:Grit::Commit/{"b" * 40}</id>
<title>alt</title><updated>2026-12-25T10:00:00Z</updated></entry></feed>"""


def test_reads_the_newest_commit_from_the_feed() -> None:
    assert releases.newest_in(FEED) == releases.Release("a" * 40, "2026-12-26T10:00:00Z")


def test_unpacks_only_what_is_needed(tmp_path: Path) -> None:
    file = io.BytesIO()
    with zipfile.ZipFile(file, "w") as archive:
        archive.writestr("own_harness-main/apps/web/package.json", "{}")
        archive.writestr("own_harness-main/libs/deepagents/README.md", "x")
        archive.writestr("own_harness-main/examples/README.md", "x")
    releases.unpack(file, tmp_path)
    assert (tmp_path / "apps/web/package.json").is_file()
    assert (tmp_path / "libs/deepagents/README.md").is_file()
    assert not (tmp_path / "examples").exists()


def test_settings_keep_own_lines(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "SETTINGS", tmp_path / "settings.env")
    settings.SETTINGS.write_text("OPENCODE_API_KEY=a=b\nHARNESS_PORT=8010\n", encoding="utf-8")
    monkeypatch.setenv("HARNESS_WEB_PORT", "3010")
    settings.save_from_environment()
    saved = settings.read()
    assert saved["OPENCODE_API_KEY"] == "a=b"
    assert (saved["HARNESS_PORT"], saved["HARNESS_WEB_PORT"]) == ("8010", "3010")


class FakeServices:
    """Stands in for agent and interface; `starts` says whether a version comes up."""

    def __init__(self, broken: Path | None = None, missing: Path | None = None) -> None:
        self.broken, self.missing = broken, missing
        self.running: Path | None = None

    def start_all(self, folder: Path) -> list:
        if folder == self.missing:
            raise FileNotFoundError("node")
        self.running = folder
        return []

    def ready(self, _: object) -> bool:
        return self.running != self.broken

    def working(self) -> bool:
        return False


@pytest.fixture
def two_versions(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[Path, Path]:
    old, new = tmp_path / "old", tmp_path / "new"
    for folder in (old, new):
        folder.mkdir()
        places.write_json(folder / "release.json", {"version": folder.name, "date": "x"})
    monkeypatch.setattr(keeper_module, "UPDATE_STATUS", tmp_path / "status.json")
    monkeypatch.setattr(keeper_module, "latest", lambda _: None)
    monkeypatch.setattr(keeper_module.versions, "fetch", lambda _: new)
    for name in ("back_up", "activate", "remove_old"):
        monkeypatch.setattr(keeper_module.versions, name, lambda *_: None)
    return old, new


def status(tmp_path: Path) -> dict:
    return json.loads((tmp_path / "status.json").read_text(encoding="utf-8"))


def test_update_switches_to_the_new_version(tmp_path, monkeypatch, two_versions) -> None:
    old, new = two_versions
    services = FakeServices()
    monkeypatch.setattr(keeper_module, "services", services)
    Keeper(old).update()
    assert services.running == new
    assert (status(tmp_path)["version"], status(tmp_path)["error"]) == ("new", None)


def test_broken_version_brings_the_old_one_back(tmp_path, monkeypatch, two_versions) -> None:
    old, new = two_versions
    services = FakeServices(broken=new)
    monkeypatch.setattr(keeper_module, "services", services)
    Keeper(old).update()
    assert services.running == old
    assert status(tmp_path)["version"] == "old"
    assert "läuft weiter" in status(tmp_path)["error"]


def test_failed_download_leaves_the_running_version_alone(
    tmp_path, monkeypatch, two_versions
) -> None:
    old, _ = two_versions
    services = FakeServices()
    monkeypatch.setattr(keeper_module, "services", services)

    def offline(_: object) -> None:
        raise OSError("offline")

    monkeypatch.setattr(keeper_module, "latest", offline)
    Keeper(old).update()
    assert services.running == old
    assert "fehlgeschlagen" in status(tmp_path)["error"]


def test_version_that_cannot_even_start_brings_the_old_one_back(
    tmp_path, monkeypatch, two_versions
) -> None:
    old, new = two_versions
    fake = FakeServices(missing=new)
    monkeypatch.setattr(keeper_module, "services", fake)
    Keeper(old).update()
    assert fake.running == old
    assert "läuft weiter" in status(tmp_path)["error"]


def test_agent_ends_when_the_interface_cannot_start(tmp_path, monkeypatch) -> None:
    ended = []

    class Program:
        def __init__(self, name: str, *_: object) -> None:
            if name == "web":
                raise FileNotFoundError("node")
            self.name = name

        def stop(self) -> None:
            ended.append(self.name)

    monkeypatch.setattr(services, "Service", Program)
    with pytest.raises(FileNotFoundError):
        services.start_all(tmp_path)
    assert ended == ["agent"]


def test_cleaning_up_keeps_the_folder_the_keeper_runs_from(tmp_path, monkeypatch) -> None:
    for name in ("keeper", "older", "previous", "fresh"):
        (tmp_path / name).mkdir()
    monkeypatch.setattr(versions, "VERSIONS", tmp_path)
    code = tmp_path / "keeper" / "apps" / "device" / "harness_device" / "versions.py"
    monkeypatch.setattr(versions, "__file__", str(code))
    versions.remove_old(tmp_path / "fresh", tmp_path / "previous")
    assert sorted(folder.name for folder in tmp_path.iterdir()) == ["fresh", "keeper", "previous"]
