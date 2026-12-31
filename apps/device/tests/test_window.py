"""The app window on Mac and Linux: what the Mac app is made of, and when the browser steps in."""

import plistlib
import sys
from pathlib import Path

import pytest

from harness_device import linux_menu, mac_app, places, shortcuts, window

DESKTOP = Path(__file__).resolve().parents[2] / "desktop"


@pytest.fixture
def desktop(tmp_path: Path) -> Path:
    """Our desktop folder with a tiny stand-in for the downloaded Electron."""
    folder = tmp_path / "desktop"
    contents = folder / "node_modules/electron/dist/Electron.app/Contents"
    (contents / "Resources").mkdir(parents=True)
    info = {"CFBundleName": "Electron", "CFBundleExecutable": "Electron"}
    info["CFBundleIconFile"] = "electron.icns"
    (contents / "Info.plist").write_bytes(plistlib.dumps(info))
    for name in ("package.json", "macApp.js", "icon.icns"):
        (folder / name).write_bytes((DESKTOP / name).read_bytes())
    return folder


# Das Unterschreiben geht nur am Mac. Hier zählt, dass sich das Hauptprogramm dabei ändert.
def sign(app: Path, text: str) -> None:
    file = app / "Contents/MacOS/Electron"
    file.parent.mkdir(exist_ok=True)
    file.write_text(text)


def test_mac_app_has_our_name_icon_and_start(desktop: Path) -> None:
    contents = mac_app.build(desktop) / "Contents"
    info = plistlib.loads((contents / "Info.plist").read_bytes())
    assert (info["CFBundleName"], info["CFBundleExecutable"]) == ("Marketing Harness", "Electron")
    icon = contents / "Resources/electron.icns"
    assert icon.read_bytes() == (DESKTOP / "icon.icns").read_bytes()
    assert "harness" in (contents / "Resources/app/main.js").read_text(encoding="utf-8")


def test_mac_app_is_only_replaced_when_it_changed(desktop, tmp_path, monkeypatch) -> None:
    installed = tmp_path / "Applications" / "Marketing Harness.app"
    monkeypatch.setattr(mac_app, "INSTALLED", installed)
    built = mac_app.build(desktop)
    sign(built, "eins")
    installed.parent.mkdir()
    mac_app.install(desktop)
    (installed / "marke").touch()
    mac_app.install(desktop)
    assert (installed / "marke").exists()
    sign(built, "zwei")
    mac_app.install(desktop)
    assert not (installed / "marke").exists()
    assert [item.name for item in installed.parent.iterdir()] == [installed.name]
    mac_app.remove()
    assert not installed.exists()


@pytest.mark.skipif(places.WINDOWS or places.MAC, reason="only Linux waits for the window")
@pytest.mark.parametrize(
    ("script", "browser"), [("sys.exit(1)", True), ("sys.exit(0)", False), ("time.sleep(9)", False)]
)
def test_browser_steps_in_when_the_window_fails(tmp_path, monkeypatch, script, browser) -> None:
    electron = tmp_path / "apps/desktop/node_modules/electron/dist/electron"
    electron.parent.mkdir(parents=True)
    electron.write_text(f"#!{sys.executable}\nimport sys, time\n{script}\n")
    electron.chmod(0o755)
    opened: list[str] = []
    monkeypatch.setattr(window, "current_version", lambda: tmp_path)
    monkeypatch.setattr(window, "_FAILS_WITHIN", 1)
    monkeypatch.setattr(window.webbrowser, "open", opened.append)
    window.show("http://localhost:3000")
    assert opened == (["http://localhost:3000"] if browser else [])


@pytest.mark.skipif(places.WINDOWS or places.MAC, reason="the app menu of Linux")
def test_linux_menu_entry_stays_right_after_an_update(tmp_path, monkeypatch) -> None:
    entry = tmp_path / "marketing-harness.desktop"
    icon = tmp_path / "version/apps/web/app/icon.png"
    icon.parent.mkdir(parents=True)
    icon.touch()
    monkeypatch.setattr(linux_menu, "ENTRY", entry)
    monkeypatch.setattr(linux_menu, "HOME", tmp_path)
    monkeypatch.setattr(linux_menu, "current_version", lambda: tmp_path / "version")
    shortcuts.add_missing()
    text = entry.read_text(encoding="utf-8")
    assert f'Exec="{tmp_path / "harness"}" open' in text
    assert "/version/" not in text
    shortcuts.remove()
    assert not entry.exists()
