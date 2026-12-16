"""Agent engine built on Deep Agents (`create_deep_agent`).

Each agent runs on its own folder: `/AGENTS.md` is memory, `/skills/` holds skills and
`/subagents/<name>/` defines subagents, exactly like the Deep Agents examples.
"""

from collections.abc import AsyncIterator
from typing import Any

from deepagents import SubAgent, create_deep_agent
from deepagents.backends.filesystem import FilesystemBackend
from langchain_core.messages import AIMessage, AIMessageChunk
from langgraph.types import Checkpointer

from harness_api.engine.base import EngineEvent, TurnRequest
from harness_api.workspace import SubagentInfo, list_subagents

ACTIVITY_LABELS = {
    "write_todos": "Plant die nächsten Schritte",
    "read_file": "Liest eine Datei",
    "write_file": "Schreibt eine Datei",
    "edit_file": "Aktualisiert eine Datei",
    "ls": "Durchsucht Dateien",
    "glob": "Durchsucht Dateien",
    "grep": "Durchsucht Dateien",
    "task": "Gibt eine Teilaufgabe ab",
    "web_search": "Sucht im Web",
}

WEB_SEARCH_TOOL = {"type": "web_search_20250305", "name": "web_search", "max_uses": 8}
KNOWN_TOOLS: dict[str, dict[str, Any]] = {"web_search": WEB_SEARCH_TOOL}


def resolve_tools(names: list[str]) -> list[dict[str, Any]]:
    """Map tool names from agent.json to tool definitions."""
    unknown = [name for name in names if name not in KNOWN_TOOLS]
    if unknown:
        msg = f"Unknown tools in agent.json: {', '.join(unknown)}"
        raise ValueError(msg)
    return [KNOWN_TOOLS[name] for name in names]


class DeepAgentsEngine:
    """Run agent turns with a Deep Agents graph and a shared checkpointer."""

    def __init__(self, model: str, checkpointer: Checkpointer) -> None:
        """Create the engine.

        Args:
            model: Default model in `provider:model-id` form; agent.json may override it.
            checkpointer: Where conversation state is kept between turns.

        """
        self.model = model
        self.checkpointer = checkpointer

    def build_agent(self, request: TurnRequest) -> Any:  # noqa: ANN401 - compiled LangGraph graph
        """Create the deep agent for one team member from its folder."""
        config = request.profile.template.config
        return create_deep_agent(
            model=config.get("model_id") or self.model,
            tools=resolve_tools(config.get("tools", [])),
            system_prompt=request.profile.system_prompt(),
            backend=FilesystemBackend(root_dir=request.workspace, virtual_mode=True),
            memory=["/AGENTS.md"],
            skills=["/skills/"],
            subagents=[self._subagent(s) for s in list_subagents(request.workspace)],
            checkpointer=self.checkpointer,
            name=request.profile.id,
        )

    def _subagent(self, info: SubagentInfo) -> SubAgent:
        spec: SubAgent = {
            "name": info.name,
            "description": info.description,
            "system_prompt": info.instructions,
            "tools": resolve_tools(info.tools),
        }
        if info.model:
            spec["model"] = info.model
        return spec

    async def run(self, request: TurnRequest) -> AsyncIterator[EngineEvent]:
        """Run one turn and stream the main agent's text and tool activity."""
        try:
            agent = self.build_agent(request)
            stream = agent.astream(
                {"messages": [{"role": "user", "content": request.message}]},
                {"configurable": {"thread_id": request.session_id}},
                stream_mode="messages",
            )
            async for chunk, metadata in stream:
                for event in events_from_chunk(chunk, metadata):
                    yield event
        except Exception as error:  # noqa: BLE001 - shown to the user instead of crashing the stream
            yield EngineEvent("error", describe_error(error))
            return
        yield EngineEvent("done")


def events_from_chunk(chunk: object, metadata: dict[str, Any]) -> list[EngineEvent]:
    """Turn one streamed message chunk into events, ignoring subagents' inner messages."""
    if not isinstance(chunk, AIMessage) or "|" in metadata.get("checkpoint_ns", ""):
        return []
    calls = chunk.tool_call_chunks if isinstance(chunk, AIMessageChunk) else chunk.tool_calls
    events = [
        EngineEvent("activity", ACTIVITY_LABELS.get(call["name"] or "", "Arbeitet"))
        for call in calls
        if call.get("name")
    ]
    events += [
        EngineEvent("activity", ACTIVITY_LABELS.get(str(block.get("name")), "Arbeitet"))
        for block in chunk.content
        if isinstance(block, dict) and block.get("type") == "server_tool_use" and block.get("name")
    ]
    if chunk.text:
        events.append(EngineEvent("text", chunk.text))
    return events


def describe_error(error: Exception) -> str:
    """Return a short German error message for the chat."""
    text = str(error)
    if "api_key" in text.lower() or "ANTHROPIC_API_KEY" in text:
        return "Kein gültiger API-Schlüssel. Bitte ANTHROPIC_API_KEY in apps/api/.env setzen."
    return f"Der Agent ist auf einen Fehler gestoßen: {text}"
