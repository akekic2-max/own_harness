"""Command line: `python -m probe` starts the harness with an invented team to try it out."""

import argparse
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import time
from dataclasses import replace
from pathlib import Path

import uvicorn

from evals.simulate import prepare_company
from evals.tasks import ROOT as EVALS
from harness_api.chat_models import default_model
from harness_api.config import API_ROOT, Settings, load_settings
from harness_api.main import create_app
from harness_api.model_access import PLANS, ModelAccess, write_private
from probe.seed import ADMIN, MAIL_APP, seed

FOLDER = Path.home() / ".marketing-harness-probe"
WEB = API_ROOT.parent / "web"
# Eigene Ports, damit die echte Harness daneben weiterlaufen kann.
API_PORT, WEB_PORT, MAIL_PORT = 8020, 3020, 8021
API_URL = f"http://127.0.0.1:{API_PORT}"


def main() -> None:
    """Start the agent, the mail app and the interface until Ctrl+C."""
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(prog="python -m probe", description=__doc__)
    parser.add_argument("--neu", action="store_true", help="Probierfassung von vorn beginnen")
    if parser.parse_args().neu:
        shutil.rmtree(FOLDER, ignore_errors=True)
    _check_ports()
    programs = []
    server = None
    try:
        settings = _prepare(load_settings())
        # Diese App tut nur so, als würde sie E-Mails verschicken. Eine Freigabe braucht sie doch.
        mail_app = WEB / "tests" / "support" / "mail_app.py"
        command = [sys.executable, str(mail_app), str(MAIL_PORT)]
        # Ihre Meldungen helfen beim Ausprobieren nicht und würden die Codes verdecken.
        quiet = subprocess.DEVNULL
        programs.append(subprocess.Popen(command, stdout=quiet, stderr=quiet))
        _wait_for(MAIL_PORT)
        server = _start_agent(settings)
        codes = _codes(settings)
        programs.append(_start_web())
        _wait_for(WEB_PORT)
        _explain(codes)
        programs[-1].wait()
    except KeyboardInterrupt:
        print("\nProbierfassung beendet. Mit demselben Befehl geht es weiter.")
    finally:
        for program in programs:
            program.terminate()
        if server:
            server.should_exit = True


# Sonst würde das Team in ein fremdes Programm angelegt, das zufällig auf dem Port antwortet.
def _check_ports() -> None:
    """Stop with a clear message when a port is taken."""
    for port in (API_PORT, WEB_PORT, MAIL_PORT):
        if _is_open(port):
            sys.exit(f"Port {port} ist belegt. Läuft die Probierfassung schon?")


def _is_open(port: int) -> bool:
    """Return whether a program answers on this port."""
    with socket.socket() as probe:
        return probe.connect_ex(("127.0.0.1", port)) == 0


# Übernommen wird nur der Schlüssel für die KI. Bots, Chats, Ziele und Apps bleiben, wo sie sind.
def _prepare(real: Settings) -> Settings:
    """Return settings with their own data folder, filled with the invented company."""
    new = not FOLDER.exists()
    FOLDER.mkdir(mode=0o700, exist_ok=True)
    keys = real.data_dir / "providers.json"
    if keys.is_file():
        write_private(FOLDER / "providers.json", keys.read_text(encoding="utf-8"))
    settings = replace(
        real,
        data_dir=FOLDER,
        team_file=Path(__file__).with_name("team.toml"),
        catalog_file=_catalog(),
        # Jede Person bekommt eine eigene Adresse (anna.localhost …). Ohne Code kommt keine hinein,
        # und erreichbar ist der Agent nur auf diesem Gerät.
        web_origin="*",
        access_code=_admin_code(),
        admin_name=ADMIN,
    )
    chosen = default_model(settings, settings.agent_model).provider
    if chosen in PLANS or not ModelAccess(settings).key(chosen):
        sys.exit(
            "Die Probierfassung braucht ein Standardmodell mit API-Schlüssel. Trag beides in "
            "deiner Harness unter Einstellungen, Modelle ein. Ein Abo gilt nur für eine Person "
            "allein und geht deshalb mit dem erfundenen Team nicht."
        )
    if new:
        prepare_company(EVALS / "firma", FOLDER)
    return settings


