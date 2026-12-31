"""Routes for a goal as a whole: list all, change one, choose its bots and let them take part."""

from datetime import UTC, datetime
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from harness_api.access import person_of
from harness_api.agent_builder import AgentBuilder
from harness_api.bots import Bots
from harness_api.goal_book import GoalBook
from harness_api.goal_measure import MeasureInput
from harness_api.goal_rights import GoalRights
from harness_api.goal_runs import GoalRuns
from harness_api.goal_suggestion import suggest_bots
from harness_api.goal_team import ASKED, YES, GoalBot
from harness_api.goal_view import GoalView
from harness_api.goals import Goal, GoalUpdate
from harness_api.i18n import language_from
from harness_api.people import Person
from harness_api.store import Store

STATUS_ORDER = {"active": 1, "paused": 2, "completed": 3, "abandoned": 4}


class GoalChanges(GoalUpdate):
    """What the person changes; `measure: null` removes the measured value."""

    measure: MeasureInput | None = None


class ChosenBot(BaseModel):
    """A bot the admin wants on the goal."""

    agent_id: str = Field(max_length=100)
    task: str = Field(default="", max_length=600)
    leads: bool = False


class ChosenBots(BaseModel):
    """All bots of the goal; the list replaces the current one."""

    bots: list[ChosenBot] = Field(min_length=1, max_length=20)


class Consent(BaseModel):
    """Whether the owner lets the bot take part."""

    agreed: bool


