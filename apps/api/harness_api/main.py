"""HTTP API of the marketing harness: puts the parts together and starts them."""

import asyncio
import logging
from collections import Counter
from collections.abc import AsyncIterator, Mapping
from contextlib import asynccontextmanager, suppress
from typing import Any

from fastapi import Depends, FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from starlette.exceptions import HTTPException as StarletteHTTPException

from harness_api.access import Permissions, PersonMiddleware
from harness_api.activity import TrackedEngine
from harness_api.agent_builder import AgentBuilder
from harness_api.agent_registry import ProfileRegistry, earlier_owner
from harness_api.agent_routes import agent_router
from harness_api.agent_view import AgentView
from harness_api.app_routes import app_router
from harness_api.bot_turns import BotTurns
from harness_api.bots import Bots
from harness_api.brand import BrandProfileBuilder
from harness_api.chat_models import chat_model
from harness_api.chat_routes import chat_router
from harness_api.colleague_routes import colleague_router
from harness_api.company_goal_routes import company_goal_router
from harness_api.config import Settings, load_settings
from harness_api.conversations import Conversations
from harness_api.curator import CuratorRunner
from harness_api.dreaming import DREAMING_KIND, Dreaming
from harness_api.engine import AgentEngine
from harness_api.engine.claude_code import ClaudeCodeEngine
from harness_api.engine.deep_agents import DeepAgentsEngine, ModelFactory
from harness_api.fal_collector import FalCollector
from harness_api.goal_book import GoalBook
from harness_api.goal_briefing import Briefing
from harness_api.goal_check import GoalCheck
from harness_api.goal_rights import GoalRights
from harness_api.goal_routes import goal_router
from harness_api.goal_runs import GoalRuns
from harness_api.goal_start import GoalStart
from harness_api.goal_view import GoalView
from harness_api.goal_worker import GoalWorker
from harness_api.group_conversations import GroupConversations
from harness_api.group_routes import group_router
from harness_api.heartbeat import HEARTBEAT_KIND, Heartbeat
from harness_api.i18n import language_from, tr
from harness_api.invitation_routes import invitation_router
from harness_api.invitations import Invitations
from harness_api.knowledge_routes import knowledge_router
from harness_api.learned_routes import learned_router
from harness_api.model_access import CHATGPT, CLAUDE_CODE, OPENCODE
from harness_api.model_routes import model_router
from harness_api.notices import Notices
from harness_api.pc_routes import pc_router
from harness_api.people import People
from harness_api.people_routes import people_router
from harness_api.phone import PhoneAccess
from harness_api.phone_routes import phone_router
from harness_api.plans import offered_plans
from harness_api.profiles import default_owner
from harness_api.providers import LABELS, Providers
from harness_api.push import Push
from harness_api.push_devices import PushDevices
from harness_api.push_routes import push_router
from harness_api.routine_routes import routine_router
from harness_api.routines import RoutineRunner, run_scheduler
from harness_api.running_answers import RunningAnswers
from harness_api.setup_routes import ModelBuilder, setup_router
from harness_api.skill_routes import skill_router
from harness_api.slack_bots import SlackBots
from harness_api.slack_routes import slack_router
from harness_api.slack_store import SlackStore
from harness_api.standard_routines import daily_work_is_off, ensure_default_routines
from harness_api.store import Chat, Store
from harness_api.tools import load_catalog
from harness_api.updates import Updates, update_files, update_router
from harness_api.workspace_routes import workspace_router

logger = logging.getLogger(__name__)


def make_engines(settings: Settings, checkpointer: AsyncSqliteSaver) -> dict[str, AgentEngine]:
    """Build one Deep Agents engine per provider, and Claude Code for the Claude plan."""
    engines: dict[str, AgentEngine] = {
        key: DeepAgentsEngine(settings, checkpointer, provider=key) for key in LABELS
    }
    # Ob das ChatGPT-Abo gerade erlaubt ist, kann sich im Betrieb ändern. Das prüft chat_model.
    engines[CHATGPT] = DeepAgentsEngine(settings, checkpointer, provider=CHATGPT)
    if CLAUDE_CODE in offered_plans(settings):
        engines[CLAUDE_CODE] = ClaudeCodeEngine(settings.data_dir)
    return engines


