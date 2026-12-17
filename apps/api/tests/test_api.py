import base64
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.config import Settings
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from tests.conftest import ScriptedModel, make_settings, scripted


@pytest.fixture
def model() -> ScriptedModel:
    return scripted()


@pytest.fixture
def client(settings: Settings, model: ScriptedModel) -> Iterator[TestClient]:
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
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
    assert all(a["model"] == {"provider": "opencode", "model": ""} for a in agents)


def test_conversation_streams_and_resumes(client: TestClient, tmp_path: Path) -> None:
    chat = client.post("/api/agents/kampagnen/chats").json()

    first = client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Plan A"})
    kinds = [kind for kind, _ in events(first)]
    assert kinds == ["text", "done"]
    assert "Fertig." in first.text

    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "weiter"})
    messages = client.get(f"/api/chats/{chat['id']}/messages").json()
    assert [m["content"] for m in messages] == [
        "Plan A",
        "Fertig.",
        "weiter",
        "Fertig.",
    ]
    assert client.get("/api/agents/kampagnen/chats").json()[0]["title"] == "Plan A"
    workspace = tmp_path / "agents" / "kampagnen"
    assert (workspace / "AGENTS.md").exists()
    assert (workspace / "skills" / "kampagnenplan" / "SKILL.md").exists()


def test_failed_turn_reports_error(
    client: TestClient, model: ScriptedModel, tmp_path: Path
) -> None:
    def replies() -> Iterator[AIMessage]:
        raise RuntimeError("boom")
        yield  # pragma: no cover - unreachable, keeps this a generator

    model.replies = replies()
    chat = client.post("/api/agents/visuals/chats").json()
    response = client.post(f"/api/chats/{chat['id']}/messages", json={"content": "fail"})
    kind, data = events(response)[-1]
    assert kind == "error" and "boom" in data
    assert client.get(f"/api/chats/{chat['id']}/messages").json()[-1]["error"]
    assert not (tmp_path / "private").exists()


def test_unknown_agent_is_404(client: TestClient) -> None:
    assert client.post("/api/agents/nope/chats").status_code == 404


def test_regenerate_replaces_last_answer(client: TestClient, model: ScriptedModel) -> None:
    chat = client.post("/api/agents/kampagnen/chats").json()
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Idee"})
    client.post(f"/api/chats/{chat['id']}/regenerate")
    messages = client.get(f"/api/chats/{chat['id']}/messages").json()
    assert [m["role"] for m in messages] == ["user", "assistant"]
    assert any("noch einmal neu" in str(m.content) for m in model.prompts[-1])


def test_rename_and_delete_all_chats(client: TestClient) -> None:
    chat = client.post("/api/agents/visuals/chats").json()
    renamed = client.patch(f"/api/chats/{chat['id']}", json={"title": "  Herbst  Kampagne "})
    assert renamed.json()["title"] == "Herbst Kampagne"
    client.delete("/api/agents/visuals/chats")
    assert client.get("/api/agents/visuals/chats").json() == []


def test_upload_lands_in_agent_folder(
    client: TestClient, model: ScriptedModel, tmp_path: Path
) -> None:
    chat = client.post("/api/agents/kampagnen/chats").json()
    data = base64.b64encode(b"Briefing").decode()
    upload = client.post(
        f"/api/chats/{chat['id']}/files", json={"name": "../brief.txt", "data": data}
    ).json()
    assert upload == {"path": "uploads/brief.txt", "name": "brief.txt"}
    assert (tmp_path / "agents" / "kampagnen" / "uploads" / "brief.txt").read_bytes() == b"Briefing"
    client.post(
        f"/api/chats/{chat['id']}/messages", json={"content": "Lies das", "files": [upload["path"]]}
    )
    user, answer = client.get(f"/api/chats/{chat['id']}/messages").json()
    assert user["content"] == "Lies das\n\nAnhang: brief.txt"
    assert answer["content"] == "Fertig."
    assert "./uploads/brief.txt" in str(model.prompts[-1][-1].content)


def test_reset_memory_recopies_template(client: TestClient, tmp_path: Path) -> None:
    chat = client.post("/api/agents/kampagnen/chats").json()
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "x"})
    memory = tmp_path / "agents" / "kampagnen" / "AGENTS.md"
    memory.write_text("gelernt", encoding="utf-8")
    assert client.post("/api/agents/kampagnen/memory/reset").status_code == 204
    assert not memory.exists()


def test_settings_defaults_and_key_repr() -> None:
    settings = make_settings(Path("x"), api_key="super-secret")
    assert settings.base_url == "https://opencode.ai/inference/go/openai/v1"
    assert settings.agent_model == "deepseek-v4.1-flash"
    assert "super-secret" not in repr(settings)
