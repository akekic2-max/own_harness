"""One goal, several people and bots: propose, start, agree, work together and finish."""

import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage, BaseMessage
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.agent_builder import AgentBuilder
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.goal_updates import plan_next_runs
from harness_api.main import create_app
from tests.conftest import ScriptedModel, make_settings, scripted
from tests.test_access import Caller, invite

GOAL = {
    "title": "Mehr Anmeldungen",
    "desired_outcome": "300 Anmeldungen für den Kurs",
    "next_step": "Zahlen ansehen",
    "measure": {"unit": "Anmeldungen", "start": 120, "target": 300},
}
SLUG = "mehr-anmeldungen"
# Das Skript aller Bots, die ein Test nicht eigens nennt.
OTHER = "andere"


def call(tool: str, **args: object) -> AIMessage:
    return AIMessage(content="", tool_calls=[{"name": tool, "args": args, "id": tool}])


def report(**values: object) -> AIMessage:
    return call("ziel_update", **{"ziel": SLUG, "getan": "Getan.", "stand": "Stand.", **values})


class Team:
    """An app with three people; every bot answers from its own script."""

    def __init__(self, folder: Path) -> None:
        self.folder = folder
        self.scripts: dict[str, ScriptedModel] = {OTHER: scripted()}
        self.helper = scripted()
        router = Router()
        # Beim Anlegen würde das Modell die Liste kopieren und spätere Skripte nicht sehen.
        router.scripts = self.scripts
        settings = make_settings(folder, access_code="admin-code", admin_name="Anna")
        engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: router)
        builder = AgentBuilder(settings, model_factory=lambda *_: self.helper)
        self.app: Any = create_app(settings, engine, builder=builder)
        self.client = TestClient(self.app)
        self.admin = Caller(self.client, "admin-code")

    def bot(self, person: Caller, name: str) -> str:
        body = {
            "name": name,
            "tagline": f"{name} hilft",
            "color": "#2563eb",
            "instructions": f"Du bist {name} und arbeitest im Marketing.",
        }
        return person("POST", "/agents", json=body).json()["id"]

    def goal(self, person: Caller) -> dict[str, Any]:
        (goal,) = person("GET", "/goals").json()
        return goal

    def state(self, bot: str) -> str:
        team = self.goal(self.admin)["team"]
        return next(item["state"] for item in team if item["id"] == bot)

    def choose(self, *bots: str, leads: str) -> dict[str, Any]:
        chosen = [{"agent_id": bot, "task": "Mithelfen", "leads": bot == leads} for bot in bots]
        response = self.admin("PUT", f"/goals/{SLUG}/bots", json={"bots": chosen})
        assert response.status_code == 200, response.text
        return response.json()

    def agree(self, person: Caller, bot: str, *, agreed: bool = True) -> int:
        path = f"/goals/{SLUG}/bots/{bot}/consent"
        return person("PUT", path, json={"agreed": agreed}).status_code

    # Der Zeitplan läuft in Tests nicht von selbst.
    def tick(self) -> None:
        """Start what is due, as the scheduler does, and wait until the bots are done."""
        self.client.portal.call(self.app.state.goal_worker.tick)
        deadline = time.monotonic() + 15
        while self.goal(self.admin)["working"]:
            assert time.monotonic() < deadline, "goal run did not finish"
            time.sleep(0.05)

    def prompts(self, name: str) -> str:
        """Return everything a bot was told so far."""
        return "\n".join(
            str(message.content) for prompt in self.scripts[name].prompts for message in prompt
        )


class Router(ScriptedModel):
    """Hand each call to the script of the bot whose instructions are in the prompt."""

    replies: Iterator[AIMessage] = iter(())
    scripts: dict[str, ScriptedModel] = {}  # noqa: RUF012

    def _generate(self, messages: list[BaseMessage], *args: Any, **kwargs: Any) -> Any:
        system = str(messages[0].content)
        name = next((name for name in self.scripts if f"Du bist {name} und" in system), None)
        return self.scripts[name or OTHER]._generate(messages)


@pytest.fixture
def team(tmp_path: Path) -> Iterator[Team]:
    team = Team(tmp_path)
    with team.client:
        yield team


@pytest.fixture
def mia(team: Team) -> Caller:
    return invite(team.admin, "Mia")


@pytest.fixture
def ben(team: Team) -> Caller:
    return invite(team.admin, "Ben")


# --- Vorschlagen, starten, zustimmen ---


def test_a_member_only_proposes_and_everyone_sees_it(team: Team, mia: Caller, ben: Caller) -> None:
    texter = team.bot(mia, "Texter")

    assert mia("POST", f"/agents/{texter}/goals", json=GOAL).status_code == 201

    for person, may_start in ((team.admin, True), (mia, False), (ben, False)):
        goal = team.goal(person)
        assert (goal["started"], goal["proposed_by"]) == (False, "Mia")
        assert goal["may_start"] is may_start
    assert mia("POST", f"/agents/{texter}/goals/{SLUG}/run").status_code == 409
    chosen = {"bots": [{"agent_id": texter}]}
    assert mia("PUT", f"/goals/{SLUG}/bots", json=chosen).status_code == 403
    assert mia("GET", f"/goals/{SLUG}/candidates").status_code == 403
    assert mia("POST", f"/goals/{SLUG}/suggestion").status_code == 403


