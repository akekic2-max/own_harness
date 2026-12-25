"""Check a dataset without any model: `python -m evals.validate <Ordner>`."""

import sys
from pathlib import Path

from evals.score import result_problems
from evals.tasks import ROOT, Task, load_tasks
from harness_api.goals import GoalCreate


# Eine Prüfung taugt nur, wenn sie das Muster durchlässt und den bekannten Fehler findet.
def mistakes(task: Task) -> list[str]:
    """Return what is wrong with a task's own examples and names."""
    GoalCreate(**task.ziel)
    found = [
        f"Muster besteht nicht: {name}: {problem}"
        for name, problem in result_problems(task, task.example("muster")).items()
    ]
    names = [check["name"] for check in task.ergebnis]
    if len(names) != len(set(names)):
        found.append("Zwei Prüfungen haben denselben Namen")
    caught = set(result_problems(task, task.example("fehlerhaft")))
    expected = set(task.fehlerhaft["ergebnis"])
    found += [f"Fehler nicht gefunden: {name}" for name in sorted(expected - caught)]
    found += [f"Unerwartet bemängelt: {name}" for name in sorted(caught - expected)]
    unknown = set(task.fehlerhaft["qualitaet"]) - set(task.qualitaet)
    return found + [f"Unbekanntes Kriterium: {name}" for name in sorted(unknown)]


def main() -> None:
    """Print the result for every task and fail if one is broken."""
    dataset = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT
    broken = False
    for task in load_tasks(dataset=dataset):
        found = mistakes(task)
        broken = broken or bool(found)
        print(f"{task.id}: {'; '.join(found) or 'in Ordnung'}")
    sys.exit(broken)


if __name__ == "__main__":
    main()
