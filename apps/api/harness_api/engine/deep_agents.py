"""Agent engine built on Deep Agents (`create_deep_agent`), one per model provider.

Each agent runs on its own folder: `/instructions.md` holds its fixed role, `/skills/` holds
skills, `/subagents/<name>/` defines subagents and `/memories/user/` holds the bot's own
memory. The backend routes `/wissen/` to the shared, read-only company knowledge folder,
`/ziele/<slug>/` to each goal the bot works on, and everything else to the bot's workspace, where
the role file, skills, subagents and knowledge stay read-only. The chat model comes from
`chat_models.chat_model`.
"""

import asyncio
import json
import logging
from collections.abc import AsyncIterator, Callable, Mapping
from datetime import timedelta
from pathlib import Path
from typing import Any

from deepagents import FilesystemPermission, SubAgent, create_deep_agent
from deepagents.backends import CompositeBackend, FilesystemBackend
from langchain.agents.middleware import AgentMiddleware, AgentState, before_agent
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, AIMessageChunk, ToolMessage
from langchain_core.runnables import RunnableConfig
from langchain_core.tools import BaseTool
from langchain_mcp_adapters.client import MultiServerMCPClient
from langgraph.runtime import Runtime
from langgraph.types import Checkpointer, Command

from harness_api import approvals, media
from harness_api.buffers import project_buffer_paths
from harness_api.chat_models import chat_model, provider_default
from harness_api.chatgpt_login import SIGN_IN_AGAIN
from harness_api.config import Settings
from harness_api.consult import (
    CONSULT_TOOL_NAME,
    MAX_ANSWER_CHARS,
    MAX_QUESTION_CHARS,
    ConsultService,
    is_failure_text,
)
from harness_api.engine.base import EngineEvent, McpServer, TurnRequest
from harness_api.fal_orders import ORDER_TOOL
from harness_api.goals import GOALS_PATH, goal_path
from harness_api.i18n import normalize_language, tr
from harness_api.knowledge import ensure_knowledge
from harness_api.model_access import CHATGPT, OPENCODE, ModelRef
from harness_api.openai_models import plan_problem
from harness_api.plans import PlanError
from harness_api.routine_offer import OFFER_TOOL_NAME
from harness_api.workspace import SubagentInfo, list_subagents

MEMORY_PATHS = [
    "/instructions.md",
    "/wissen/organization_memory.md",
    "/wissen/markenprofil.md",
    "/memories/user/AGENTS.md",
    # So kennt der Bot auch die Notizen von heute.
    "/memories/user/buffer.md",
]
# Am alten Ort der Ziele darf kein Bot mehr eines anlegen: Dort gälte es sofort als gestartet, ohne
# dass jemand zustimmt.
PROTECTED_PATHS = [
    "/instructions.md",
    "/agent.json",
    "/skills/**",
    "/subagents/**",
    "/wissen/**",
    "/memories/user/goals/**",
]
AUTH_ERROR_MARKERS = (
    "api_key",
    "api key",
    "opencode_api_key",
    "missing credentials",
    "unauthorized",
    "authentication",
    "401",
)
API_KEY_HINT = "Kein gültiger API-Schlüssel. Bitte in den Einstellungen unter „Modelle“ eintragen."
# Ohne Grenze wartet der Bot für immer, wenn eine App eine Antwort schuldig bleibt. Ein Bild oder
# Video darf dagegen ein paar Minuten dauern.
APP_LOAD_SECONDS = 60.0
APP_CALL_LIMIT = timedelta(minutes=10)
APPROVAL_GONE = "Diese Freigabe ist nicht mehr offen."
NO_SUBSCRIPTION_HINT = (
    "Dein OpenCode-Schlüssel hat kein aktives Go-Abo. Abo prüfen oder OPENCODE_BASE_URL ändern."
)

