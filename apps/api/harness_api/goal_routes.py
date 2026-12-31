"""Routes for the goals of one bot: show, create and work on them, answer its questions.

What concerns a goal as a whole, such as its bots, is in `company_goal_routes`.
"""

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from harness_api.access import person_of
from harness_api.agent_builder import AgentBuilder, BuilderAnswer, GoalAssist
from harness_api.bots import Bots
from harness_api.config import Settings
from harness_api.goal_book import GoalBook
from harness_api.goal_measure import MeasureInput
from harness_api.goal_rights import GoalRights
from harness_api.goal_runs import GoalRuns
from harness_api.goal_team import ASKED, YES
from harness_api.goal_view import GoalView, awaits_answer, goal_dict
from harness_api.goals import Goal, GoalCreate
from harness_api.i18n import language_from
from harness_api.knowledge import read_rules
from harness_api.store import Store

ASSIST_CONTEXT_LIMIT = 6000


class GoalAssistRequest(BaseModel):
    """The person's goal in one sentence, optional desired outcome and answers for a draft."""

    title: str = Field(min_length=1, max_length=500)
    desired_outcome: str = Field(default="", max_length=1000)
    answers: list[BuilderAnswer] = Field(default_factory=list, max_length=5)

    # Der Titel wird eine Dateikennung und eine Überschrift, deshalb passt nur eine Zeile.
    @field_validator("title")
    @classmethod
    def _one_line(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if not cleaned:
            msg = "title must not be empty"
            raise ValueError(msg)
        return cleaned


class NewGoal(GoalCreate):
    """A new goal, optionally with the number it is measured by."""

    measure: MeasureInput | None = None


class GoalAnswer(BaseModel):
    """The person's answer to a question the bot asked about a goal."""

    answer: str = Field(max_length=2000)

    # Eine leere Antwort würde den Bot ohne neue Angaben noch einmal starten.
    @field_validator("answer")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            msg = "answer must not be empty"
            raise ValueError(msg)
        return cleaned


def goal_router(
    settings: Settings,
    store: Store,
    bots: Bots,
    goals: GoalBook,
    rights: GoalRights,
    builder: AgentBuilder,
    runs: GoalRuns,
    view: GoalView,
) -> APIRouter:
    """Build the routes; `runs` works on goals in the background."""
    router = APIRouter()

    # Die Ziele eines Bots.
    @router.get("/api/agents/{agent_id}/goals")
    def get_goals(request: Request, agent_id: str) -> list[dict[str, object]]:
        bots.get(agent_id)
        person, language = person_of(request), language_from(request)
        latest = store.latest_goal_updates()
        return [view.show(person, goal, latest, language, agent_id) for goal in goals.of(agent_id)]

    # Hilft beim Formulieren eines neuen Ziels. Die KI kennt dafür Anweisungen und Firmenregeln,
    # beide gekürzt, damit die Anfrage klein bleibt.
    @router.post("/api/agents/{agent_id}/goals/assist")
    def assist_goal(agent_id: str, body: GoalAssistRequest) -> GoalAssist:
        workspace = bots.workspace(agent_id)
        instructions_path = workspace / "instructions.md"
        instructions = (
            instructions_path.read_text(encoding="utf-8") if instructions_path.is_file() else ""
        )
        answers = [{"question": item.question, "answer": item.answer} for item in body.answers]
        return builder.assist_goal(
            bots.name(agent_id),
            instructions[:ASSIST_CONTEXT_LIMIT],
            read_rules(settings.data_dir)[:ASSIST_CONTEXT_LIMIT],
            body.title,
            body.desired_outcome,
            answers,
        )

    # Der Bot, bei dem das Ziel angelegt wird, arbeitet als erster daran. Bei Mitgliedern ist es
    # zuerst ein Vorschlag, den ein Admin startet. Gehört der Bot jemand anderem, etwa weil er nur
    # freigeschaltet ist, wird dessen Person gefragt.
    @router.post("/api/agents/{agent_id}/goals", status_code=201)
    def create_goal(request: Request, agent_id: str, body: NewGoal) -> dict[str, str]:
        bots.get(agent_id)
        person = person_of(request)
        goal = goals.create(
            agent_id,
            GoalCreate(**body.model_dump(exclude={"measure"})),
            proposed_by=None if rights.may_start(person) else person.id,
            consent=YES if rights.decides_for(person, agent_id) else ASKED,
        )
        goals.measures.set(goal.slug, body.measure)
        return goal_dict(goal, language_from(request))

    # „Jetzt daran arbeiten“ und Antworten starten denselben Lauf für genau ein Ziel.
    def idle_active_goal(agent_id: str, slug: str) -> Goal:
        """Return the goal the bot can start on, or fail with a clear reason."""
        bots.get(agent_id)
        goal = goals.get(agent_id, slug)
        if goal is None:
            raise HTTPException(404, "Ziel nicht gefunden")
        if goal.status != "active":
            raise HTTPException(409, "Das Ziel ist nicht aktiv.")
        if not goals.teams.is_started(slug):
            raise HTTPException(409, "Ein Admin muss das Ziel erst starten.")
        if (agent_id, slug) in runs.active:
            raise HTTPException(409, "Der Bot arbeitet gerade an diesem Ziel.")
        return goal

    # „Jetzt daran arbeiten“. Antwortet sofort, der Bot arbeitet im Hintergrund weiter.
    @router.post("/api/agents/{agent_id}/goals/{slug}/run", status_code=202)
    async def run_goal(agent_id: str, slug: str) -> dict[str, str]:
        runs.start(agent_id, idle_active_goal(agent_id, slug))
        return {"status": "started"}

    # Speichert die Antwort zuerst, damit sie auch dann nicht verloren geht, wenn der Lauf
    # scheitert.
    @router.post("/api/agents/{agent_id}/goals/{slug}/answer", status_code=202)
    async def answer_goal(agent_id: str, slug: str, body: GoalAnswer) -> dict[str, str]:
        goal = idle_active_goal(agent_id, slug)
        update = store.latest_goal_updates().get((agent_id, slug))
        if update is None or not awaits_answer(goal, update):
            raise HTTPException(409, "Zu diesem Ziel ist keine Frage offen.")
        store.answer_goal_update(update.id, body.answer)
        runs.start(agent_id, goal)
        return {"status": "started"}

    return router
