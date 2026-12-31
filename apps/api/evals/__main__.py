"""Command line: `python -m evals` runs the tasks, `--richter-pruefen` tests the judge."""

import argparse
import json
import logging
import sys
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, replace
from datetime import datetime
from pathlib import Path

from langchain_core.language_models.chat_models import BaseChatModel

from evals.judge import judge
from evals.report import comparison, report
from evals.score import Score, score
from evals.simulate import Outcome, simulate
from evals.tasks import ROOT, Task, load_tasks
from harness_api.chat_models import chat_model, default_model, helper_model, is_connected
from harness_api.config import Settings, load_settings
from harness_api.model_access import ModelRef

logger = logging.getLogger("evals")


def model_ref(value: str) -> ModelRef:
    """Read `anbieter:modell` from the command line."""
    provider, _, model = value.partition(":")
    if not provider or not model:
        msg = "Bitte als anbieter:modell angeben, zum Beispiel opencode:glm-5.3-flash"
        raise argparse.ArgumentTypeError(msg)
    return ModelRef(provider, model)


def _arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="python -m evals", description=__doc__)
    parser.add_argument(
        "--datensatz", type=Path, default=ROOT, help="Ordner mit firma/ und aufgaben/"
    )
    parser.add_argument("--laeufe", type=int, default=5, help="Läufe je Aufgabe")
    parser.add_argument("--aufgabe", action="append", help="nur diese Aufgabe, mehrfach möglich")
    parser.add_argument("--modell", type=model_ref, help="Modell der Bots als anbieter:modell")
    parser.add_argument("--richter", type=model_ref, help="Modell für die Qualität")
    parser.add_argument("--ohne-richter", action="store_true", help="Qualität nicht beurteilen")
    parser.add_argument("--richter-pruefen", action="store_true", help="nur den Richter testen")
    parser.add_argument("--parallel", type=int, default=3, help="gleichzeitige Läufe")
    return parser.parse_args()


# Ein einzelner Absturz darf die übrigen Läufe nicht verlieren.
def run_once(
    task: Task,
    settings: Settings,
    model: ModelRef,
    judge_model: BaseChatModel | None,
    work: Callable[..., Outcome] = simulate,
    keep: Path | None = None,
) -> tuple[Outcome, Score]:
    """Run and score one task once; failures become part of the result."""
    try:
        outcome = work(task, settings, model, keep=keep)
    except Exception as error:  # noqa: BLE001 - reported as an aborted run
        logger.warning("Lauf von %s abgebrochen", task.id, exc_info=True)
        outcome = Outcome(None, False, error=str(error) or type(error).__name__)
    result = score(task, outcome)
    if judge_model is None or outcome.text is None:
        return outcome, result
    try:
        quality, reasons = judge(task, outcome.text, judge_model)
    except Exception as error:  # noqa: BLE001 - the fixed checks still count
        logger.warning("Kein Urteil zu %s", task.id, exc_info=True)
        quality = dict.fromkeys(task.qualitaet)
        reasons = dict.fromkeys(task.qualitaet, f"Kein Urteil: {error}")
    return outcome, replace(result, quality=quality, reasons=reasons)


def save_run(folder: Path, number: int, outcome: Outcome, result: Score) -> None:
    """Keep what the bot wrote and how it was scored, to read it later."""
    folder.mkdir(parents=True, exist_ok=True)
    if outcome.text is not None:
        (folder / f"lauf-{number}.md").write_text(outcome.text, encoding="utf-8", newline="\n")
    data = {"bewertung": asdict(result), "ausgang": asdict(outcome)}
    text = json.dumps(data, ensure_ascii=False, indent=2)
    (folder / f"lauf-{number}.json").write_text(text, encoding="utf-8", newline="\n")


# Dem Richter ist erst zu trauen, wenn er gute von fehlerhaften Beispielen unterscheidet.
def judge_mistakes(tasks: list[Task], model: BaseChatModel) -> list[str]:
    """Return where the judge disagrees with the known verdicts of the examples."""
    mistakes = []
    for task in tasks:
        # Beim fehlerhaften Beispiel steht nur fest, welche Kriterien nicht erfüllt sind.
        expected = {
            "muster": dict.fromkeys(task.qualitaet, True),
            "fehlerhaft": dict.fromkeys(task.fehlerhaft["qualitaet"], False),
        }
        for example, answers in expected.items():
            quality, reasons = judge(task, task.example(example), model)
            mistakes += [
                f"{task.id}, {example}, {name}: {reasons[name]}"
                for name, answer in answers.items()
                if quality[name] is not answer
            ]
    return mistakes


def main() -> None:
    """Run the evaluation and write the report."""
    sys.stdout.reconfigure(encoding="utf-8")
    arguments = _arguments()
    settings = load_settings()
    tasks = load_tasks(arguments.aufgabe, arguments.datensatz)
    model = arguments.modell or default_model(settings, settings.agent_model)
    judge_ref = None if arguments.ohne_richter else arguments.richter or helper_model(settings)
    for choice in filter(None, (model, judge_ref)):
        if not is_connected(settings, choice.provider):
            sys.exit(f"Für {choice.provider} ist weder ein API-Schlüssel noch ein Abo verbunden.")
    judge_model = chat_model(settings, judge_ref, str(uuid.uuid4())) if judge_ref else None

    if arguments.richter_pruefen:
        if judge_model is None:
            sys.exit("--richter-pruefen braucht einen Richter.")
        mistakes = judge_mistakes(tasks, judge_model)
        print("\n".join(mistakes) or "Der Richter hat alle Beispiele richtig beurteilt.")
        return

    folder = settings.data_dir / "evals" / datetime.now().strftime("%Y-%m-%d-%H%M%S")
    scores: dict[str, list[Score]] = {task.id: [] for task in tasks}
    texts: dict[str, list[str | None]] = {task.id: [] for task in tasks}

    # Ein einzelner Lauf. Mehrere davon laufen gleichzeitig.
    def run_job(job: tuple[Task, int]) -> tuple[Outcome, Score]:
        task, number = job
        keep = folder / task.id / f"lauf-{number}-bilder"
        return run_once(task, settings, model, judge_model, keep=keep)

    jobs = [(task, number) for number in range(1, arguments.laeufe + 1) for task in tasks]
    with ThreadPoolExecutor(arguments.parallel) as pool:
        results = pool.map(run_job, jobs)
        for (task, number), (outcome, result) in zip(jobs, results, strict=True):
            scores[task.id].append(result)
            texts[task.id].append(outcome.text)
            save_run(folder / task.id, number, outcome, result)
            print(f"{task.id}, Lauf {number}: {result.verdict}", flush=True)
    for task in tasks:
        compared = comparison(task, list(zip(texts[task.id], scores[task.id], strict=True)))
        path = folder / task.id / "vergleich.md"
        path.write_text(compared, encoding="utf-8", newline="\n")
    text = report(tasks, scores, _name(model), _name(judge_ref) if judge_ref else None)
    (folder / "bericht.md").write_text(text, encoding="utf-8", newline="\n")
    print(f"\n{text}\nGespeichert in {folder}")


def _name(choice: ModelRef) -> str:
    return f"{choice.provider}:{choice.model}"


if __name__ == "__main__":
    main()