ACTIVITY_LABELS = {
    "write_todos": "Plant die nächsten Schritte",
    "read_file": "Liest eine Datei",
    "write_file": "Schreibt eine Datei",
    "edit_file": "Aktualisiert eine Datei",
    "ls": "Durchsucht Dateien",
    "glob": "Durchsucht Dateien",
    "grep": "Durchsucht Dateien",
    "task": "Gibt eine Teilaufgabe ab",
    "wissen_melden": "Meldet eine Wissenslücke",
    "ziel_update": "Meldet Fortschritt zu einem Ziel",
    "ziel_auftrag": "Gibt einem anderen Bot eine Aufgabe",
    OFFER_TOOL_NAME: "Macht dir einen Vorschlag",
}
ACTIVITY_LABELS_EN = {
    "write_todos": "Plans the next steps",
    "read_file": "Reads a file",
    "write_file": "Writes a file",
    "edit_file": "Updates a file",
    "ls": "Searches files",
    "glob": "Searches files",
    "grep": "Searches files",
    "task": "Assigns a subtask",
    "wissen_melden": "Reports a knowledge gap",
    "ziel_update": "Reports progress on a goal",
    "ziel_auftrag": "Gives another bot a task",
    OFFER_TOOL_NAME: "Makes you a suggestion",
}


# Gilt für jede Engine, damit ein Bot nach einem Wechsel des Modells dasselbe weiß.
def known_paths(request: TurnRequest) -> list[str]:
    """Return the files a bot always has in its prompt."""
    goals = [goal_path(slug) for slug in request.goals]
    if request.foreign:
        return [*(path for path in MEMORY_PATHS if not path.startswith("/memories/")), *goals]
    return [*MEMORY_PATHS, *goals, *project_buffer_paths(request.workspace)]


def activity_labels(language: str | None = "de") -> dict[str, str]:
    """Return the activity labels in the requested UI language."""
    return ACTIVITY_LABELS_EN if normalize_language(language) == "en" else ACTIVITY_LABELS


# Tools from agent.json that need server-side support; none are offered right now.
KNOWN_TOOLS: dict[str, dict[str, Any]] = {}

ModelFactory = Callable[[str, str, str | None], BaseChatModel]

logger = logging.getLogger(__name__)


def protected_write_permissions() -> list[FilesystemPermission]:
    """Deny agents and subagents writes to instructions, skills, subagents and knowledge."""
    return [
        FilesystemPermission(operations=["write"], paths=PROTECTED_PATHS, mode="deny"),
    ]


# Fragt der Bot einer anderen Person, reicht eine Bitte um Diskretion im Auftrag nicht. Die erste
# passende Regel gilt, darum stehen die Ausnahmen vor dem Verbot.
def _shared_reads_only() -> list[FilesystemPermission]:
    """Let a bot read only what everyone in the company may read, and its own skills."""
    shared = ["/wissen", "/wissen/**", GOALS_PATH, f"{GOALS_PATH}/**", "/skills", "/skills/**"]
    return [
        FilesystemPermission(operations=["read"], paths=shared, mode="allow"),
        FilesystemPermission(operations=["read"], paths=["/", "/**"], mode="deny"),
    ]


# Nur die Ziele des Bots werden eingehängt, jedes einzeln. Von anderen Zielen erfährt er so nichts.
def agent_backend(workspace: Path, data_dir: Path, goals: Mapping[str, Path]) -> CompositeBackend:
    """Route knowledge and goals to shared storage and everything else to the bot's workspace."""
    ensure_knowledge(data_dir)
    return CompositeBackend(
        default=FilesystemBackend(root_dir=workspace, virtual_mode=True),
        routes={
            "/wissen/": FilesystemBackend(root_dir=data_dir / "wissen", virtual_mode=True),
            **{
                f"{GOALS_PATH}/{slug}/": FilesystemBackend(root_dir=folder, virtual_mode=True)
                for slug, folder in goals.items()
            },
        },
    )


# Der Inhalt zu `known_paths`, für beide Engines gleich gelesen.
def known_files(request: TurnRequest, data_dir: Path) -> dict[str, str]:
    """Return the text of each file a bot always has in its prompt, by path."""
    paths = known_paths(request)
    files = agent_backend(request.workspace, data_dir, request.goals).download_files(paths)
    return {
        path: file.content.decode("utf-8")
        for path, file in zip(paths, files, strict=True)
        if file.content is not None
    }


