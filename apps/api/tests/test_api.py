from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from harness_api.config import API_ROOT, Settings
from harness_api.engine.claude_cli import ClaudeCliEngine
from harness_api.main import create_app

FAKE = Path(__file__).parent / "fake_claude.py"


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    settings = Settings(
        engine="claude_cli",
        claude_bin=str(FAKE),
        claude_model=None,
        data_dir=tmp_path,
        agents_file=API_ROOT / "agents.toml",
        web_origin="http://localhost:3000",
    )
    return TestClient(create_app(settings, ClaudeCliEngine(str(FAKE))))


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
    assert (tmp_path / "agents" / "kampagnen" / "CLAUDE.md").exists()


def test_failed_cli_reports_error(client: TestClient) -> None:
    chat = client.post("/api/agents/visuals/chats").json()
    response = client.post(f"/api/chats/{chat['id']}/messages", json={"content": "fail"})
    kind, data = events(response)[-1]
    assert kind == "error" and "boom" in data
    assert client.get(f"/api/chats/{chat['id']}/messages").json()[-1]["error"]


def test_unknown_agent_is_404(client: TestClient) -> None:
    assert client.post("/api/agents/nope/chats").status_code == 404