def test_goals_of_an_admin_start_right_away(team: Team, mia: Caller) -> None:
    team.admin("PUT", f"/people/{mia.id}/admin", json={"admin": True})
    texter = team.bot(mia, "Texter")

    mia("POST", f"/agents/{texter}/goals", json=GOAL)

    goal = team.goal(mia)
    assert (goal["started"], goal["proposed_by"], goal["may_start"]) == (True, None, True)
    # Mit dem Recht verschwindet nicht der Besitz an den eigenen Bots.
    assert mia.bots() == [texter]
    team.admin("PUT", f"/people/{mia.id}/admin", json={"admin": False})
    assert team.goal(mia)["may_start"] is False


def test_the_suggestion_names_only_existing_bots(team: Team, mia: Caller) -> None:
    texter = team.bot(mia, "Texter")
    mia("POST", f"/agents/{texter}/goals", json=GOAL)
    team.helper = scripted(
        f'{{"bots": [{{"id": "{texter}", "aufgabe": "Texte", "koordiniert": true}}, '
        '{"id": "erfunden", "aufgabe": "Nichts"}]}'
    )

    suggested = team.admin("POST", f"/goals/{SLUG}/suggestion").json()

    assert suggested == [{"agent_id": texter, "task": "Texte", "leads": True}]
    candidates = team.admin("GET", f"/goals/{SLUG}/candidates").json()
    shown = next(bot for bot in candidates if bot["id"] == texter)
    assert (shown["name"], shown["owner"], shown["owned"]) == ("Texter", "Mia", False)
    assert "model" not in shown


def test_only_the_owner_lets_a_bot_take_part(team: Team, mia: Caller, ben: Caller) -> None:
    texter, zahlen = team.bot(mia, "Texter"), team.bot(ben, "Zahlen")
    mia("POST", f"/agents/{texter}/goals", json=GOAL)

    goal = team.choose(texter, zahlen, "kampagnen", leads="kampagnen")

    assert goal["started"] is True
    states = {bot["id"]: bot["state"] for bot in goal["team"]}
    # Mia hat ihren Bot selbst vorgeschlagen, den eigenen wählt der Admin nur aus.
    assert states == {texter: "planned", zahlen: "asked", "kampagnen": "planned"}
    assert ben("GET", f"/agents/{zahlen}/goals").json() == []
    assert team.agree(mia, zahlen) == 404
    assert team.agree(team.admin, zahlen) == 404
    assert team.agree(ben, zahlen, agreed=False) == 200
    assert team.state(zahlen) == "declined"
    assert team.agree(ben, zahlen) == 200
    assert team.state(zahlen) == "planned"
    # Danach gehört das Ziel nicht mehr Mia allein.
    assert mia("PATCH", f"/goals/{SLUG}", json={"title": "Anders"}).status_code == 403
    assert mia("DELETE", f"/goals/{SLUG}").status_code == 403


# --- Zusammen arbeiten ---


def test_bots_of_different_people_work_together(team: Team, mia: Caller, ben: Caller) -> None:
    texter, zahlen = team.bot(mia, "Texter"), team.bot(ben, "Zahlen")
    mia("POST", f"/agents/{texter}/goals", json=GOAL)
    team.scripts |= {
        "Texter": scripted(
            report(getan="Angefangen."),
            "Fertig.",
            call("ziel_auftrag", ziel=SLUG, bot="Zahlen", aufgabe="Besucher auswerten"),
            report(getan="Auswertung übernommen."),
            "Fertig.",
        ),
        "Zahlen": scripted(
            call(
                "write_file",
                file_path=f"/ziele/{SLUG}/ergebnisse/auswertung.md",
                content="# 180 Anmeldungen",
            ),
            call("write_file", file_path=f"/ziele/{SLUG}/ziel.md", content="Überschrieben"),
            report(getan="Ausgewertet.", messwert=180, weiter_in_minuten=60),
            "Fertig.",
        ),
    }
    team.choose(texter, zahlen, leads=texter)

    team.tick()
    assert len(team.scripts["Zahlen"].prompts) == 0
    team.agree(ben, zahlen)
    team.tick()

    # Der andere Bot kennt seine Aufgabe und durfte nur das Ergebnis schreiben.
    told = team.prompts("Zahlen")
    assert "Texter koordiniert dieses Ziel" in told
    goal = team.goal(mia)
    assert goal["results"] == ["auswertung.md"]
    assert goal["title"] == GOAL["title"]
    assert goal["measure"]["current"] == 180
    assert goal["measure"]["reported_by"] == zahlen
    file = mia("GET", f"/goals/{SLUG}/results/file?name=auswertung.md")
    assert file.text == "# 180 Anmeldungen"
    assert mia("GET", f"/goals/{SLUG}/results/file?name=../ziel.md").status_code == 404
    # Der Bericht weckt den koordinierenden Bot, und der erfährt, was drinsteht.
    team.tick()
    assert "Zahlen (" in team.prompts("Texter") and "Ausgewertet." in team.prompts("Texter")
    history = [item["agent_name"] for item in ben("GET", f"/goals/{SLUG}/updates").json()]
    assert history == ["Texter", "Zahlen", "Texter"]
    # Mit einem Auftrag fängt der andere Bot gleich an, obwohl er erst in einer Stunde wollte.
    team.tick()
    assert "Deine Aufgabe: Besucher auswerten" in team.prompts("Zahlen")


