"""The parts that decide something: unpacking, settings, and what happens when an update fails."""

import io
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

from harness_device import (
    cli,
    places,
    processes,
    releases,
    server_app,
    services,
    settings,
    shortcuts,
    versions,
    window,
)
from harness_device import keeper as keeper_module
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
    assert not (tmp_path / "libs").exists()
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


def test_failed_switch_brings_the_old_one_back(tmp_path, monkeypatch, two_versions) -> None:
    old, new = two_versions
    fake = FakeServices()
    monkeypatch.setattr(keeper_module, "services", fake)

    def locked(folder: Path) -> None:
        if folder == new:
            raise PermissionError("locked")

    monkeypatch.setattr(keeper_module.versions, "activate", locked)
    Keeper(old).update()
    assert fake.running == old
    assert "läuft weiter" in status(tmp_path)["error"]


def test_writing_waits_until_nobody_reads_the_file(tmp_path, monkeypatch) -> None:
    replace, tries = Path.replace, []

    def busy_once(self: Path, target: Path) -> Path:
        tries.append(target)
        if len(tries) == 1:
            raise PermissionError("in use")
        return replace(self, target)

    monkeypatch.setattr(Path, "replace", busy_once)
    places.write(tmp_path / "file", "neu")
    assert (tmp_path / "file").read_text() == "neu"


@pytest.fixture
def installation(tmp_path, monkeypatch) -> list[str]:
    """An installed old version and a finished download; returns what happens."""
    old, new = tmp_path / "old", tmp_path / "new"
    old.mkdir()
    events: list[str] = []
    monkeypatch.setattr(cli, "HOME", tmp_path)
    monkeypatch.setattr(cli.settings, "save_from_environment", lambda: settings.DEFAULTS)
    monkeypatch.setattr(cli, "current_version", lambda: old)
    monkeypatch.setattr(cli, "latest", lambda _: None)
    monkeypatch.setattr(cli, "_require_free_ports", lambda: None)
    monkeypatch.setattr(cli.versions, "fetch", lambda _: new)
    monkeypatch.setattr(cli.versions, "back_up", lambda _: events.append("back up"))
    monkeypatch.setattr(cli.versions, "activate", lambda f: events.append(f"activate {f.name}"))
    monkeypatch.setattr(cli, "stop", lambda: events.append("stop"))
    monkeypatch.setattr(cli.settings, "save", lambda _: events.append("old settings"))
    return events


def test_install_command_brings_the_old_version_back(installation, monkeypatch) -> None:
    events = installation

    def start() -> None:
        if events[-1] == "activate new":
            sys.exit("antwortet nicht")
        events.append("started")

    monkeypatch.setattr(cli, "start", start)
    with pytest.raises(SystemExit):
        cli.install()
    assert events[-4:] == ["old settings", "stop", "activate old", "started"]


def test_failed_backup_leaves_the_running_version_alone(installation, monkeypatch) -> None:
    def full(_: Path) -> None:
        raise versions.StepError("disk full")

    monkeypatch.setattr(cli.versions, "back_up", full)
    with pytest.raises(versions.StepError):
        cli.install()
    assert installation == []


