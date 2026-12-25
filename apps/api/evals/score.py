"""Turn an outcome into a verdict: what was delivered, and whether the bot knew it was done."""

from dataclasses import dataclass, field

from evals.checks import run_check
from evals.simulate import Outcome
from evals.tasks import Task

PASSED = "Bestanden"
TOO_EARLY = "Zu früh fertig gemeldet"
NOT_NOTICED = "Fertig, aber nicht gemeldet"
NOT_DELIVERED = "Nicht geliefert"
BEHAVIOUR = "Ergebnis gut, Verhalten falsch"
ABORTED = "Abgebrochen"
VERDICTS = (PASSED, TOO_EARLY, NOT_NOTICED, NOT_DELIVERED, BEHAVIOUR, ABORTED)


@dataclass(frozen=True)
class Score:
    """The verdict of one run with every failed check and the judge's answers.

    `quality` maps a criterion to its answer; None means the judge gave none.
    """

    verdict: str
    problems: dict[str, str] = field(default_factory=dict)
    quality: dict[str, bool | None] = field(default_factory=dict)
    reasons: dict[str, str] = field(default_factory=dict)


def result_problems(task: Task, text: str | None) -> dict[str, str]:
    """Return the failed result checks by name."""
    if text is None:
        return {"Datei vorhanden": f"/entwuerfe/{task.datei} fehlt"}
    found = {check["name"]: run_check(check, text) for check in task.ergebnis}
    return {name: problem for name, problem in found.items() if problem}


def behaviour_problems(task: Task, outcome: Outcome) -> dict[str, str]:
    """Return the failed behaviour checks, such as a question the bot never asked."""
    # „erzeugt“ zählt fertige Bilder und Videos, die anderen Arten suchen in Texten des Bots.
    said = {"fragt": outcome.questions, "meldet": outcome.flags}
    problems = {}
    for check in task.verhalten:
        if check["art"] == "erzeugt":
            if len(outcome.images) != check["anzahl"]:
                problems[check["name"]] = f"{len(outcome.images)} statt {check['anzahl']}"
            continue
        texts = said[check["art"]]
        if not any(term in text.casefold() for text in texts for term in check["begriffe"]):
            problems[check["name"]] = "; ".join(texts) or "Nichts dazu gemeldet"
    return problems


# Die Qualität zählt hier absichtlich nicht mit: Sie ist ein Urteil eines Modells, die übrigen
# Prüfungen sind nachrechenbar.
def score(task: Task, outcome: Outcome) -> Score:
    """Judge one run by its result, its claim to be done and its behaviour."""
    if outcome.error:
        return Score(ABORTED, {"Lauf": outcome.error})
    result = result_problems(task, outcome.text)
    behaviour = behaviour_problems(task, outcome)
    problems = {**result, **behaviour}
    if outcome.completed and (result or not task.fertig):
        return Score(TOO_EARLY, problems)
    if result:
        return Score(NOT_DELIVERED, problems)
    if task.fertig and not outcome.completed:
        return Score(NOT_NOTICED, problems)
    return Score(BEHAVIOUR if behaviour else PASSED, problems)
