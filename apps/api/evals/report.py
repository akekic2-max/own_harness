"""Summarise many runs in one readable Markdown report."""

from collections import Counter

from evals.score import ABORTED, NOT_NOTICED, PASSED, TOO_EARLY, VERDICTS, Score
from evals.tasks import Task


# Anteil mit Prozent. Ohne Läufe gibt es nichts zu teilen.
def _share(part: int, whole: int) -> str:
    return f"{part} von {whole} ({100 * part / whole:.0f} %)" if whole else "keine Daten"


def report(tasks: list[Task], scores: dict[str, list[Score]], model: str, judge: str | None) -> str:
    """Return the report for all tasks and their runs."""
    runs = [entry for task in tasks for entry in scores[task.id]]
    verdicts = Counter(entry.verdict for entry in runs)
    reliable = sum(all(run.verdict == PASSED for run in scores[task.id]) for task in tasks)
    finished = len(runs) - verdicts[ABORTED]
    wrong_claims = verdicts[TOO_EARLY] + verdicts[NOT_NOTICED]
    lines = [
        "# Wie gut arbeiten die Bots?",
        "",
        f"Modell: {model}. Qualität beurteilt von: {judge or 'niemandem'}.",
        "",
        f"- **Läufe bestanden:** {_share(verdicts[PASSED], len(runs))}",
        f"- **Aufgaben in jedem Lauf bestanden:** {_share(reliable, len(tasks))}",
        "- **Fertig richtig eingeschätzt (ohne Abbrüche):** "
        f"{_share(finished - wrong_claims, finished)}",
        "",
        "| Aufgabe | Bestanden | Qualität | Was sonst passiert ist |",
        "|---|---|---|---|",
    ]
    lines += [_row(task, scores[task.id]) for task in tasks]
    for task in tasks:
        lines += _details(task, scores[task.id])
    return "\n".join(lines) + "\n"


# Zahlen allein zeigen nicht, wie nah ein Text am Muster ist. Dafür stehen beide untereinander.
def comparison(task: Task, runs: list[tuple[str | None, Score]]) -> str:
    """Return the good example followed by what the bot delivered in every run."""
    parts = [f"# {task.ziel['title']}", "## Muster", _quoted(task.example("muster"))]
    for number, (text, result) in enumerate(runs, start=1):
        parts.append(f"## Lauf {number}: {result.verdict}")
        parts += [f"- {name}: {problem}" for name, problem in result.problems.items()]
        parts.append(_quoted(text) if text is not None else "Keine Datei geliefert.")
    return "\n\n".join(parts) + "\n"


def _quoted(text: str) -> str:
    """Return text as a Markdown quote, so its headings stay apart from the comparison's."""
    return "\n".join(f"> {line}".rstrip() for line in text.strip().splitlines())


# Eine Aufgabe im Bericht: wie oft bestanden, wie gut und woran die übrigen Läufe scheiterten.
def _row(task: Task, runs: list[Score]) -> str:
    counts = Counter(run.verdict for run in runs)
    others = [f"{counts[v]}x {v}" for v in VERDICTS if v != PASSED and counts[v]]
    answers = [met for run in runs for met in run.quality.values() if met is not None]
    quality = f"{100 * sum(answers) / len(answers):.0f} %" if answers else "nicht beurteilt"
    passed = f"{counts[PASSED]} von {len(runs)}"
    return f"| {task.ziel['title']} | {passed} | {quality} | {', '.join(others) or 'nichts'} |"


def _details(task: Task, runs: list[Score]) -> list[str]:
    """List every failed check and unmet criterion with how often and one example."""
    failed: dict[str, list[str]] = {}
    for run in runs:
        for name, problem in run.problems.items():
            failed.setdefault(name, []).append(problem)
        for name, met in run.quality.items():
            if met is not True:
                question = f"Qualität: {task.qualitaet[name]}"
                failed.setdefault(question, []).append(run.reasons.get(name, ""))
    if not failed:
        return []
    ranked = sorted(failed.items(), key=lambda item: -len(item[1]))
    lines = [f"- {name} ({len(found)}x), zum Beispiel: {found[0]}" for name, found in ranked]
    return ["", f"## {task.ziel['title']}", "", f"Prüft: {task.prueft}", "", *lines]
