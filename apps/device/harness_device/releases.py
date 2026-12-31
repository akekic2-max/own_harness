"""Find the newest version on GitHub and download it."""

import json
import re
import shutil
import ssl
import tempfile
import urllib.request
import zipfile
from dataclasses import asdict, dataclass
from datetime import datetime
from pathlib import Path

import truststore

from harness_device.places import VERSIONS, write_json

REPO = "akekic2-max/own_harness"
# Nur das wird gebraucht. Der Rest des Projekts ist die Kopie von Deep Agents, und die App lädt
# Deep Agents als fertiges Paket.
_NEEDED = "apps/"


@dataclass(frozen=True)
class Release:
    """One state of the code."""

    version: str
    date: str


def _open(url: str):  # noqa: ANN202 - the type of urlopen has no public name
    request = urllib.request.Request(url, headers={"User-Agent": "marketing-harness"})
    context = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    return urllib.request.urlopen(request, timeout=60, context=context)


# Der Feed statt der GitHub-API: Die erlaubt nur 60 Anfragen pro Stunde für alle Geräte hinter
# demselben Internetanschluss zusammen, in einem Büro wäre das schnell aufgebraucht.
# Der Agent liest denselben Feed in apps/api/harness_api/updates.py. Er ist ein eigenes Programm.
def latest(ref: str) -> Release:
    """Return the newest version of a branch."""
    with _open(f"https://github.com/{REPO}/commits/{ref}.atom") as response:
        return newest_in(response.read().decode())


def newest_in(feed: str) -> Release:
    """Return the first commit of a GitHub feed."""
    commit = re.search(r"Grit::Commit/([0-9a-f]{40}).*?<updated>([^<]+)", feed, re.DOTALL)
    if commit is None:
        msg = "GitHub nennt gerade keine Version."
        raise OSError(msg)
    return Release(*commit.groups())


# Jede Version bekommt einen eigenen Ordner. Die laufende bleibt unberührt, bis die neue fertig ist.
def download(release: Release) -> Path:
    """Unpack a version into a new folder and return it."""
    folder = VERSIONS / datetime.now().strftime("%Y%m%d-%H%M%S")
    with tempfile.TemporaryFile() as file:
        with _open(f"https://codeload.github.com/{REPO}/zip/{release.version}") as response:
            shutil.copyfileobj(response, file)
        unpack(file, folder)
    write_json(folder / "release.json", asdict(release))
    return folder


# GitHub legt alles in einen Oberordner mit dem Namen des Projekts. Der fällt hier weg.
def unpack(file, folder: Path) -> None:  # noqa: ANN001 - any binary file
    """Unpack the needed parts of a GitHub archive."""
    with zipfile.ZipFile(file) as archive:
        for entry in archive.infolist():
            entry.filename = entry.filename.partition("/")[2]
            if entry.filename.startswith(_NEEDED):
                archive.extract(entry, folder)


def release_of(folder: Path) -> Release:
    """Return which version a folder holds."""
    return Release(**json.loads((folder / "release.json").read_text(encoding="utf-8")))
