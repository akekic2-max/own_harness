"""Agent engine built on Deep Agents (`create_deep_agent`).

Each agent runs on its own folder: `/AGENTS.md` is memory, `/skills/` holds skills and
`/subagents/<name>/` defines subagents, exactly like the Deep Agents examples.
"""

from collections.abc import AsyncIterator
from typing import Any

from deepagents import SubAgent, create_deep_agent
from deepagents.backends.filesystem import FilesystemBackend
from langchain_core.messages import AIMessage, AIMessageChunk
from langchain_core.tools import BaseTool
from langchain_mcp_adapters.client import MultiServerMCPClient
from langgraph.types import Checkpointer

from harness_api.engine.base import EngineEvent, McpServer, TurnRequest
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

    def build_agent(self, request: TurnRequest, mcp_tools: list[BaseTool]) -> Any:  # noqa: ANN401
        """Create the deep agent (a compiled LangGraph graph) for one team member."""
        config = request.profile.template.config
        return create_deep_agent(
            model=config.get("model_id") or self.model,
            tools=[*resolve_tools(config.get("tools", [])), *mcp_tools],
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
        labels = {**ACTIVITY_LABELS, **mcp_labels(request.mcp_servers)}
        try:
            mcp_tools = await load_mcp_tools(request.mcp_servers)
            agent = self.build_agent(request, mcp_tools)
            stream = agent.astream(
                {"messages": [{"role": "user", "content": request.message}]},
                {"configurable": {"thread_id": request.session_id}},
                stream_mode="messages",
            )
            async for chunk, metadata in stream:
                for event in events_from_chunk(chunk, metadata, labels):
                    yield event
        except Exception as error:  # noqa: BLE001 - shown to the user instead of crashing the stream
            yield EngineEvent("error", describe_error(error))
            return
        yield EngineEvent("done")


async def load_mcp_tools(servers: dict[str, McpServer]) -> list[BaseTool]:
    """Start the connected MCP servers and return their tools, prefixed with the server key."""
    if not servers:
        return []
    connections: dict[str, Any] = {key: adapter_connection(s.config) for key, s in servers.items()}
    client = MultiServerMCPClient(connections, tool_name_prefix=True)
    return await client.get_tools()


def adapter_connection(config: dict[str, Any]) -> dict[str, Any]:
    """Convert a neutral server config into a langchain-mcp-adapters connection."""
    if "url" in config:
        return {"transport": "streamable_http", "url": config["url"], "headers": config["headers"]}
    return {"transport": "stdio", **config}


def mcp_labels(servers: dict[str, McpServer]) -> dict[str, str]:
    """Map server-key prefixes to activity labels such as "Nutzt Notion"."""
    return {f"{key}_": f"Nutzt {server.name}" for key, server in servers.items()}


def label_for(tool: str, labels: dict[str, str]) -> str:
    """Return the activity label for a tool name, matching MCP prefixes too."""
    if tool in labels:
        return labels[tool]
    prefix = next((p for p in labels if p.endswith("_") and tool.startswith(p)), None)
    return labels[prefix] if prefix else "Arbeitet"


def events_from_chunk(
    chunk: object, metadata: dict[str, Any], labels: dict[str, str] = ACTIVITY_LABELS
) -> list[EngineEvent]:
    """Turn one streamed message chunk into events, ignoring subagents' inner messages."""
    if not isinstance(chunk, AIMessage) or "|" in metadata.get("checkpoint_ns", ""):
        return []
    calls = chunk.tool_call_chunks if isinstance(chunk, AIMessageChunk) else chunk.tool_calls
    events = [
        EngineEvent("activity", label_for(call["name"] or "", labels))
        for call in calls
        if call.get("name")
    ]
    events += [
        EngineEvent("activity", label_for(str(block.get("name")), labels))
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