def create_app(
    settings: Settings | None = None,
    engine: AgentEngine | None = None,
    engines: dict[str, AgentEngine] | None = None,
    providers: Providers | None = None,
    builder: AgentBuilder | None = None,
    brand_builder: BrandProfileBuilder | None = None,
    curator_model_factory: ModelFactory | None = None,
    setup_model: ModelBuilder = chat_model,
) -> FastAPI:
    """Build the FastAPI app; tests pass their own settings, engines, provider source and builders.

    `engine` replaces the OpenCode provider's engine, `engines` sets engines by provider and
    `curator_model_factory` and `setup_model` inject scripted models for the curator and onboarding.
    """
    settings = settings or load_settings()
    profiles = ProfileRegistry(settings.team_file, settings.templates_dir, settings.data_dir)
    builder_source = builder or AgentBuilder(settings)
    brand_source = brand_builder or BrandProfileBuilder(settings)
    store = Store(settings.data_dir / "harness.sqlite")
    admin_name = settings.admin_name or default_owner(settings.team_file)
    people = People(store.path, admin_name, settings.access_code)
    invitations = Invitations(store.path)
    # Ältere Installationen haben noch keinen gespeicherten Namen. Sie behalten den bisherigen.
    if not people.named and (earlier := earlier_owner(settings.data_dir, people)):
        people.name_admin(earlier)
    permissions = Permissions(people, store)
    catalog = load_catalog(settings.catalog_file)
    provider_source = providers or Providers(settings)
    # Je Anbieter eine Engine. Gefüllt wird das erst beim Start der App, siehe lifespan.
    holder: dict[str, AgentEngine] = {}
    working: Counter[str] = Counter()
    rights = GoalRights(people)
    goals = GoalBook(
        settings.data_dir,
        store,
        is_working=lambda agent_id: working[agent_id] > 0,
        origin=rights.origin,
        is_off=lambda agent_id: people.is_resting(agent_id) or daily_work_is_off(store, agent_id),
    )
    bots = Bots(settings.data_dir, profiles, store, people)
    turns = BotTurns(settings, store, people, bots, catalog, holder, goals)
    goal_check = GoalCheck(store, goals, bots, builder_source)
    conversations = Conversations(store, people, bots, turns, goal_check)
    groups = GroupConversations(store, people, bots, turns)
    push = Push(settings.data_dir / "push_key.pem", PushDevices(store.path, people))
    notices = Notices(store, people, bots, push)
    running = RunningAnswers(notices.unseen)
    slack = SlackBots(SlackStore(store.path), store, people, bots, conversations)
    injected = {**({OPENCODE: engine} if engine else {}), **(engines or {})}

    # Zählt mit, welche Bots gerade arbeiten. Daraus weiß die Oberfläche, wessen Figur wach ist.
    def tracked(engines: Mapping[str, AgentEngine]) -> dict[str, AgentEngine]:
        return {name: TrackedEngine(item, working) for name, item in engines.items()}

    # Chats täglicher Läufe haben keinen eigenen Eintrag, sie gehören dem Besitzer des Bots. Deshalb
    # entscheidet hier dieselbe Regel wie beim Öffnen eines Chats.
    def private_chats() -> frozenset[str]:
        """Return the ids of all chats and groups of the members, which only they may read."""
        chats = {
            chat.id
            for chat in store.list_all_chats()
            if not people.chat_person(chat.id, chat.agent_id).is_host
        }
        group_chats = {
            group.id for group in store.list_groups() if not people.group_owner(group.id).is_host
        }
        return frozenset(chats | group_chats)

    # Tägliche Läufe sieht niemand. Brauchen sie eine Freigabe, erfährt die Person es aufs Handy.
    async def run_routine(
        chat: Chat, message: str, heartbeat: bool = False
    ) -> tuple[str, str | None]:
        result = await conversations.run(chat, message, heartbeat)
        await notices.approval_waiting(chat.id)
        return result

    heartbeat = Heartbeat(
        store,
        goals,
        Briefing(store, goals, bots.name),
        goal_check,
    )
    runner = RoutineRunner(
        store=store,
        bots=bots,
        is_answering=conversations.is_answering,
        execute_turn=run_routine,
        is_resting=people.is_resting,
        tasks={DREAMING_KIND: Dreaming(store, goals), HEARTBEAT_KIND: heartbeat},
    )
    goal_runs = GoalRuns(store, runner, heartbeat, bots, settings)
    goal_worker = GoalWorker(store, goals, goal_runs, settings.goal_runs_per_day, people.is_resting)
    curator_runner = CuratorRunner(
        store=store,
        settings=settings,
        agent_name=bots.name,
        model_factory=curator_model_factory,
        private_chats=private_chats,
    )

    # Läuft beim Start und beim Beenden der App: Routinen anlegen, die Verbindungen zu den Modellen
    # öffnen und den Zeitplan starten. Tests geben eigene Engines mit und brauchen keinen Zeitplan.
    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        for profile in list(profiles.values()):
            ensure_default_routines(
                store, profile.id, settings.dreaming_time, settings.heartbeat_time
            )
        if injected:
            holder.update(tracked(injected))
            yield
            await running.stop_all()
            await slack.stop()
            return
        path = str(settings.data_dir / "checkpoints.sqlite")
        async with AsyncSqliteSaver.from_conn_string(path) as checkpointer:
            holder.update(tracked(make_engines(settings, checkpointer)))
            collector = FalCollector(store, settings.data_dir, turns.apps)
            tasks = [asyncio.create_task(collector.run())]
            if settings.routines_enabled:
                tasks.append(
                    asyncio.create_task(
                        run_scheduler(
                            [runner, goal_worker, curator_runner], settings.routine_interval
                        )
                    )
                )
            slack.start()
            try:
                yield
            finally:
                await running.stop_all()
                await slack.stop()
                for task in tasks:
                    task.cancel()
                    with suppress(asyncio.CancelledError):
                        await task

    # Die Rechte gelten für alle Routen, auch für künftige: Entscheidend sind agent_id, chat_id und
    # group_id in der Adresse.
    app = FastAPI(
        title="Marketing Harness API",
        lifespan=lifespan,
        dependencies=[Depends(permissions)],
    )
    # Zuerst der Zugangscode, dann CORS außen herum: So kann der Browser auch ein 401 lesen.
    app.add_middleware(PersonMiddleware, people=people)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.web_origin],
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(setup_router(settings, provider_source, people, setup_model))
    app.include_router(update_router(Updates(update_files())))
    app.include_router(people_router(people, invitations, profiles, bots.name))
    app.include_router(skill_router(bots, store, builder_source))
    view = AgentView(settings.data_dir, store, people, profiles, turns, builder_source)
    app.include_router(colleague_router(people, view))
    app.include_router(
        agent_router(
            settings,
            store,
            people,
            profiles,
            bots,
            view,
            turns,
            conversations,
            groups,
            slack,
            goals,
            builder_source,
            working,
        )
    )
    app.include_router(workspace_router(settings.data_dir, bots, conversations))
    goal_view = GoalView(store, people, bots, goals, rights, goal_runs, goal_worker, view)
    app.include_router(
        goal_router(settings, store, bots, goals, rights, builder_source, goal_runs, goal_view)
    )
    app.include_router(
        company_goal_router(
            store,
            bots,
            goals,
            rights,
            GoalStart(goals, rights),
            builder_source,
            goal_runs,
            goal_view,
        )
    )
    app.include_router(routine_router(settings, store, bots, conversations, runner))
    app.include_router(knowledge_router(settings.data_dir, brand_source))
    app.include_router(learned_router(settings, store, people, bots, curator_runner))
    app.include_router(model_router(settings, store, bots, turns, provider_source))
    app.include_router(chat_router(store, people, bots, permissions, conversations, running))
    app.include_router(group_router(store, people, bots, groups, running))
    app.include_router(push_router(push))
    phone = PhoneAccess(settings.web_port, settings.port, settings.phone_url)
    app.include_router(phone_router(phone, people, invitations))
    app.include_router(invitation_router(invitations, people, phone))
    app.include_router(pc_router(phone, people))
    app.include_router(app_router(settings.data_dir, store, bots, catalog))
    if "slack" in catalog:
        app.include_router(slack_router(bots, people, store, slack, catalog["slack"]))
    app.state.routines = runner
    app.state.goal_runs = goal_runs
    app.state.goal_worker = goal_worker
    app.state.goal_check = goal_check
    app.state.conversations = conversations
    app.state.curator = curator_runner
    app.state.store = store
    app.state.push = push

    # Fehlertexte stehen im Code auf Deutsch und werden erst hier übersetzt, an einer Stelle für
    # alle.
    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        detail = exc.detail
        if isinstance(detail, str):
            detail = tr(detail, language_from(request))
        return JSONResponse({"detail": detail}, status_code=exc.status_code, headers=exc.headers)

    # Dasselbe für Eingaben, die schon an der Prüfung der Felder scheitern.
    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        language = language_from(request)
        errors: list[dict[str, Any]] = []
        for error in exc.errors():
            item = dict(error)
            message = item.get("msg")
            if isinstance(message, str):
                prefix = "Value error, "
                if message.startswith(prefix):
                    item["msg"] = prefix + tr(message[len(prefix) :], language)
                else:
                    item["msg"] = tr(message, language)
            errors.append(item)
        return JSONResponse(status_code=422, content={"detail": jsonable_encoder(errors)})

    # Damit prüft das Installationsskript, ob der Agent läuft. Geht ohne Zugangscode.
    @app.get("/api/health")
    def health() -> dict[str, object]:
        return {"status": "ok", "busy": any(turns > 0 for turns in working.values())}

    return app


def run() -> None:
    """Start the API with uvicorn (used by `uv run harness-api`)."""
    import os
    import sys

    import uvicorn

    settings = load_settings()
    host = os.environ.get("HARNESS_HOST", "127.0.0.1")
    # Ohne Zugangscode darf kein anderes Gerät an den Agent kommen.
    if host not in ("127.0.0.1", "localhost") and not settings.access_code:
        sys.exit("HARNESS_HOST braucht einen Zugangscode: bitte HARNESS_ACCESS_CODE setzen.")
    uvicorn.run("harness_api.main:create_app", factory=True, host=host, port=settings.port)