def _catalog() -> Path:
    """Write the app catalog with the pretended mail app as its only app."""
    url = f"http://127.0.0.1:{MAIL_PORT}"
    app = {
        "key": MAIL_APP,
        "name": "Testpost",
        "description": "Tut nur so, als würde sie E-Mails verschicken.",
        "url": f"{url}/mcp",
        "domain": "localhost",
        "key_page": f"{url}/keys",
        "key_check": "check_key",
    }
    path = FOLDER / "catalog.json"
    path.write_text(json.dumps({"apps": [app]}, ensure_ascii=False), encoding="utf-8")
    return path


def _admin_code() -> str:
    """Return the admin's access code, the same one on every start."""
    path = FOLDER / "admin-code.txt"
    if not path.is_file():
        write_private(path, secrets.token_urlsafe(12))
    return path.read_text(encoding="utf-8")


# Der Server kennt von den Codes nur Prüfsummen. Damit sie beim nächsten Start wieder dastehen,
# merkt sich die Probierfassung sie selbst. Fehlt die Datei, ist das Team noch nicht angelegt.
def _codes(settings: Settings) -> dict[str, str]:
    """Create the team on the first start and return everyone's access code."""
    path = FOLDER / "codes.json"
    if not path.is_file():
        write_private(path, json.dumps(seed(API_URL, settings.access_code or "")))
    return json.loads(path.read_text(encoding="utf-8"))


def _start_agent(settings: Settings) -> uvicorn.Server:
    """Run the real app in the background."""
    config = uvicorn.Config(
        create_app(settings), host="127.0.0.1", port=API_PORT, log_level="warning"
    )
    server = uvicorn.Server(config)
    threading.Thread(target=server.run, daemon=True).start()
    _wait_for(API_PORT)
    return server


def _start_web() -> subprocess.Popen:
    """Start the interface; the first time its packages are installed."""
    npm, node = shutil.which("npm"), shutil.which("node")
    if not npm or not node:
        sys.exit("Für die Oberfläche fehlt Node.js 20 oder neuer.")
    if not (WEB / "node_modules").is_dir():
        print("Oberfläche wird eingerichtet, das dauert ein paar Minuten …")
        subprocess.run([npm, "ci"], cwd=WEB, check=True)
    # Ohne diese Adresse würde die Oberfläche auf Port 8000 suchen, also bei der echten Harness.
    env = {**os.environ, "NEXT_PUBLIC_API_URL": API_URL}
    next_js = WEB / "node_modules" / "next" / "dist" / "bin" / "next"
    return subprocess.Popen(
        [node, str(next_js), "dev", "--port", str(WEB_PORT)],
        cwd=WEB,
        env=env,
        stdout=subprocess.DEVNULL,
    )


def _wait_for(port: int, seconds: float = 60) -> None:
    """Wait until a program answers on this port."""
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if _is_open(port):
            return
        time.sleep(0.2)
    sys.exit(f"Auf Port {port} startet nichts. Steht oben eine Fehlermeldung?")


# Die Codes stehen nur hier, damit sie in keinem Protokoll landen.
def _explain(codes: dict[str, str]) -> None:
    """Show how to open the app as each person."""
    print("\nDie Probierfassung läuft. Öffne jede Person in einem eigenen Tab, wähle")
    print(f"„Auf einem Server“ und gib die Adresse {API_URL} und den Code ein:\n")
    for name, code in codes.items():
        print(f"  {name:<6} http://{name.lower()}.localhost:{WEB_PORT}   Code: {code}")
    print("\nBen hat schon ein Ziel vorgeschlagen. Anna startet es unter „Ziele“.")
    print("Beenden mit Strg+C, von vorn beginnen mit „--neu“.\n")


if __name__ == "__main__":
    main()
