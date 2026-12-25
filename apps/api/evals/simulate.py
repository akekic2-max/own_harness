"""Let a bot work on one task in the real app, in a fresh data folder of its own."""

import shutil
import tempfile
import time
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from functools import cache
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient

from evals.tasks import ROOT, Task
from harness_api.brand import brand_markdown_path
from harness_api.config import Settings
from harness_api.knowledge import (
    add_document,
    documents_dir,
    fachwissen_dir,
    load_index,
    rules_path,
    write_rules,
)
from harness_api.main import create_app
from harness_api.model_access import ModelRef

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
    images: list[str] = field(default_factory=list)
    goal: dict[str, Any] = field(default_factory=dict)
    error: str | None = None


# Der Richter liest denselben Text wie der Bot, auch bei PDFs.
@cache
def company_texts(company: Path) -> str:
    """Return the whole company knowledge as one text, for the judge."""
    with tempfile.TemporaryDirectory(prefix="harness-eval-") as folder:
        prepare_company(company, Path(folder))
        index = load_index(Path(folder))
        paths = [
            rules_path(Path(folder)),
            *sorted(fachwissen_dir(Path(folder)).glob("*.md")),
            *(documents_dir(Path(folder)) / entry["text"] for entry in index),
        ]
        return "\n\n".join(path.read_text(encoding="utf-8") for path in paths)


# Jeder Lauf bekommt eine eigene Kopie. Echte Bots, Ziele und Chats bleiben unberührt.
def prepare_company(company: Path, data_dir: Path) -> None:
    """Fill an empty data folder with a dataset's company knowledge."""
    write_rules(data_dir, (company / "regeln.md").read_text(encoding="utf-8"))
    target = fachwissen_dir(data_dir)
    target.mkdir(parents=True, exist_ok=True)
    for path in sorted((company / "fachwissen").glob("*.md")):
        shutil.copy(path, target / path.name)
    for path in sorted((company / "dokumente").iterdir()):
        add_document(data_dir, path.name, path.read_bytes())
    # Das Markenprofil entsteht in der App durch ein Modell. Hier zählt die gespeicherte Fassung.
    if (company / "markenprofil.md").is_file():
        shutil.copy(company / "markenprofil.md", brand_markdown_path(data_dir))


def simulate(
    task: Task,
    settings: Settings,
    model: ModelRef | None = None,
    make_app: AppFactory = create_app,
    poll_seconds: float = 1.0,
    keep: Path | None = None,
) -> Outcome:
    """Give the bot the goal, let it work like in the app and return what came out.

    Generated images and videos are copied to `keep`, because the data folder is deleted.
    """
    # Unter Windows hält SQLite die Dateien manchmal noch kurz offen.
    with tempfile.TemporaryDirectory(prefix="harness-eval-", ignore_cleanup_errors=True) as folder:
        data_dir = Path(folder)
        prepare_company(task.company, data_dir)
        keys = settings.data_dir / "providers.json"
        copied_keys = data_dir / "providers.json"
        if keys.is_file():
            shutil.copy(keys, copied_keys)
        own = replace(
            settings,
            data_dir=data_dir,
            team_file=ROOT / "team.toml",
            routines_enabled=False,
            access_code=None,
        )
        try:
            with TestClient(make_app(own)) as client:
                outcome = _work(client, data_dir, task, model, poll_seconds)
                generated = data_dir / "agents" / task.bot / "generated"
                if keep is not None and generated.is_dir():
                    shutil.copytree(generated, keep, dirs_exist_ok=True)
                return outcome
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

    workspace = data_dir / "agents" / task.bot
    path = workspace / "entwuerfe" / task.datei
    flags = client.get("/api/knowledge/flags").json()
    return Outcome(
        text=path.read_text(encoding="utf-8") if path.is_file() else None,
        completed=goal["status"] == "completed",
        questions=questions,
        flags=[f"{flag['topic']}: {flag['description']}" for flag in flags],
        images=sorted(item.name for item in workspace.glob("generated/*")),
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
