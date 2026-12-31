"""Click through a real installation: look for an update, run it, survive a crash, stop and start.

Runs after the install command (see .github/workflows/installation.yml). Give it the address of the
agent and, for a server, the access code.
"""

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import live_window

HOME = Path.home() / ".marketing-harness-app"
LIMIT = 15 * 60


def ask(url: str, code: str = "", method: str = "GET") -> bytes:
    """Send one request like the interface does."""
    headers = {"Authorization": f"Bearer {code}"} if code else {}
    request = urllib.request.Request(url, headers=headers, method=method)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(request, timeout=15) as response:
        return response.read()


def wait_for(what: str, check) -> None:  # noqa: ANN001
    """Repeat until the check is true; errors count as „not yet“."""
    end = time.monotonic() + LIMIT
    while time.monotonic() < end:
        try:
            if check():
                print(f"ok: {what}", flush=True)
                return
        except OSError:
            pass
        time.sleep(1)
    sys.exit(f"FEHLER: {what}")


# Das Gerät hat gerade den neuesten Stand installiert. Damit es etwas zu aktualisieren gibt, trägt
# der Test eine ältere Version als installiert ein. Alles danach ist echt.
def pretend_old(status: Path) -> None:
    """Make the installed version look old."""
    value = json.loads(status.read_text(encoding="utf-8")) | {"version": "alt"}
    status.write_text(json.dumps(value), encoding="utf-8")


def check_update(api: str, code: str, status: Path) -> None:
    """Press the button and watch until the new version runs."""
    pretend_old(status)
    before = json.loads(ask(f"{api}/api/update", code))
    if not before["available"]:
        sys.exit(f"FEHLER: Update nicht erkannt: {before}")
    ask(f"{api}/api/update", code, "PUT")
    phases: list[str] = []

    def done() -> bool:
        now = json.loads(ask(f"{api}/api/update", code))
        if not phases or phases[-1] != now["phase"]:
            phases.append(now["phase"])
        if now["error"]:
            sys.exit(f"FEHLER: {now}")
        return now["phase"] == "idle" and now["version"] != "alt"

    wait_for("Update über den Knopf", done)
    print(f"    Ablauf: {phases}")


def control(command: str) -> None:
    """Run the small control command a person would use."""
    name = "harness.cmd" if os.name == "nt" else "harness"
    subprocess.run([str(HOME / name), command], check=True)


def answers(url: str) -> bool:
    """Whether someone answers at this address."""
    try:
        return bool(ask(url))
    except OSError:
        return False


def kill_agent() -> None:
    """End the agent the hard way, like a crash."""
    if os.name == "nt":
        subprocess.run(["taskkill", "/F", "/IM", "harness-api.exe"], check=True)
    else:
        subprocess.run(["pkill", "-9", "-f", "bin/harness-api"], check=True)


# Der Wächter ist das einzige Programm, dessen Befehl mit „harness_device run“ endet.
def kill_keeper() -> None:
    """End only the keeper; agent and interface go on without it."""
    if os.name == "nt":
        find = "CommandLine like '%harness_device run%' and Name like 'python%'"
        end = "| % { Stop-Process $_.ProcessId -Force }"
        script = f'Get-CimInstance Win32_Process -Filter "{find}" {end}'
        subprocess.run(["powershell", "-Command", script], check=False)
    else:
        subprocess.run(["pkill", "-9", "-f", "harness_device run$"], check=True)


def icons() -> list[Path]:
    """Return where the app's icons belong: Start menu and desktop."""
    start_menu = Path.home() / "AppData/Roaming/Microsoft/Windows/Start Menu/Programs"
    return [folder / "Marketing Harness.lnk" for folder in (start_menu, Path.home() / "Desktop")]


# Ein Klick auf das Symbol im Startmenü. Die Harness ist dabei beendet und muss von selbst starten.
# Das Symbol stammt von der Installation und muss die Updates seitdem überstanden haben.
def check_window(web: str) -> None:
    """Open the app like a person and look for its own window."""
    links = icons()
    if missing := [str(link) for link in links if not link.is_file()]:
        sys.exit(f"FEHLER: Symbol fehlt: {missing}")
    os.startfile(links[0])
    wait_for("Eigenes Fenster über das Startmenü", lambda: window_shown(web))


