"""The two programs of the harness: the agent and its interface."""

import json
import os
import signal
import socket
import subprocess
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from pathlib import Path

from harness_device.node import NODE, with_node
from harness_device.places import LOGS, WINDOWS, script
from harness_device.settings import api_url, app_environment, read, web_url

_START_LIMIT = 120
_MAX_LOG = 5_000_000


class Service:
    """One program that runs in the background and writes a log."""

    def __init__(self, name: str, command: list[str], folder: Path) -> None:
        """Start it."""
        self.name, self.command, self.folder = name, command, folder
        self.start()

    def start(self) -> None:
        """Start the program, also again after a crash."""
        LOGS.mkdir(parents=True, exist_ok=True)
        path = LOGS / f"{self.name}.log"
        fresh = path.is_file() and path.stat().st_size > _MAX_LOG
        # Ohne eigenes Fenster (Windows) und als eigene Gruppe, damit auch Unterprozesse mit enden.
        how = (
            {"creationflags": subprocess.CREATE_NO_WINDOW}
            if WINDOWS
            else {"start_new_session": True}
        )
        with path.open("wb" if fresh else "ab") as log:
            self.process = subprocess.Popen(
                self.command,
                cwd=self.folder,
                env=with_node(app_environment()),
                stdin=subprocess.DEVNULL,
                stdout=log,
                stderr=log,
                **how,
            )

    def running(self) -> bool:
        """Whether the program still runs."""
        return self.process.poll() is None

    # Auch Unterprozesse sollen enden. Windows kann das nur sofort, Mac und Linux lassen dem
    # Programm erst Zeit, sauber aufzuhören.
    def stop(self) -> None:
        """End the program and everything it started."""
        if WINDOWS:
            subprocess.run(
                ["taskkill", "/T", "/F", "/PID", str(self.process.pid)],
                capture_output=True,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
            self.process.wait()
            return
        self._signal(signal.SIGTERM)
        try:
            self.process.wait(20)
        except subprocess.TimeoutExpired:
            self._signal(signal.SIGKILL)
            self.process.wait()

    def _signal(self, number: int) -> None:
        try:
            os.killpg(self.process.pid, number)
        except ProcessLookupError:
            pass


# Beide sind nur auf diesem Gerät erreichbar, nicht aus dem Netzwerk.
def start_all(folder: Path) -> list[Service]:
    """Start agent and interface of a version."""
    api, web = folder / "apps" / "api", folder / "apps" / "web"
    port = read()["HARNESS_WEB_PORT"]
    next_start = [str(NODE), "node_modules/next/dist/bin/next", "start"]
    agent = Service("agent", [str(script(api / ".venv", "harness-api"))], api)
    # Sonst liefe der Agent ohne Aufsicht weiter und hielte seinen Port besetzt.
    try:
        return [agent, Service("web", [*next_start, "-H", "127.0.0.1", "-p", port], web)]
    except OSError:
        agent.stop()
        raise


def ready(alive: Callable[[], bool]) -> bool:
    """Wait until both programs answer; False when they end or it takes too long."""
    end = time.monotonic() + _START_LIMIT
    while time.monotonic() < end and alive():
        if answering():
            return True
        time.sleep(1)
    return False


def answering() -> bool:
    """Whether agent and interface answer right now."""
    values = read()
    return all(_get(url) is not None for url in (f"{api_url(values)}/api/health", web_url(values)))


def working() -> bool:
    """Whether a bot is in the middle of something."""
    answer = _get(f"{api_url(read())}/api/health")
    return answer is not None and json.loads(answer).get("busy", False)


def used_ports() -> list[str]:
    """Return which of our ports a program already listens on."""
    values = read()
    return [values[key] for key in ("HARNESS_PORT", "HARNESS_WEB_PORT") if _used(values[key])]


def _used(port: str) -> bool:
    try:
        socket.create_connection(("localhost", int(port)), timeout=2).close()
    except OSError:
        return False
    return True


# Anfragen an das eigene Gerät dürfen nie über einen Firmen-Proxy laufen.
def _get(url: str) -> bytes | None:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(url, timeout=5) as response:
            return response.read()
    except (OSError, urllib.error.URLError):
        return None
