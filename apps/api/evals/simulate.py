"""Let a bot work on one task in the real app, in a fresh data folder of its own."""

import shutil
import tempfile
import time
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient

from evals.tasks import ROOT, Task
from harness_api.config import Settings
from harness_api.knowledge import add_document, fachwissen_dir, write_rules
from harness_api.main import create_app
from harness_api.model_access import ModelRef

COMPANY = ROOT / "firma"
MAX_RUNS = 3
TIMEOUT_SECONDS = 1200.0
AppFactory = Callable[[Settings], FastAPI]


@dataclass(frozen=True)
class Outcome:
    """What the bot left behind: its file, the goal's status and what it reported."""

    text: str | None
    completed: bool
    questions: list[str] = field(default_factory=list)
    flags: list[str] = field(default_factory=list)
    goal: dict[str, Any] = field(default_factory=dict)
    error: str | None = None


def company_texts() -> str:
    """Return the whole company knowledge as one text, for the judge."""
    paths = [COMPANY / "regeln.md", *sorted(COMPANY.glob("*/*.md"))]
    return "\n\n".join(path.read_text(encoding="utf-8") for path in paths)


# Die Firma ist erfunden. Nur so steht vorher fest, welche Angaben richtig sind, und echte Bots,
# Ziele und Chats bleiben unberührt.
def prepare_company(data_dir: Path) -> None:
    """Fill an empty data folder with the test company's knowledge."""
    write_rules(data_dir, (COMPANY / "regeln.md").read_text(encoding="utf-8"))
    target = fachwissen_dir(data_dir)
    target.mkdir(parents=True, exist_ok=True)
    for path in sorted((COMPANY / "fachwissen").glob("*.md")):
        shutil.copy(path, target / path.name)
    for path in sorted((COMPANY / "dokumente").glob("*.md")):
        add_document(data_dir, path.name, path.read_bytes())


def simulate(
    task: Task,
    settings: Settings,
    model: ModelRef | None = None,
    make_app: AppFactory = create_app,
    poll_seconds: float = 1.0,
) -> Outcome:
    """Give the bot the goal, let it work like in the app and return what came out."""
    # Unter Windows hält SQLite die Dateien manchmal noch kurz offen.
    with tempfile.TemporaryDirectory(prefix="harness-eval-", ignore_cleanup_errors=True) as folder:
        data_dir = Path(folder)
        prepare_company(data_dir)
        keys = settings.data_dir / "providers.json"
        copied_keys = data_dir / "providers.json"
        if keys.is_file():
            shutil.copy(keys, copied_keys)
        own = replace(
            settings,
            data_dir=data_dir,
            team_file=COMPANY / "team.toml",
            routines_enabled=False,
            access_code=None,
        )
        try:
            with TestClient(make_app(own)) as client:
                return _work(client, data_dir, task, model, poll_seconds)
        finally:
            copied_keys.unlink(missing_ok=True)


def _work(
    client: TestClient, data_dir: Path, task: Task, model: ModelRef | None, poll_seconds: float
) -> Outcome:
    """Run the goal until it is completed, waits for the person or used up its runs."""
    base = f"/api/agents/{task.bot}"
    if model is not None:
        choice = {"provider": model.provider, "model": model.model}
        client.put(f"{base}/model", json=choice).raise_for_status()
    created = client.post(f"{base}/goals", json=task.ziel)
    created.raise_for_status()
    goal_url = f"{base}/goals/{created.json()['slug']}"

    # Die Antwort der Person steht in der Aufgabe und kommt genau einmal, auf die erste Frage.
    answer = task.antwort
    questions: list[str] = []
    client.post(f"{goal_url}/run").raise_for_status()
    for run in range(1, MAX_RUNS + 1):
        goal = _wait(client, f"{base}/goals", poll_seconds)
        if goal["waiting"]:
            questions.append(goal["last_update"]["needs_user"])
        if goal["run_error"] or goal["status"] != "active" or run == MAX_RUNS:
            break
        if not goal["waiting"]:
            client.post(f"{goal_url}/run").raise_for_status()
        elif answer:
            client.post(f"{goal_url}/answer", json={"answer": answer}).raise_for_status()
            answer = None
        else:
            break

    path = data_dir / "agents" / task.bot / "entwuerfe" / task.datei
    flags = client.get("/api/knowledge/flags").json()
    return Outcome(
        text=path.read_text(encoding="utf-8") if path.is_file() else None,
        completed=goal["status"] == "completed",
        questions=questions,
        flags=[f"{flag['topic']}: {flag['description']}" for flag in flags],
        goal=goal,
        error=goal["run_error"],
    )


def _wait(client: TestClient, url: str, poll_seconds: float) -> dict[str, Any]:
    """Wait until the bot stops working and return the goal."""
    deadline = time.monotonic() + TIMEOUT_SECONDS
    while time.monotonic() < deadline:
        goal = client.get(url).json()[0]
        if not goal["working"]:
            return goal
        time.sleep(poll_seconds)
    msg = f"Der Bot war nach {TIMEOUT_SECONDS / 60:.0f} Minuten nicht fertig."
    raise TimeoutError(msg)
