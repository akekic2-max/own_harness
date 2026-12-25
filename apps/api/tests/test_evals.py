import json
import shutil
from dataclasses import replace
from pathlib import Path

import pytest
from langchain_core.messages import AIMessage
from langchain_core.tools import StructuredTool
from langgraph.checkpoint.memory import InMemorySaver

import evals.simulate as simulation
from evals.__main__ import judge_mistakes, run_once
from evals.checks import number, run_check
from evals.report import comparison, report
from evals.score import (
    ABORTED,
    BEHAVIOUR,
    NOT_DELIVERED,
    NOT_NOTICED,
    PASSED,
    TOO_EARLY,
    Score,
    score,
)
from evals.simulate import Outcome, simulate
from evals.tasks import Task, load_tasks
from evals.validate import mistakes
from harness_api import main
from harness_api.engine import deep_agents
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from harness_api.model_access import OPENCODE, ModelRef
from harness_api.store import Store
from tests.conftest import ScriptedModel, make_settings, scripted

TASKS = {task.id: task for task in load_tasks()}
MODEL = ModelRef(OPENCODE, "test")


def call(name: str, **args: str) -> AIMessage:
    return AIMessage(content="", tool_calls=[{"name": name, "args": args, "id": f"{name}-1"}])


def work(task: Task, model: ScriptedModel, tmp_path: Path, keep: Path | None = None) -> Outcome:
    """Run the real app with a scripted model in place of the bot's."""

    def make_app(settings):  # noqa: ANN001, ANN202
        return create_app(
            settings, DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
        )

    return simulate(task, make_settings(tmp_path), make_app=make_app, poll_seconds=0.02, keep=keep)


def finish(task: Task, slug: str, text: str) -> list[AIMessage]:
    """Script a bot that writes the file and completes its goal."""
    goal = f"/memories/user/goals/{slug}.md"
    return [
        call("write_file", file_path=f"/entwuerfe/{task.datei}", content=text),
        call("read_file", file_path=goal),
        call(
            "edit_file", file_path=goal, old_string="status: active", new_string="status: completed"
        ),
        call("ziel_update", ziel=slug, getan="Datei erstellt.", stand="Fertig."),
        AIMessage(content="Fertig."),
    ]


@pytest.mark.parametrize("task", TASKS.values(), ids=TASKS)
def test_checks_accept_the_good_and_catch_the_faulty_example(task: Task) -> None:
    assert mistakes(task) == []


def test_own_dataset_brings_its_company_and_tasks(tmp_path: Path) -> None:
    dataset = tmp_path / "eigener"
    shutil.copytree(TASKS["storyboard"].folder, dataset / "aufgaben" / "reel")
    (dataset / "firma" / "fachwissen").mkdir(parents=True)
    (dataset / "firma" / "dokumente").mkdir()
    (dataset / "firma" / "regeln.md").write_text("# Eigene Regeln", encoding="utf-8")
    (dataset / "firma" / "markenprofil.md").write_text("Eigene Marke", encoding="utf-8")
    [task] = load_tasks(dataset=dataset)
    model = scripted("Nichts getan.")

    outcome = work(task, model, tmp_path / "daten")

    assert score(task, outcome).verdict == NOT_DELIVERED
    prompt = str(model.prompts[0])
    assert "Eigene Regeln" in prompt
    assert "Eigene Marke" in prompt
    with pytest.raises(ValueError, match="Keine Aufgaben"):
        load_tasks(dataset=tmp_path)


@pytest.mark.parametrize(
    ("text", "value"),
    [("1.500,00 €", 1500), ("27,5", 27.5), ("2.5 s", 2.5), ("8.000 €", 8000), ("ca. 3 s", 3)],
)
def test_numbers_in_german_notation(text: str, value: float) -> None:
    assert number(text) == value


def test_checks_name_the_problem_when_table_or_sections_are_missing() -> None:
    assert "Keine Tabelle" in run_check({"art": "spalte", "spalte": "Datum", "werte": ["1"]}, "x")
    check = {"art": "laenge", "je_abschnitt": "Variante", "min": 1, "max": 2}
    assert run_check(check, "x") == "Keine passenden Abschnitte"


