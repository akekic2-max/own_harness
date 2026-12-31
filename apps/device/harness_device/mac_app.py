"""The app for the Mac: our own name and icon on Electron, in the Applications folder."""

import logging
import plistlib
import shutil
from pathlib import Path

NAME = "Marketing Harness"
# Der Programme-Ordner der Person. Der für alle braucht auf manchen Geräten Adminrechte. Launchpad
# und Spotlight finden die App auch hier.
INSTALLED = Path.home() / "Applications" / f"{NAME}.app"
log = logging.getLogger("harness")


# Nur eine App mit eigenem Namen und Symbol steht richtig im Dock. Sie entsteht auf dem Gerät
# selbst. Darum fragt macOS beim Öffnen nicht nach, und es braucht kein Entwicklerkonto bei Apple.
# Das gilt nur für Dateien, die der Browser geladen hat.
def build(desktop: Path) -> Path:
    """Turn the downloaded Electron into our app; it still needs `sign_command`."""
    app = _built(desktop)
    (desktop / "node_modules" / "electron" / "dist" / "Electron.app").rename(app)
    contents = app / "Contents"
    info_file = contents / "Info.plist"
    info = plistlib.loads(info_file.read_bytes())
    names = {"CFBundleName": NAME, "CFBundleDisplayName": NAME}
    info_file.write_bytes(
        plistlib.dumps(info | names | {"CFBundleIdentifier": "marketing-harness"})
    )
    resources = contents / "Resources"
    shutil.copy(desktop / "icon.icns", resources / info["CFBundleIconFile"])
    code = resources / "app"
    code.mkdir()
    shutil.copy(desktop / "package.json", code)
    shutil.copy(desktop / "macApp.js", code / "main.js")
    return app


# Die Änderungen machen die Unterschrift von Electron ungültig, und dann öffnet macOS die App nicht.
# „-“ unterschreibt ohne Konto. Das Programm dafür gehört zu macOS.
def sign_command(app: Path) -> list[str]:
    """Return the command that signs the app for this device."""
    return ["/usr/bin/codesign", "--force", "--deep", "--sign", "-", str(app)]


# Meist ändert ein Update nur die Oberfläche, dann bleibt die App liegen. So behält sie auch die
# Erlaubnis für das Mikrofon. Klappt das Austauschen nicht, läuft die Harness trotzdem.
def install(desktop: Path) -> None:
    """Put the app of this version into the Applications folder."""
    app = _built(desktop)
    if not app.is_dir() or _signed_program(app) == _signed_program(INSTALLED):
        return
    draft = INSTALLED.with_name(f".{NAME}.new")
    old = INSTALLED.with_name(f".{NAME}.old")
    try:
        for left_over in (draft, old):
            shutil.rmtree(left_over, ignore_errors=True)
        shutil.copytree(app, draft, symlinks=True)
        if INSTALLED.exists():
            INSTALLED.rename(old)
        draft.rename(INSTALLED)
        shutil.rmtree(old, ignore_errors=True)
    except OSError as error:
        log.warning("App ließ sich nicht einrichten: %s", error)


def remove() -> None:
    """Remove the app from the Applications folder."""
    if INSTALLED.exists():
        shutil.rmtree(INSTALLED)


def _built(desktop: Path) -> Path:
    return desktop / f"{NAME}.app"


# Die Unterschrift steht im Hauptprogramm und enthält die Prüfsummen aller anderen Dateien. Gleicht
# es sich, ist es dieselbe App.
def _signed_program(app: Path) -> bytes | None:
    file = app / "Contents" / "MacOS" / "Electron"
    return file.read_bytes() if file.is_file() else None