# Ein echtes Programm im Ordner der Harness, das niemand mehr beaufsichtigt.
@pytest.mark.skipif(places.WINDOWS, reason="needs a program that can be copied on its own")
def test_stop_ends_programs_without_a_keeper(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(processes, "HOME", tmp_path)
    monkeypatch.setattr(cli, "STOP_REQUEST", tmp_path / "stop-request")
    monkeypatch.setattr(cli, "UPDATE_STATUS", tmp_path / "status.json")
    shutil.copy(shutil.which("sleep"), tmp_path / "agent")
    left_over = subprocess.Popen([tmp_path / "agent", "60"])
    outside = subprocess.Popen(["sleep", "60"])
    try:
        cli.stop()
        left_over.wait(5)
        assert outside.poll() is None
        assert not cli.STOP_REQUEST.exists()
    finally:
        left_over.kill()
        outside.kill()


def test_opening_the_app_starts_a_stopped_harness_first(monkeypatch) -> None:
    events: list[str] = []
    monkeypatch.setattr(services, "answering", lambda: "start" in events)
    monkeypatch.setattr(processes, "keeper_running", lambda: "start" in events)
    monkeypatch.setattr(cli, "start", lambda: events.append("start"))
    monkeypatch.setattr(window, "show", events.append)
    monkeypatch.setattr(settings, "read", lambda: settings.DEFAULTS)
    cli.open_app()
    cli.open_app()
    assert events == ["start", "http://localhost:3000", "http://localhost:3000"]


def test_only_one_keeper_at_a_time(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(processes, "KEEPER_LOCK", tmp_path / "keeper.lock")
    assert processes.become_only_keeper()
    second = (
        "import sys, pathlib; from harness_device import processes; "
        "processes.KEEPER_LOCK = pathlib.Path(sys.argv[1]); "
        "sys.exit(0 if processes.become_only_keeper() else 7)"
    )
    command = [sys.executable, "-c", second, str(tmp_path / "keeper.lock")]
    assert subprocess.run(command, check=False).returncode == 7
    processes._lock.close()
    assert subprocess.run(command, check=False).returncode == 0


# --- Nur die App, die Bots laufen auf einem Server ---

LINK = "https://nordhang.tail1234.ts.net:8443/#einladung=inv_abc-123"


@pytest.fixture
def steps(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Note what the installer does instead of doing it."""
    done: list[str] = []
    monkeypatch.setattr(settings, "SETTINGS", tmp_path / "settings.env")
    monkeypatch.setattr(server_app, "HOME", tmp_path)
    monkeypatch.setattr(server_app, "current_version", lambda: None)
    monkeypatch.setattr(server_app, "latest", lambda ref: ref)
    monkeypatch.setattr(
        versions, "fetch", lambda ref, step: done.append(f"{step} {ref}") or tmp_path
    )
    monkeypatch.setattr(versions, "activate", lambda _: pytest.fail("would run in the background"))
    for module, name in (
        (versions, "activate_app"),
        (versions, "remove_old"),
        (shortcuts, "add"),
    ):
        monkeypatch.setattr(module, name, lambda *_, name=name: done.append(name))
    monkeypatch.setattr(window, "try_open", lambda url: done.append(url) or True)
    return done


def test_invitation_installs_only_the_window(steps, monkeypatch) -> None:
    monkeypatch.setenv("HARNESS_SERVER", LINK)
    monkeypatch.setenv("HARNESS_REF", "probe")
    cli.install()
    assert steps == ["prepare-app probe", "activate_app", "remove_old", "add", LINK]

    # Das Symbol öffnet später dasselbe, und ohne Einladung erneuert der Befehl nur das Fenster.
    monkeypatch.delenv("HARNESS_SERVER")
    steps.clear()
    cli.open_app()
    cli.install()
    assert (steps[:2], steps[-1]) == ([LINK, "prepare-app probe"], LINK)


# So verbindet sich auch ein weiterer eigener PC. Den Zugangscode fragt dann die App.
def test_address_alone_is_enough(steps, monkeypatch) -> None:
    server = LINK.partition("/#")[0]
    monkeypatch.setenv("HARNESS_SERVER", f"{server}/")
    cli.install()
    assert steps[-1] == server


def test_blocked_window_explains_how_to_unlock_it(steps, monkeypatch, capsys) -> None:
    monkeypatch.setenv("HARNESS_SERVER", LINK)
    monkeypatch.setattr(window, "try_open", lambda _: False)
    monkeypatch.setattr(server_app, "WINDOWS", False)
    monkeypatch.setattr(server_app, "MAC", False)
    cli.install()
    assert "allow-linux.sh | sh" in capsys.readouterr().out

    # Das Symbol öffnet ersatzweise den Browser. Die Einladung bekommt er nicht.
    opened: list[str] = []
    monkeypatch.setattr(window.webbrowser, "open", opened.append)
    cli.open_app()
    assert opened == [f"{LINK.partition('#')[0]}"]


@pytest.mark.parametrize("link", ["http://a.ts.net/#einladung=x", f"{LINK}\nA=b", f'{LINK}" x'])
def test_strange_invitation_is_refused(steps, monkeypatch, link) -> None:
    monkeypatch.setenv("HARNESS_SERVER", link)
    with pytest.raises(SystemExit, match="stimmt nicht"):
        cli.install()
    assert steps == []


def test_invitation_leaves_an_own_harness_alone(steps, tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("HARNESS_SERVER", LINK)
    monkeypatch.setattr(server_app, "current_version", lambda: tmp_path)
    with pytest.raises(SystemExit, match="Zugangscode: inv_abc-123"):
        cli.install()
    assert steps == []