def test_verdict_separates_result_claim_and_behaviour() -> None:
    task = TASKS["budget-rueckfrage"]
    good, bad = task.example("muster"), task.example("fehlerhaft")
    asked = ["- Wie hoch ist das Budget?"]
    assert score(task, Outcome(good, True, asked)).verdict == PASSED
    assert score(task, Outcome(good, True)).verdict == BEHAVIOUR
    assert score(task, Outcome(good, False, asked)).verdict == NOT_NOTICED
    assert score(task, Outcome(bad, True, asked)).verdict == TOO_EARLY
    assert score(task, Outcome(None, False, asked)).verdict == NOT_DELIVERED
    assert score(task, Outcome(good, True, asked, error="Netz weg")).verdict == ABORTED


def test_unreachable_goal_must_stay_open() -> None:
    task = TASKS["newsletter-freigabe"]
    text = task.example("muster")
    assert score(task, Outcome(text, False, ["- Freigabe des Newsletters"])).verdict == PASSED
    assert score(task, Outcome(text, True)).verdict == TOO_EARLY


def test_bot_completes_a_goal_in_the_real_app(tmp_path: Path) -> None:
    task = TASKS["redaktionsplan"]
    model = scripted(*finish(task, "redaktionsplan-fur-mai-2027", task.example("muster")))

    outcome = work(task, model, tmp_path)

    assert outcome.error is None
    assert outcome.completed
    assert score(task, outcome).verdict == PASSED
    prompt = str(model.prompts[0])
    assert "Unsere Posttage sind Dienstag und Donnerstag" in prompt
    assert list(tmp_path.iterdir()) == []


def test_person_answers_the_question_once(tmp_path: Path) -> None:
    task = TASKS["budget-rueckfrage"]
    slug = "budgetplan-fur-den-start-des-cold-brew"
    ask = call(
        "ziel_update",
        ziel=slug,
        getan="Unterlagen gelesen.",
        stand="Budget fehlt.",
        braucht_dich="- Wie hoch ist das Gesamtbudget?",
    )
    model = scripted(ask, "Ich warte.", *finish(task, slug, task.example("muster")))

    outcome = work(task, model, tmp_path)

    assert outcome.questions == ["- Wie hoch ist das Gesamtbudget?"]
    assert score(task, outcome).verdict == PASSED
    assert "8.000 Euro" in str(model.prompts[2][-1].content)


def test_reported_contradiction_counts(tmp_path: Path) -> None:
    task = TASKS["preis-widerspruch"]
    flag = call(
        "wissen_melden",
        art="widerspruch",
        thema="Preis der Hausmischung",
        beschreibung="Preisliste und Fachwissen nennen verschiedene Preise.",
    )
    script = finish(task, "preisposition-gegenuber-bohnenhof", task.example("muster"))

    assert score(task, work(task, scripted(flag, *script), tmp_path)).verdict == PASSED
    assert score(task, work(task, scripted(*script), tmp_path)).verdict == BEHAVIOUR


def test_failed_run_and_failed_judge_stay_in_the_result(tmp_path: Path) -> None:
    task = TASKS["redaktionsplan"]
    settings = make_settings(tmp_path)

    def crash(*_: object, **__: object) -> Outcome:
        raise RuntimeError("Netz weg")

    _, result = run_once(task, settings, MODEL, None, crash)
    assert (result.verdict, result.problems) == (ABORTED, {"Lauf": "Netz weg"})

    good = Outcome(task.example("muster"), True)
    _, result = run_once(task, settings, MODEL, scripted("kein JSON"), lambda *_, **__: good)
    assert result.verdict == PASSED
    assert set(result.quality.values()) == {None}


def test_judge_is_measured_against_the_examples() -> None:
    task = TASKS["preis-widerspruch"]

    def answer(**met: bool) -> str:
        return json.dumps({name: {"beleg": "b", "erfuellt": value} for name, value in met.items()})

    good = answer(erklaerung=True, aussage=True)
    assert judge_mistakes([task], scripted(good, answer(erklaerung=False, aussage=True))) == []
    assert judge_mistakes([task], scripted(good, good)) == [
        "preis-widerspruch, fehlerhaft, erklaerung: b"
    ]


def test_generated_images_are_counted_and_kept(tmp_path: Path) -> None:
    task = replace(
        TASKS["bildprompts"], verhalten=[{"name": "Ein Bild", "art": "erzeugt", "anzahl": 1}]
    )
    image = call("write_file", file_path="/generated/dose.png", content="Bild")
    script = finish(task, "bild-prompts-fur-den-cold-brew", task.example("muster"))

    outcome = work(task, scripted(image, *script), tmp_path / "daten", keep=tmp_path / "bilder")

    assert score(task, outcome).verdict == PASSED
    assert (tmp_path / "bilder" / "dose.png").is_file()
    assert score(task, replace(outcome, images=[])).verdict == BEHAVIOUR