# Seit der Installation ist das Fenster offen. Nach jedem Update muss es sich von selbst schließen
# und mit der neuen Version wieder öffnen.
def check_window_restarted(old: str) -> None:
    """Expect the open window to have changed from an old version to the installed one."""
    new = (HOME / "current").read_text()

    def changed() -> bool:
        return window_shown(f"{new}\\apps\\desktop") and not window_shown(f"{old}\\apps\\desktop")

    wait_for("Fenster startet nach dem Update neu", changed)


# Am Befehl erkennt man, aus welchem Versionsordner das Fenster stammt. Den Titel nennt Windows
# nur getrennt davon.
def window_shown(command_part: str) -> bool:
    """Whether the app has a visible window and this text is part of its command."""
    script = (
        "Get-Process electron -ErrorAction SilentlyContinue | "
        "Where-Object MainWindowTitle | ForEach-Object MainWindowTitle; "
        "Get-CimInstance Win32_Process -Filter \"Name='electron.exe'\" | ForEach-Object CommandLine"
    )
    found = subprocess.run(
        ["powershell", "-Command", script], capture_output=True, text=True, errors="replace"
    ).stdout
    return command_part in found and "Marketing Harness" in found.splitlines()


# Windows führt beim Anmelden genau diesen Eintrag aus.
def check_autostart(web: str) -> None:
    """Start the harness the way Windows does at sign-in."""
    import winreg

    run = r"Software\Microsoft\Windows\CurrentVersion\Run"
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, run) as key:
        command = winreg.QueryValueEx(key, "marketing-harness")[0]
    control("stop")
    subprocess.Popen(command)
    wait_for("Autostart nach mehreren Updates", lambda: b"<html" in ask(web))


def check_device(api: str, web: str) -> None:
    """Check everything on a person's own device."""
    wait_for("Oberfläche antwortet", lambda: b"<html" in ask(web))
    if os.name != "nt":
        wait_for("Eigenes Fenster nach der Installation", live_window.shown)
    if live_window.MAC:
        live_window.check_signature()
        live_window.pretend_old_app()
    # Dreimal ohne Neustart: Beim dritten Mal fehlte dem Wächter früher sein eigenes Node.js.
    for _ in range(3):
        before = (HOME / "current").read_text()
        window = None if os.name == "nt" else live_window.shown()
        check_update(api, "", HOME / "update-status.json")
        if (HOME / "current").read_text() == before:
            sys.exit("FEHLER: Es läuft noch der alte Ordner")
        if os.name == "nt":
            check_window_restarted(before)
        else:
            wait_for(
                "Fenster startet nach dem Update neu",
                lambda old=window: live_window.shown() not in (None, old),
            )
    if live_window.MAC:
        wait_for("Update tauscht die Mac-App aus", live_window.app_replaced)
        live_window.check_signature()
    if not list((HOME / "backups").glob("*.tar.gz")):
        sys.exit("FEHLER: keine Sicherung")
    kill_agent()
    time.sleep(2)
    wait_for("Agent startet nach einem Absturz neu", lambda: answers(f"{api}/api/health"))
    control("stop")
    if answers(web) or answers(f"{api}/api/health"):
        sys.exit("FEHLER: läuft nach dem Beenden weiter")
    if os.name == "nt":
        check_window(web)
        check_autostart(web)
    else:
        wait_for("Fenster ist mit beendet", lambda: not live_window.shown())
        live_window.click()
        wait_for("Eigenes Fenster über das Symbol", live_window.shown)
    wait_for("Start nach dem Beenden", lambda: b"<html" in ask(web))
    kill_keeper()
    time.sleep(2)
    if not answers(web):
        sys.exit("FEHLER: Die Oberfläche läuft ohne Wächter nicht weiter")
    before = (HOME / "current").read_text()
    control("install")
    if (HOME / "current").read_text() == before or not answers(web):
        sys.exit("FEHLER: Der Installationsbefehl repariert nicht")
    print("ok: Reparieren ohne Wächter", flush=True)
    control("uninstall")
    if any(link.exists() for link in (icons() if os.name == "nt" else [live_window.icon()])):
        sys.exit("FEHLER: Ein Symbol bleibt nach dem Entfernen liegen")


def main() -> None:
    """Read the arguments and run the matching check."""
    parser = argparse.ArgumentParser()
    parser.add_argument("--api", default="http://localhost:8000")
    parser.add_argument("--web", default="http://localhost:3000")
    parser.add_argument("--code", default="", help="nur für einen Server")
    args = parser.parse_args()
    if args.code:
        status = Path("/var/lib/marketing-harness-update/status.json")
        check_update(args.api, args.code, status)
    else:
        check_device(args.api, args.web)


if __name__ == "__main__":
    main()
