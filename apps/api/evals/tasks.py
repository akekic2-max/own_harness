"""Load the tasks: a goal, the checks for its result, and a good and a faulty example."""

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parent
TASKS_DIR = ROOT / "aufgaben"


@dataclass(frozen=True)
class Task:
    """One task from `aufgaben/<id>/`.

    `ergebnis` checks the delivered file and `verhalten` what the bot did on the way. `qualitaet`
    holds yes/no questions for the judge model. `fertig` says whether the goal can be completed at
    all. `fehlerhaft` names what must fail for the faulty example.
    """

    id: str
    bot: str
    prueft: str
    ziel: dict[str, str]
    datei: str
    ergebnis: list[dict[str, Any]]
    qualitaet: dict[str, str]
    fehlerhaft: dict[str, list[str]]
    verhalten: list[dict[str, Any]] = field(default_factory=list)
    antwort: str | None = None
    fertig: bool = True

    def example(self, name: str) -> str:
        """Return the text of `muster` or `fehlerhaft`."""
        return (TASKS_DIR / self.id / f"{name}.md").read_text(encoding="utf-8")


def load_tasks(only: list[str] | None = None) -> list[Task]:
    """Load all tasks, or only the named ones."""
    tasks = [
        Task(id=path.parent.name, **yaml.safe_load(path.read_text(encoding="utf-8")))
        for path in sorted(TASKS_DIR.glob("*/aufgabe.yaml"))
    ]
    unknown = set(only or ()) - {task.id for task in tasks}
    if unknown:
        msg = f"Unbekannte Aufgaben: {', '.join(sorted(unknown))}"
        raise ValueError(msg)
    return [task for task in tasks if not only or task.id in only]
