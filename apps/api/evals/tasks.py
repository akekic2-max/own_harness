"""Load the tasks: a goal, the checks for its result, and a good and a faulty example."""

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parent


@dataclass(frozen=True)
class Task:
    """One task from `aufgaben/<id>/` of a dataset.

    `ergebnis` checks the delivered file and `verhalten` what the bot did on the way. `qualitaet`
    holds yes/no questions for the judge model. `fertig` says whether the goal can be completed at
    all. `fehlerhaft` names what must fail for the faulty example. `app` connects one app and says
    which action the person approves: `key`, `aktion`, `anzahl` and `ohne`, a pattern that must not
    appear in the action.
    """

    folder: Path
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
    app: dict[str, Any] | None = None

    @property
    def id(self) -> str:
        """Return the task's name, which is its folder's name."""
        return self.folder.name

    @property
    def company(self) -> Path:
        """Return the company knowledge of the dataset this task belongs to."""
        return self.folder.parents[1] / "firma"

    def example(self, name: str) -> str:
        """Return the text of `muster` or `fehlerhaft`."""
        return (self.folder / f"{name}.md").read_text(encoding="utf-8")


# Ein Datensatz ist ein Ordner mit `firma/` und `aufgaben/`. Echtes Firmenwissen kann so außerhalb
# des Repositorys liegen.
def load_tasks(only: list[str] | None = None, dataset: Path = ROOT) -> list[Task]:
    """Load all tasks of a dataset, or only the named ones."""
    tasks = [
        Task(folder=path.parent, **yaml.safe_load(path.read_text(encoding="utf-8")))
        for path in sorted((dataset / "aufgaben").glob("*/aufgabe.yaml"))
    ]
    if not tasks:
        msg = f"Keine Aufgaben unter {dataset / 'aufgaben'}"
        raise ValueError(msg)
    unknown = set(only or ()) - {task.id for task in tasks}
    if unknown:
        msg = f"Unbekannte Aufgaben: {', '.join(sorted(unknown))}"
        raise ValueError(msg)
    return [task for task in tasks if not only or task.id in only]