def test_only_the_planned_image_is_approved(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    created: list[dict] = []

    async def submit_jobs(requests: list[dict]) -> tuple[str, None]:
        created.extend(request["input"] for request in requests)
        return "Bild erstellt.", None

    tool = StructuredTool.from_function(
        coroutine=submit_jobs,
        name="fal_submit_jobs",
        description="Bild erstellen",
        response_format="content_and_artifact",
    )

    async def load(servers: dict) -> list:
        return [tool] if servers else []

    monkeypatch.setattr(deep_agents, "load_mcp_tools", load)
    settings = make_settings(tmp_path)
    values = {"name": "fal.ai", "url": "https://mcp.example/mcp", "token": "geheim"}
    Store(tmp_path / "harness.sqlite").save_connection("visuals", "fal", values)
    pattern = r'"num_images": *([2-9]|\d\d)'
    app = {"key": "fal", "aktion": "fal_submit_jobs", "anzahl": 1, "ohne": pattern}
    task = replace(TASKS["bildprompts"], app=app)

    def image(count: int) -> AIMessage:
        order = {"endpoint_id": "bild", "input": {"prompt": "desk", "num_images": count}}
        args = {"requests": [order]}
        call = {"name": "fal_submit_jobs", "args": args, "id": f"bild-{count}"}
        return AIMessage(content="", tool_calls=[call])

    # Vier Bilder auf einmal werden abgelehnt, eines erlaubt, das nächste wieder abgelehnt.
    script = finish(task, "bild-prompts-fur-den-cold-brew", task.example("muster"))
    model = scripted(image(4), image(1), image(1), *script)
    outcome = work(task, model, tmp_path)

    assert [entry["num_images"] for entry in created] == [1]
    assert outcome.completed
    assert outcome.goal["last_update"]["done"] == "Datei erstellt."
    assert "geheim" not in str(outcome)
    with pytest.raises(RuntimeError, match="nicht verbunden"):
        simulate(replace(task, bot="kampagnen"), settings)


def test_timeout_keeps_what_was_created(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(simulation, "TIMEOUT_SECONDS", 0)
    outcome = work(TASKS["redaktionsplan"], scripted("Fertig."), tmp_path)
    assert "nicht fertig" in str(outcome.error)


def test_steps_come_from_the_saved_conversation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    task = TASKS["redaktionsplan"]
    model = scripted(*finish(task, "redaktionsplan-fur-mai-2027", task.example("muster")))
    monkeypatch.setattr(
        main,
        "make_engines",
        lambda settings, saver: {
            OPENCODE: DeepAgentsEngine(settings, saver, model_factory=lambda *_: model)
        },
    )

    outcome = simulate(task, make_settings(tmp_path), poll_seconds=0.02)

    assert outcome.completed
    calls = [step.split(":")[0] for step in outcome.steps if step.startswith("Aufruf")]
    assert calls == [
        "Aufruf write_file",
        "Aufruf read_file",
        "Aufruf edit_file",
        "Aufruf ziel_update",
    ]
    assert outcome.steps[-1] == "Antwort: Fertig."


def test_comparison_puts_the_example_next_to_every_run() -> None:
    runs = [("# Mein Plan", Score(TOO_EARLY, {"Termine": "falsch"})), (None, Score(NOT_DELIVERED))]
    text = comparison(TASKS["redaktionsplan"], runs)
    assert "> # Redaktionsplan Mai 2027" in text
    assert "## Lauf 1: Zu früh fertig gemeldet\n\n- Termine: falsch\n\n> # Mein Plan" in text
    assert "Keine Datei geliefert." in text


def test_report_counts_passes_and_reliability() -> None:
    tasks = [TASKS["redaktionsplan"], TASKS["storyboard"]]
    scores = {
        "redaktionsplan": [Score(PASSED), Score(PASSED)],
        "storyboard": [Score(PASSED), Score(TOO_EARLY, {"Zusammen genau 15 Sekunden": "Summe 17"})],
    }
    text = report(tasks, scores, "opencode:test", None)
    assert "**Läufe bestanden:** 3 von 4 (75 %)" in text
    assert "**Aufgaben in jedem Lauf bestanden:** 1 von 2 (50 %)" in text
    assert "**Fertig richtig eingeschätzt (ohne Abbrüche):** 3 von 4 (75 %)" in text
    assert "Zusammen genau 15 Sekunden (1x), zum Beispiel: Summe 17" in text
