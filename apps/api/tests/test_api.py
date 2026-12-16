import json
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from harness_api.config import Settings
from harness_api.engine.claude_cli import ClaudeCliEngine
from harness_api.main import create_app


@pytest.fixture
def client(settings: Settings) -> Iterator[TestClient]:
    engine = ClaudeCliEngine(settings.claude_bin)
    with TestClient(create_app(settings, engine)) as test_client:
        yield test_client


def events(response) -> list[tuple[str, str]]:
    out = []
    for block in response.text.strip().split("\n\n"):
        lines = dict(line.split(": ", 1) for line in block.splitlines())
        out.append((lines["event"], lines["data"]))
    return out


def test_lists_agents_from_profiles(client: TestClient) -> None:
    agents = client.get("/api/agents").json()
    assert [a["template"]["label"] for a in agents] == [
        "Kampagnen",
        "Konkurrenzanalyse",
        "Visuals",
    ]


def test_conversation_streams_and_resumes(client: TestClient, tmp_path: Path) -> None:
    chat = client.post("/api/agents/kampagnen/chats").json()

    first = client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Plan A"})
    kinds = [kind for kind, _ in events(first)]
    assert kinds == ["text", "text", "activity", "done"]

    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "weiter"})
    messages = client.get(f"/api/chats/{chat['id']}/messages").json()
    assert [m["content"] for m in messages] == [
        "Plan A",
        "Hallo (new): Plan A",
        "weiter",
        "Hallo (resume): weiter",
    ]
    assert client.get("/api/agents/kampagnen/chats").json()[0]["title"] == "Plan A"
    workspace = tmp_path / "agents" / "kampagnen"
    assert (workspace / "AGENTS.md").exists()
    assert (workspace / "skills" / "kampagnenplan" / "SKILL.md").exists()


def test_failed_cli_reports_error(client: TestClient) -> None:
    chat = client.post("/api/agents/visuals/chats").json()
    response = client.post(f"/api/chats/{chat['id']}/messages", json={"content": "fail"})
    kind, data = events(response)[-1]
    assert kind == "error" and "boom" in data
    assert client.get(f"/api/chats/{chat['id']}/messages").json()[-1]["error"]


def test_unknown_agent_is_404(client: TestClient) -> None:
    assert client.post("/api/agents/nope/chats").status_code == 404


def test_cli_gets_folder_subagents_and_skills(tmp_path: Path) -> None:
    from harness_api.engine.base import TurnRequest
    from harness_api.engine.claude_cli import ClaudeCliEngine
    from harness_api.profiles import load_profiles
    from harness_api.workspace import prepare_workspace
    from tests.conftest import make_settings

    settings = make_settings(tmp_path)
    profile = load_profiles(settings.team_file, settings.templates_dir)["konkurrenz"]
    request = TurnRequest(profile, prepare_workspace(tmp_path, profile), "s", False, "hi")
    command = ClaudeCliEngine().build_command(request)

    agents = json.loads(command[command.index("--agents") + 1])
    assert "WebSearch" in agents["web-recherche"]["tools"]
    prompt = command[command.index("--append-system-prompt") + 1]
    assert "Konkurrenzanalyse-Agent" in prompt and "wettbewerber-vergleich" in prompt
