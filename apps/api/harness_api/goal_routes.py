"""Routes for goals: show, create, change them and let the bot work on one."""

import re
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from harness_api.access import person_of
from harness_api.agent_builder import AgentBuilder, BuilderAnswer, GoalAssist
from harness_api.bots import Bots
from harness_api.buffers import delete_project_buffer, open_project_notes
from harness_api.config import Settings
from harness_api.goal_runs import GoalRuns
from harness_api.goals import (
    Goal,
    GoalCreate,
    GoalUpdate,
    delete_goal,
    list_goals,
    update_goal,
    write_goal,
)
from harness_api.heartbeat import HEARTBEAT_KIND
from harness_api.i18n import Language, language_from, tr
from harness_api.knowledge import read_rules
from harness_api.library import mentioned_files
from harness_api.standard_routines import ensure_default_routines
from harness_api.store import GoalUpdateRecord, Store

ASSIST_CONTEXT_LIMIT = 6000
GOAL_SLUG_PATTERN = r"^[a-z0-9_-]+$"
GOAL_STATUS_ORDER = {
    "waiting": 0,
    "active": 1,
    "paused": 2,
    "completed": 3,
    "abandoned": 4,
}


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
    builder: AgentBuilder,
    runs: GoalRuns,
) -> APIRouter:
    """Build the routes; `runs` works on goals in the background."""
    router = APIRouter()

    # Ziele liegen als Markdown-Dateien im Ordner des Bots, die Berichte dazu in der Datenbank.
    def goal_dict(goal: Goal, language: Language | str = "de") -> dict[str, str]:
        return {
            "slug": goal.slug,
            "title": goal.title,
            "status": goal.status,
            "created": goal.created,
            "updated": goal.updated,
            "desired_outcome": goal.desired_outcome,
            "current_state": tr(goal.current_state, language),
            "next_step": goal.next_step,
            "notes": goal.notes,
        }

    # Ein Bericht des Bots zu einem Ziel, wie ihn die Oberfläche braucht.
    def goal_update_json(update: GoalUpdateRecord) -> dict[str, object]:
        return {
            "id": update.id,
            "created_at": update.created_at,
            "done": update.done,
            "state": update.state,
            "needs_user": update.needs_user,
            "answer": update.answer,
            "source": update.source,
        }

    # „Wartet auf dich“ ist kein eigener Status: Das Ziel ist aktiv und der letzte Bericht stellt
    # eine Frage, die noch offen ist.
    def awaits_answer(goal: Goal, update: GoalUpdateRecord | None) -> bool:
        return goal.status == "active" and update is not None and bool(update.open_question)

    # Das Ziel mit allem drum herum: letzter Bericht, fertige Dateien und ob der Bot gerade daran
    # arbeitet.
    def goal_status_dict(
        agent_id: str,
        workspace: Path,
        goal: Goal,
        update: GoalUpdateRecord | None,
        language: Language | str = "de",
    ) -> dict[str, object]:
        error = runs.errors.get((agent_id, goal.slug))
        return {
            **goal_dict(goal, language),
            "open_notes": open_project_notes(workspace, goal.slug),
            "waiting": awaits_answer(goal, update),
            "last_update": goal_update_json(update) if update is not None else None,
            "result_files": mentioned_files(workspace, update.done) if update is not None else [],
            "working": (agent_id, goal.slug) in runs.active,
            "run_error": tr(error, language) if error else None,
        }

    # Die Ziele eines Bots.
    @router.get("/api/agents/{agent_id}/goals")
    def get_goals(request: Request, agent_id: str) -> list[dict[str, object]]:
        language = language_from(request)
        workspace = bots.workspace(agent_id)
        latest = store.latest_goal_updates()
        return [
            goal_status_dict(agent_id, workspace, goal, latest.get((agent_id, goal.slug)), language)
            for goal in list_goals(workspace)
        ]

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

    # Speichert ein neues Ziel als Datei im Ordner des Bots.
    @router.post("/api/agents/{agent_id}/goals", status_code=201)
    def create_goal(request: Request, agent_id: str, body: GoalCreate) -> dict[str, str]:
        workspace = bots.workspace(agent_id)
        goal = write_goal(
            workspace,
            body.title,
            body.desired_outcome,
            body.next_step,
            body.current_state,
        )
        return goal_dict(goal, language_from(request))

    # Ändert nur die Felder, die mitgeschickt wurden.
    @router.patch("/api/agents/{agent_id}/goals/{slug}")
    def patch_goal(request: Request, agent_id: str, slug: str, body: GoalUpdate) -> dict[str, str]:
        workspace = bots.workspace(agent_id)
        try:
            goal = update_goal(
                workspace,
                slug,
                title=body.title,
                status=body.status,
                desired_outcome=body.desired_outcome,
                current_state=body.current_state,
                next_step=body.next_step,
            )
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        if goal is None:
            raise HTTPException(404, "Ziel nicht gefunden")
        return goal_dict(goal, language_from(request))

    # Mit dem Ziel verschwinden nur seine Notizen, Berichte und Fragen. Fertige Dateien des Bots
    # bleiben in der Bibliothek. Ein laufender Bot würde das Ziel sonst wieder anlegen.
    @router.delete("/api/agents/{agent_id}/goals/{slug}", status_code=204)
    def remove_goal(agent_id: str, slug: str) -> None:
        workspace = bots.workspace(agent_id)
        if not any(goal.slug == slug for goal in list_goals(workspace)):
            raise HTTPException(404, "Ziel nicht gefunden")
        if runs.writes(agent_id, slug):
            raise HTTPException(409, "Der Bot arbeitet gerade an seinen Zielen. Lösche es danach.")
        delete_goal(workspace, slug)
        delete_project_buffer(workspace, slug)
        store.delete_goal_updates(agent_id, slug)
        runs.errors.pop((agent_id, slug), None)

    # „Jetzt daran arbeiten“ und Antworten starten denselben Lauf für genau ein Ziel.
    def idle_active_goal(agent_id: str, slug: str) -> tuple[Path, Goal]:
        """Return the workspace and goal the bot can start on, or fail with a clear reason."""
        workspace = bots.workspace(agent_id)
        goal = next((item for item in list_goals(workspace) if item.slug == slug), None)
        if goal is None:
            raise HTTPException(404, "Ziel nicht gefunden")
        if goal.status != "active":
            raise HTTPException(409, "Das Ziel ist nicht aktiv.")
        if (agent_id, slug) in runs.active:
            raise HTTPException(409, "Der Bot arbeitet gerade an diesem Ziel.")
        return workspace, goal

    # Ein einzelnes Ziel läuft über die Heartbeat-Routine. So landen Auftrag und Ergebnis in ihrem
    # Chat.
    def start_goal(agent_id: str, workspace: Path, goal: Goal) -> dict[str, str]:
        ensure_default_routines(store, agent_id, settings.dreaming_time, settings.heartbeat_time)
        heartbeat = next(
            item for item in store.list_routines(agent_id) if item.kind == HEARTBEAT_KIND
        )
        runs.start(heartbeat, workspace, goal)
        return {"status": "started"}

    # „Jetzt daran arbeiten“. Antwortet sofort, der Bot arbeitet im Hintergrund weiter.
    @router.post("/api/agents/{agent_id}/goals/{slug}/run", status_code=202)
    async def run_goal(agent_id: str, slug: str) -> dict[str, str]:
        workspace, goal = idle_active_goal(agent_id, slug)
        return start_goal(agent_id, workspace, goal)

    # Speichert die Antwort zuerst, damit sie auch dann nicht verloren geht, wenn der Lauf
    # scheitert.
    @router.post("/api/agents/{agent_id}/goals/{slug}/answer", status_code=202)
    async def answer_goal(agent_id: str, slug: str, body: GoalAnswer) -> dict[str, str]:
        workspace, goal = idle_active_goal(agent_id, slug)
        update = store.latest_goal_updates().get((agent_id, slug))
        if update is None or not awaits_answer(goal, update):
            raise HTTPException(409, "Zu diesem Ziel ist keine Frage offen.")
        store.answer_goal_update(update.id, body.answer)
        return start_goal(agent_id, workspace, goal)

    # Der Verlauf eines Ziels. Der Name wird geprüft, weil er Teil eines Dateipfads ist.
    @router.get("/api/agents/{agent_id}/goals/{slug}/updates")
    def get_goal_updates(agent_id: str, slug: str) -> list[dict[str, object]]:
        bots.get(agent_id)
        if not re.fullmatch(GOAL_SLUG_PATTERN, slug):
            raise HTTPException(404, "Ziel nicht gefunden")
        workspace = bots.workspace(agent_id)
        if not any(goal.slug == slug for goal in list_goals(workspace)):
            raise HTTPException(404, "Ziel nicht gefunden")
        return [goal_update_json(item) for item in store.list_goal_updates(agent_id, slug)]

    # Alle Ziele aller Bots der Person: zuerst, was auf eine Antwort wartet, darin das Neueste
    # oben. Das zweite Sortieren behält die Reihenfolge des ersten bei.
    @router.get("/api/goals")
    def list_all_goals(request: Request) -> list[dict[str, object]]:
        language = language_from(request)
        latest = store.latest_goal_updates()
        entries: list[dict[str, object]] = []
        for profile in bots.usable_by(person_of(request)):
            workspace = bots.workspace(profile.id)
            name = bots.name(profile.id)
            for goal in list_goals(workspace):
                entry = goal_status_dict(
                    profile.id, workspace, goal, latest.get((profile.id, goal.slug)), language
                )
                entries.append({"agent_id": profile.id, "agent_name": name, **entry})
        entries.sort(key=lambda item: str(item["updated"]), reverse=True)
        entries.sort(
            key=lambda item: GOAL_STATUS_ORDER.get(
                "waiting" if item["waiting"] else str(item["status"]), 99
            )
        )
        return entries

    return router