# Deep Agents lädt Gedächtnis und Ziele nur einmal je Chat. Ein laufender Chat wüsste sonst nichts
# von einem Ziel, das später dazukommt. „memory_contents“ ist der Name, unter dem Deep Agents sie
# ablegt; ändert er sich dort, meldet es der Test `test_running_chat_knows_a_goal_added_later`.
def _fresh_memory(request: TurnRequest, data_dir: Path) -> AgentMiddleware[Any, Any]:
    """Return a step that reads memory and goals again at the start of every turn."""

    @before_agent
    def load_again(state: AgentState[Any], runtime: Runtime[Any]) -> dict[str, Any]:
        del state, runtime
        return {"memory_contents": known_files(request, data_dir)}

    return load_again


def resolve_tools(names: list[str]) -> list[dict[str, Any]]:
    """Map tool names from agent.json to tool definitions."""
    unknown = [name for name in names if name not in KNOWN_TOOLS]
    if unknown:
        msg = f"Unknown tools in agent.json: {', '.join(unknown)}"
        raise ValueError(msg)
    return [KNOWN_TOOLS[name] for name in names]


def plain_model_id(value: object) -> str | None:
    """Return a plain OpenCode model id, ignoring empty values and `provider:model` forms."""
    if not isinstance(value, str):
        return None
    model_id = value.strip()
    if not model_id or ":" in model_id or any(ch.isspace() for ch in model_id):
        return None
    return model_id


def resolve_model_id(request_model: str | None, template_model: object, default_model: str) -> str:
    """Choose the model id: per-agent choice, plain template `model_id`, else default."""
    return plain_model_id(request_model) or plain_model_id(template_model) or default_model