def company_goal_router(
    store: Store,
    bots: Bots,
    goals: GoalBook,
    rights: GoalRights,
    builder: AgentBuilder,
    runs: GoalRuns,
    view: GoalView,
) -> APIRouter:
    """Build the routes; everyone may read, `rights` decides about the rest."""
    router = APIRouter(prefix="/api/goals")

    def goal_or_404(slug: str) -> Goal:
        goal = goals.find(slug)
        if goal is None:
            raise HTTPException(404, "Ziel nicht gefunden")
        return goal

    def check(allowed: bool) -> None:  # noqa: FBT001 - reads as a sentence at the call
        if not allowed:
            raise HTTPException(403, "Das darf nur der Admin.")

    def show(request: Request, goal: Goal) -> dict[str, object]:
        latest = store.latest_goal_updates()
        return view.show(person_of(request), goal, latest, language_from(request))

    # Alle Ziele des Unternehmens. Zuerst, was auf die Person wartet, darin das Neueste oben. Das
    # zweite Sortieren behält die Reihenfolge des ersten bei.
    @router.get("")
    def list_goals(request: Request) -> list[dict[str, object]]:
        entries = [show(request, goal) for goal in goals.all(bots.profiles)]
        entries.sort(key=lambda item: str(item["updated"]), reverse=True)
        entries.sort(
            key=lambda item: 0 if item["waiting"] else STATUS_ORDER.get(str(item["status"]), 99)
        )
        return entries

    # Ändert nur die Felder, die mitgeschickt wurden.
    @router.patch("/{slug}")
    def change(request: Request, slug: str, body: GoalChanges) -> dict[str, object]:
        goal_or_404(slug)
        check(rights.may_edit(person_of(request), slug))
        fields = body.model_dump(exclude_unset=True)
        if "measure" in fields:
            del fields["measure"]
            goals.measures.set(slug, body.measure)
        if fields:
            goals.change(slug, GoalUpdate(**fields))
        return show(request, goal_or_404(slug))

    # Mit dem Ziel verschwinden seine Notizen, Berichte, Fragen und gemeinsamen Ergebnisse. Dateien
    # in den Bibliotheken der Bots bleiben. Ein laufender Bot würde das Ziel sonst wieder anlegen.
    @router.delete("/{slug}", status_code=204)
    def remove(request: Request, slug: str) -> None:
        goal_or_404(slug)
        check(rights.may_edit(person_of(request), slug))
        team = [bot.agent_id for bot in goals.teams.bots(slug)]
        if any(runs.writes(agent_id, slug) for agent_id in team):
            raise HTTPException(409, "Der Bot arbeitet gerade an seinen Zielen. Lösche es danach.")
        goals.delete(slug)
        for agent_id in team:
            runs.errors.pop((agent_id, slug), None)

    # Der Verlauf eines Ziels mit den Berichten aller Bots.
    @router.get("/{slug}/updates")
    def updates(slug: str) -> list[dict[str, object]]:
        goal_or_404(slug)
        return [view.update(item) for item in store.reports_on_goal(slug)]

    @router.get("/{slug}/results/file")
    def result(slug: str, name: str) -> FileResponse:
        path: Path | None = goals.result_file(slug, name)
        if path is None:
            raise HTTPException(404, "Datei nicht gefunden")
        # Nichts davon soll der Browser als Seite ausführen, denn geschrieben hat es ein Bot.
        headers = {"Content-Security-Policy": "sandbox", "X-Content-Type-Options": "nosniff"}
        return FileResponse(path, headers=headers)

    # --- Bots auswählen und starten ---

    @router.get("/{slug}/candidates")
    def candidates(request: Request, slug: str) -> list[dict[str, object]]:
        goal_or_404(slug)
        person = person_of(request)
        check(rights.may_start(person))
        return [view.candidate(person, item, language_from(request)) for item in bots.profiles]

    @router.post("/{slug}/suggestion")
    def suggestion(request: Request, slug: str) -> list[ChosenBot]:
        goal = goal_or_404(slug)
        check(rights.may_start(person_of(request)))
        everyone = [(profile, bots.name(profile.id)) for profile in bots.profiles.values()]
        return [
            ChosenBot(agent_id=item.id, task=item.aufgabe, leads=item.koordiniert)
            for item in suggest_bots(builder, goal, everyone)
        ]

    # Wer schon zugestimmt oder abgelehnt hat, wird nicht noch einmal gefragt. Bei den eigenen Bots
    # ist die Auswahl schon das Ja.
    def consent_of(person: Person, slug: str, agent_id: str) -> str:
        before = goals.teams.bot(slug, agent_id)
        if rights.may_agree(person, agent_id):
            return YES
        return before.consent if before else ASKED

    # Startet das Ziel oder ändert, wer mitarbeitet. Alle, die schon dürfen, fangen gleich an.
    @router.put("/{slug}/bots")
    def choose(request: Request, slug: str, body: ChosenBots) -> dict[str, object]:
        goal_or_404(slug)
        person = person_of(request)
        check(rights.may_start(person))
        for item in body.bots:
            bots.get(item.agent_id)
        before = {bot.agent_id: bot for bot in goals.teams.bots(slug)}
        was_started = goals.teams.is_started(slug)
        team = [
            GoalBot(
                item.agent_id,
                " ".join(item.task.split()),
                item.leads,
                consent_of(person, slug, item.agent_id),
            )
            for item in body.bots
        ]
        goals.teams.set_bots(slug, team)
        goals.teams.start(slug)
        for bot in team:
            if bot.consent == YES and not (was_started and bot.agent_id in before):
                begin(slug, bot.agent_id)
        return show(request, goal_or_404(slug))

    # Der Besitzer entscheidet für seinen Bot und kann es sich später anders überlegen.
    @router.put("/{slug}/bots/{agent_id}/consent")
    def agree(request: Request, slug: str, agent_id: str, body: Consent) -> dict[str, object]:
        goal_or_404(slug)
        if goals.teams.bot(slug, agent_id) is None:
            raise HTTPException(404, "Dieser Bot arbeitet nicht an dem Ziel.")
        if not rights.may_agree(person_of(request), agent_id):
            raise HTTPException(403, "Das darf nur, wem der Bot gehört.")
        goals.teams.answer(slug, agent_id, agreed=body.agreed)
        if body.agreed:
            begin(slug, agent_id)
        else:
            goals.schedule.plan(slug, agent_id, None)
        return show(request, goal_or_404(slug))

    # Hier wird nur der Termin gesetzt. Starten darf allein `goal_worker`, damit Tageslimit und
    # gesperrte Besitzer immer zählen.
    def begin(slug: str, agent_id: str) -> None:
        goals.schedule.plan(slug, agent_id, datetime.now(UTC))

    return router