def test_a_question_reaches_only_the_owner_of_the_bot(team: Team, mia: Caller, ben: Caller) -> None:
    texter, zahlen = team.bot(mia, "Texter"), team.bot(ben, "Zahlen")
    mia("POST", f"/agents/{texter}/goals", json=GOAL)
    team.scripts |= {
        "Texter": scripted(report(), "Fertig."),
        "Zahlen": scripted(report(braucht_dich="- Welcher Zeitraum?"), "Fertig."),
    }
    team.choose(texter, zahlen, leads=texter)
    team.agree(ben, zahlen)
    team.tick()

    assert [team.goal(person)["waiting"] for person in (team.admin, mia, ben)] == [
        False,
        False,
        True,
    ]
    assert team.state(zahlen) == "question"
    path = f"/agents/{zahlen}/goals/{SLUG}/answer"
    assert mia("POST", path, json={"answer": "Mai"}).status_code == 404
    assert ben("POST", path, json={"answer": "Mai"}).status_code == 202


# --- Von selbst weitermachen ---


def test_a_bot_starts_by_itself_only_so_often_a_day(team: Team) -> None:
    team.admin("POST", "/agents/kampagnen/goals", json=GOAL)
    goals = team.app.state.goal_worker.goals

    for _ in range(6):
        plan_next_runs(goals, "kampagnen", SLUG, 0)
        team.tick()

    chat = next(
        item for item in team.admin("GET", "/agents/kampagnen/chats").json() if item["title"]
    )
    messages = team.admin("GET", f"/chats/{chat['id']}/messages").json()
    assert len([item for item in messages if item["role"] == "user"]) == 4
    # Der Termin bleibt stehen und gilt am nächsten Tag.
    assert team.state("kampagnen") == "planned"


def test_a_paused_goal_and_a_locked_person_stay_quiet(team: Team, mia: Caller) -> None:
    texter = team.bot(mia, "Texter")
    team.scripts["Texter"] = scripted()
    mia("POST", f"/agents/{texter}/goals", json=GOAL)
    team.choose(texter, leads=texter)
    team.admin("DELETE", f"/people/{mia.id}")
    team.tick()
    assert team.scripts["Texter"].prompts == []

    team.admin("POST", f"/people/{mia.id}/code")
    team.admin("PATCH", f"/goals/{SLUG}", json={"status": "paused"})
    team.tick()
    assert team.scripts["Texter"].prompts == []


# --- Prüfen, ob das Ziel erreicht ist ---


def finish(team: Team, verdict: str) -> None:
    """Let the bot call its goal reached and the helper model answer with this verdict."""
    team.admin("POST", "/agents/kampagnen/goals", json=GOAL)
    path = f"/ziele/{SLUG}/ziel.md"
    team.helper = scripted(verdict)
    done = {"old_string": "status: active", "new_string": "status: completed"}
    replies = [
        call("read_file", file_path=path),
        call("edit_file", file_path=path, **done),
        report(getan="Alles fertig."),
        "Fertig.",
    ]
    team.scripts[OTHER] = scripted(*replies)
    plan_next_runs(team.app.state.goal_worker.goals, "kampagnen", SLUG, 0)
    team.tick()


def test_a_goal_without_proof_goes_back_to_the_bot(team: Team) -> None:
    finish(team, '{"erreicht": false, "grund": "Es sind erst 120 Anmeldungen."}')

    goal = team.goal(team.admin)
    assert goal["status"] == "active"
    assert "erst 120 Anmeldungen" in goal["last_update"]["done"]
    assert "Alles fertig." in str(team.helper.prompts)
    team.tick()
    assert "Die Prüfung sagt: Es sind erst 120 Anmeldungen." in team.prompts(OTHER)


@pytest.mark.parametrize("verdict", ['{"erreicht": true, "grund": "Belegt."}', "kein JSON"])
def test_a_proven_goal_is_done_and_a_broken_check_does_not_block(team: Team, verdict: str) -> None:
    finish(team, verdict)

    assert team.goal(team.admin)["status"] == "completed"