class DeepAgentsEngine:
    """Run agent turns on a Deep Agents graph with an OpenCode chat model."""

    def __init__(
        self,
        settings: Settings,
        checkpointer: Checkpointer,
        model_factory: ModelFactory | None = None,
        provider: str = OPENCODE,
    ) -> None:
        """Create the engine.

        Args:
            settings: Data folder with the saved keys, and the OpenCode defaults.
            checkpointer: Where conversation state is kept between turns.
            model_factory: Builds a chat model for a model id and thread id; tests inject
                a scripted model here.
            provider: Whose models this engine runs.

        """
        self.settings = settings
        self.provider = provider
        self.checkpointer = checkpointer
        self.model_factory = model_factory or self._provider_model

    def _provider_model(
        self, model_id: str, thread_id: str, effort: str | None = None
    ) -> BaseChatModel:
        """Build this provider's chat model."""
        return chat_model(self.settings, ModelRef(self.provider, model_id), thread_id, effort)

    def build_model(
        self, model_id: str, thread_id: str, effort: str | None = None
    ) -> BaseChatModel:
        """Build the chat model for one model id, conversation thread and thinking effort."""
        return self.model_factory(model_id, thread_id, effort)

    def build_agent(self, request: TurnRequest, mcp_tools: list[BaseTool]) -> Any:  # noqa: ANN401
        """Create the deep agent (a compiled LangGraph graph) for one team member."""
        config = request.profile.template.config
        # Die Vorlagen nennen OpenCode-Modelle, bei anderen Anbietern gibt es sie nicht.
        template_model = config.get("model_id") if self.provider == OPENCODE else None
        fallback = provider_default(self.settings, self.provider)
        model_id = resolve_model_id(request.model, template_model, fallback)
        model = self.build_model(model_id, request.thread_id, request.effort)
        permissions = protected_write_permissions()
        if request.locked_goals:
            permissions.append(
                FilesystemPermission(
                    operations=["write"],
                    # Auch die Kurzform ohne Ordner, denn sie ersetzt das Ziel genauso.
                    paths=[
                        path
                        for slug in sorted(request.locked_goals)
                        for path in (goal_path(slug), f"{GOALS_PATH}/{slug}.md")
                    ],
                    mode="deny",
                )
            )
        if request.consulted_by is not None:
            permissions = [
                *permissions,
                FilesystemPermission(
                    operations=["write"],
                    paths=["/memories/**", f"{GOALS_PATH}/**"],
                    mode="deny",
                ),
            ]
        if request.foreign:
            permissions = [*permissions, *_shared_reads_only()]
        consult = request.consult if request.consulted_by is None else None
        exempt = {
            f"{key}_{name}"
            for key, server in request.mcp_servers.items()
            for name in server.no_approval
        }
        gated = [
            tool.name
            for tool in mcp_tools
            if tool.name not in exempt and approvals.needs_approval(tool)
        ]
        blocked: list[str] = []
        if not request.can_approve:
            blocked = [name for name in gated if name not in request.allowed_tools]
            mcp_tools = [tool for tool in mcp_tools if tool.name not in blocked]
            gated = []
        tools: list[Any] = [*resolve_tools(config.get("tools", [])), *mcp_tools]
        if request.flags is not None:
            tools.append(request.flags)
        tools.extend(request.goal_tools)
        if consult is not None:
            tools.append(consult.tool(request.profile))
        system_prompt = request.profile.system_prompt()
        if consult is not None:
            system_prompt = f"{system_prompt}\n\n{consult.prompt(request.profile.owner)}"
        for server in request.mcp_servers.values():
            if server.hint:
                system_prompt = f"{system_prompt}\n\n## {server.name}\n\n{server.hint}"
        if request.orders is not None and (ordered := request.orders.prompt()):
            system_prompt = f"{system_prompt}\n\n{ordered}"
        # Always-allowed tools pause too and are answered in `run`: the set of paused tools
        # must not change between a pause and its resume.
        pauses = approvals.interrupt_config({*gated, *request.paused_tools})
        # Das Angebot, etwas täglich zu erledigen, hält immer an: Ohne Ja der Person läuft nichts.
        if request.routine_offers is not None:
            tools.append(request.routine_offers.tool())
            system_prompt = f"{system_prompt}\n\n{request.routine_offers.prompt()}"
            pauses[OFFER_TOOL_NAME] = request.routine_offers.pause
        if gated:
            system_prompt = f"{system_prompt}\n\n{approvals.APPROVAL_PROMPT}"
        if blocked:
            unavailable = approvals.UNAVAILABLE_PROMPT.format(tools=", ".join(blocked))
            system_prompt = f"{system_prompt}\n\n{unavailable}"
        backend = agent_backend(request.workspace, self.settings.data_dir, request.goals)
        return create_deep_agent(
            model=model,
            tools=tools,
            system_prompt=system_prompt,
            backend=backend,
            memory=known_paths(request),
            middleware=[_fresh_memory(request, self.settings.data_dir)],
            permissions=permissions,
            skills=["/skills/"],
            subagents=[
                self._subagent(
                    info,
                    model,
                    model_id,
                    request.thread_id,
                    permissions,
                    request.effort,
                )
                for info in list_subagents(request.workspace)
            ],
            interrupt_on=pauses or None,
            checkpointer=self.checkpointer,
            name=request.profile.id,
        )

    def _subagent(
        self,
        info: SubagentInfo,
        model: BaseChatModel,
        model_id: str,
        thread_id: str,
        permissions: list[FilesystemPermission],
        effort: str | None,
    ) -> SubAgent:
        """Describe a subagent; it shares model and effort unless it names another model."""
        override = plain_model_id(info.model) if self.provider == OPENCODE else None
        sub_model = (
            self.build_model(override, thread_id, effort if override == model_id else None)
            if override
            else model
        )
        return {
            "name": info.name,
            "description": info.description,
            "system_prompt": info.instructions,
            "tools": resolve_tools(info.tools),
            "model": sub_model,
            "permissions": permissions,
        }

    async def run(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        """Run one turn and stream the main agent's text, tool activity and media."""
        language = normalize_language(request.language)
        labels = {**activity_labels(language), **mcp_labels(request.mcp_servers, language)}
        consult = request.consult if request.consulted_by is None else None
        tracker = ConsultTracker(consult)
        answer: list[str] = []
        pending: set[asyncio.Task[media.SavedMedia | None]] = set()
        seen: set[str] = set()
        read_only_tools: set[str] = set()

        def schedule(content: object, tool: str = "") -> None:
            """Start saving newly created media without blocking the text stream."""
            refs = media.extract_tool_media(content, request.workspace)
            created = (
                media.created_media(refs, tool, read_only=tool in read_only_tools)
                if fills_library(tool, request.mcp_servers)
                else []
            )
            for ref in refs:
                key = media.media_key(ref)
                if not key or key in seen:
                    continue
                # Auch Übersprungenes merken: Nennt der Bot einen Treffer später in seiner
                # Antwort, soll das Bild nicht doch noch in der Bibliothek landen.
                seen.add(key)
                if ref in created:
                    pending.add(asyncio.create_task(media.save_media(ref, request.workspace)))

        def completed_events() -> list[EngineEvent]:
            """Return events for media saves that finished since the last check."""
            events: list[EngineEvent] = []
            for task in list(pending):
                if not task.done():
                    continue
                pending.discard(task)
                saved = _task_result(task)
                if saved is not None:
                    events.append(_media_event(saved))
            return events

        try:
            mcp_tools = await load_mcp_tools(request.mcp_servers)
            if request.orders is not None:
                mcp_tools = request.orders.protect(mcp_tools)
            read_only_tools.update(
                tool.name for tool in mcp_tools if not approvals.needs_approval(tool)
            )
            agent = self.build_agent(request, mcp_tools)
            thread: RunnableConfig = {"configurable": {"thread_id": request.thread_id}}
            # „None“ lädt die Skills neu. Sonst kennt ein laufender Chat nur die von seinem Beginn.
            turn_input: Any = {
                "messages": [{"role": "user", "content": request.message}],
                "skills_metadata": None,
            }
            if request.decisions is not None:
                interrupts = (await agent.aget_state(thread)).interrupts
                if not interrupts:
                    yield EngineEvent("error", tr(APPROVAL_GONE, language))
                    return
                turn_input = Command(
                    resume=approvals.resume_value(
                        interrupts, request.decisions, request.allowed_tools
                    )
                )
            cards: list[dict[str, Any]] = []
            while turn_input is not None:
                stream = agent.astream(turn_input, thread, stream_mode="messages")
                async for chunk, metadata in stream:
                    if isinstance(chunk, ToolMessage) and "|" not in metadata.get(
                        "checkpoint_ns", ""
                    ):
                        schedule(chunk.content, chunk.name or "")
                    for event in tracker.events(chunk, metadata):
                        yield event
                    for event in events_from_chunk(chunk, metadata, labels, language):
                        if event.kind == "text":
                            answer.append(event.text)
                        yield event
                    for event in completed_events():
                        yield event
                turn_input = None
                interrupts = (await agent.aget_state(thread)).interrupts
                cards = [
                    approvals.approval_card(
                        identifier,
                        action,
                        {key: server.name for key, server in request.mcp_servers.items()},
                        mcp_tools,
                    )
                    for identifier, action in approvals.paused_actions(interrupts)
                    if action["name"] not in request.allowed_tools
                ]
                for card in cards:
                    if card["tool"] == ORDER_TOOL and request.orders is not None:
                        card["warning"] = request.orders.warning()
                if interrupts and not cards:
                    turn_input = Command(
                        resume=approvals.resume_value(interrupts, {}, request.allowed_tools)
                    )
            schedule("".join(answer))
            while pending:
                done, _ = await asyncio.wait(set(pending), return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    pending.discard(task)
                    saved = _task_result(task)
                    if saved is not None:
                        yield _media_event(saved)
            for card in cards:
                yield EngineEvent("approval", data=card)
        except Exception as error:  # noqa: BLE001 - shown to the user instead of crashing the stream
            yield EngineEvent("error", describe_error(error, language, self.provider))
            return
        finally:
            for task in pending:
                task.cancel()
        yield EngineEvent("done")


def _task_result(task: asyncio.Task[media.SavedMedia | None]) -> media.SavedMedia | None:
    """Return a finished media task's result, logging and ignoring failures."""
    try:
        return task.result()
    except Exception:  # noqa: BLE001 - a failed media save must not break the turn
        logger.warning("Saving generated media failed", exc_info=True)
        return None


def _media_event(saved: media.SavedMedia) -> EngineEvent:
    """Build the engine event announcing a saved image or video."""
    return EngineEvent("media", data={"path": saved.path, "kind": saved.kind, "name": saved.name})


async def load_mcp_tools(servers: dict[str, McpServer]) -> list[BaseTool]:
    """Start the connected MCP servers and return their tools, prefixed with the server key."""
    if not servers:
        return []
    connections: dict[str, Any] = {key: adapter_connection(s.config) for key, s in servers.items()}
    client = MultiServerMCPClient(connections, tool_name_prefix=True)

    # Jede App hat ihre eigene Grenze, damit die Meldung die richtige App nennt.
    async def load(key: str, server: McpServer) -> list[BaseTool]:
        try:
            async with asyncio.timeout(APP_LOAD_SECONDS):
                return await client.get_tools(server_name=key)
        except TimeoutError as error:
            msg = f"{server.name} antwortet nicht. Bitte versuche es später noch einmal."
            raise RuntimeError(msg) from error

    loaded = await asyncio.gather(*(load(key, server) for key, server in servers.items()))
    return [tool for tools in loaded for tool in tools if is_offered(tool.name, servers)]


def app_of(tool: str, servers: dict[str, McpServer]) -> tuple[McpServer | None, str]:
    """Return the app a prefixed tool belongs to and the tool's own name."""
    key = max((k for k in servers if tool.startswith(f"{k}_")), key=len, default="")
    return servers.get(key), tool.removeprefix(f"{key}_")


def is_offered(tool: str, servers: dict[str, McpServer]) -> bool:
    """Return whether the agent gets this tool, as its app defines it."""
    server, name = app_of(tool, servers)
    return server is None or not server.tools or name in server.tools


def adapter_connection(config: dict[str, Any]) -> dict[str, Any]:
    """Convert a neutral server config into a langchain-mcp-adapters connection."""
    limits = {"session_kwargs": {"read_timeout_seconds": APP_CALL_LIMIT}}
    if "url" in config:
        remote = {"url": config["url"], "headers": config["headers"]}
        return {"transport": "streamable_http", **remote, **limits}
    return {"transport": "stdio", **config, **limits}


# Manche Apps zeigen auch bei Modellen und Beispielen Bilder. Die hat der Bot nicht erstellt.
def fills_library(tool: str, servers: dict[str, McpServer]) -> bool:
    """Return whether media from this tool may go into the library, as its app defines it."""
    server, name = app_of(tool, servers)
    return server is None or not server.library_tools or name in server.library_tools


def mcp_labels(servers: dict[str, McpServer], language: str | None = "de") -> dict[str, str]:
    """Map server-key prefixes to activity labels such as "Nutzt Notion" or "Uses Notion"."""
    return {f"{key}_": tr(f"Nutzt {server.name}", language) for key, server in servers.items()}


def label_for(tool: str, labels: dict[str, str], language: str | None = "de") -> str:
    """Return the activity label for a tool name, matching MCP prefixes too."""
    if tool in labels:
        return labels[tool]
    prefix = next((p for p in labels if p.endswith("_") and tool.startswith(p)), None)
    return labels[prefix] if prefix else tr("Arbeitet", language)


def events_from_chunk(
    chunk: object,
    metadata: dict[str, Any],
    labels: dict[str, str] | None = None,
    language: str | None = "de",
) -> list[EngineEvent]:
    """Turn one streamed message chunk into events, ignoring subagents' inner messages."""
    if not isinstance(chunk, AIMessage) or "|" in metadata.get("checkpoint_ns", ""):
        return []
    active_labels = labels if labels is not None else activity_labels(language)
    calls = chunk.tool_call_chunks if isinstance(chunk, AIMessageChunk) else chunk.tool_calls
    events = [
        EngineEvent("activity", label_for(call["name"] or "", active_labels, language))
        for call in calls
        if call.get("name") and call["name"] != CONSULT_TOOL_NAME
    ]
    if chunk.text:
        events.append(EngineEvent("text", chunk.text))
    return events


class ConsultTracker:
    """Follow frage_bot calls in the main stream and emit consult events."""

    def __init__(self, consult: ConsultService | None) -> None:
        """Track frage_bot calls for one turn; without a service no events are emitted."""
        self.consult = consult
        self.calls: dict[str, dict[str, str]] = {}
        self.pending: dict[str, dict[str, str]] = {}

    def events(self, chunk: object, metadata: dict[str, Any]) -> list[EngineEvent]:
        """Return consult events for one streamed chunk of the main agent."""
        if self.consult is None or "|" in metadata.get("checkpoint_ns", ""):
            return []
        if isinstance(chunk, ToolMessage):
            return self._result_events(chunk)
        if isinstance(chunk, AIMessage):
            return self._call_events(chunk)
        return []

    def _call_events(self, chunk: AIMessage) -> list[EngineEvent]:
        """Emit running events for complete or streamed frage_bot tool calls."""
        if isinstance(chunk, AIMessageChunk) and chunk.tool_call_chunks:
            return self._streaming_calls(chunk)
        events: list[EngineEvent] = []
        for call in chunk.tool_calls:
            if call.get("name") != CONSULT_TOOL_NAME:
                continue
            args = call.get("args")
            parsed = args if isinstance(args, dict) else {}
            event = self._start(str(call.get("id") or ""), parsed)
            if event is not None:
                events.append(event)
        return events

    def _streaming_calls(self, chunk: AIMessageChunk) -> list[EngineEvent]:
        """Collect fragmented frage_bot tool-call arguments and emit when complete."""
        events: list[EngineEvent] = []
        for part in chunk.tool_call_chunks:
            index = str(part.get("index", 0))
            entry = self.pending.setdefault(index, {"id": "", "name": "", "args": ""})
            if part.get("id") and str(part["id"]) != entry["id"]:
                # A new id at this index starts a new tool call (indices restart per message).
                entry = {"id": str(part["id"]), "name": "", "args": ""}
                self.pending[index] = entry
            if part.get("name"):
                entry["name"] = str(part["name"])
            fragment = part.get("args")
            if isinstance(fragment, str):
                entry["args"] += fragment
            if entry["name"] != CONSULT_TOOL_NAME or entry["id"] in self.calls:
                continue
            # Ohne Angaben ist noch offen, welcher Bot gefragt wird. Manche Modelle schicken sie
            # erst nach dem Namen des Werkzeugs, und leer gelesen stünde im Chat nur „?“. Dann
            # schlägt das Lesen fehl, und der nächste Teil wird abgewartet.
            try:
                parsed = json.loads(entry["args"])
            except json.JSONDecodeError:
                continue
            if not isinstance(parsed, dict):
                continue
            event = self._start(entry["id"], parsed)
            if event is not None:
                events.append(event)
        return events

    def _start(self, call_id: str, args: dict[str, Any]) -> EngineEvent | None:
        """Register a frage_bot call and return its running consult event."""
        if call_id in self.calls or self.consult is None:
            return None
        bot = str(args.get("bot") or "")
        question = str(args.get("frage") or "")
        target = self.consult.resolve(bot)
        info = {
            "id": call_id,
            "agent_id": target.id if target is not None else "",
            "name": target.name if target is not None else (bot.strip() or "?"),
            "question": question[:MAX_QUESTION_CHARS],
        }
        self.calls[call_id] = info
        return EngineEvent("consult", data={**info, "status": "running"})

    def _result_events(self, chunk: ToolMessage) -> list[EngineEvent]:
        """Return running (if missed) and finished events for a frage_bot tool result."""
        call_id = str(chunk.tool_call_id or "")
        events: list[EngineEvent] = []
        info = self.calls.get(call_id)
        if info is None:
            pending = next(
                (
                    item
                    for item in self.pending.values()
                    if item["id"] == call_id and item["name"] == CONSULT_TOOL_NAME
                ),
                None,
            )
            if pending is None:
                return []
            try:
                parsed = json.loads(pending["args"] or "{}")
            except json.JSONDecodeError:
                parsed = {}
            start = self._start(call_id, parsed if isinstance(parsed, dict) else {})
            if start is not None:
                events.append(start)
            info = self.calls.get(call_id)
            if info is None:
                return events
        self.calls.pop(call_id, None)
        content = chunk.content
        text = content if isinstance(content, str) else json.dumps(content, ensure_ascii=False)
        failed = getattr(chunk, "status", "success") == "error" or is_failure_text(text)
        data = {
            **info,
            "answer": text[:MAX_ANSWER_CHARS],
            "status": "error" if failed else "done",
        }
        events.append(EngineEvent("consult", data=data))
        return events


def describe_error(error: Exception, language: str | None = "de", provider: str = OPENCODE) -> str:
    """Return a short error message for the chat in the UI language; never includes credentials."""
    text = str(error)
    if isinstance(error, PlanError):
        return tr(text, language)
    if problem := plan_problem(text):
        return tr(problem, language)
    if "entitlementerror" in text.lower() or "subscription required" in text.lower():
        return tr(NO_SUBSCRIPTION_HINT, language)
    if any(marker in text.lower() for marker in AUTH_ERROR_MARKERS):
        return tr(SIGN_IN_AGAIN if provider == CHATGPT else API_KEY_HINT, language)
    return tr(f"Der Agent ist auf einen Fehler gestoßen: {text}", language)
