"""Switching between Claude, ChatGPT (Codex CLI) and OpenCode Go, plus chat actions."""

import base64
import json
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from harness_api.config import Settings
from harness_api.engine.base import McpServer, TurnRequest
from harness_api.engine.claude_cli import ClaudeCliEngine
from harness_api.engine.codex_cli import CodexCliEngine, token_env
from harness_api.engine.opencode_cli import OpenCodeEngine
from harness_api.main import create_app
from harness_api.profiles import load_profiles
from harness_api.providers import codex_models, opencode_models


@pytest.fixture
def client(settings: Settings) -> Iterator[TestClient]:
    engines = {
        "claude": ClaudeCliEngine(settings.claude_bin),
        "codex": CodexCliEngine(settings.codex_bin),
        "opencode": OpenCodeEngine(settings.opencode_bin),
    }
    with TestClient(create_app(settings, engines=engines)) as test_client:
        yield test_client


def answers(client: TestClient, chat_id: str) -> list[str]:
    messages = client.get(f"/api/chats/{chat_id}/messages").json()
    return [m["content"] for m in messages if m["role"] == "assistant"]


def test_codex_session_is_resumed(client: TestClient) -> None:
    client.put("/api/agents/kampagnen/model", json={"provider": "codex", "model": "gpt-x"})
    chat = client.post("/api/agents/kampagnen/chats").json()
    first = client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Hallo"})
    assert "event: activity" in first.text
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "weiter"})
    assert answers(client, chat["id"]) == [
        "Codex gpt-x (new): Hallo",
        "Codex gpt-x (resume): weiter",
    ]


def test_codex_standard_uses_first_listed_model(client: TestClient) -> None:
    client.put("/api/agents/kampagnen/model", json={"provider": "codex", "model": ""})
    chat = client.post("/api/agents/kampagnen/chats").json()
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Hallo"})
    assert answers(client, chat["id"]) == ["Codex gpt-plan (new): Hallo"]


def test_switching_model_carries_the_chat_over(client: TestClient) -> None:
    chat = client.post("/api/agents/kampagnen/chats").json()
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Plan A"})
    client.put("/api/agents/kampagnen/model", json={"provider": "opencode", "model": ""})
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "weiter"})
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "und dann"})
    second, third = answers(client, chat["id"])[1:]
    assert second.startswith("OpenCode (new, mit Anweisungen): Bisheriger Verlauf")
    assert "Agent: Hallo (new): Plan A" in second and second.endswith("weiter")
    assert third == "OpenCode (resume, mit Anweisungen): und dann"


def test_model_choice_is_listed_and_validated(client: TestClient) -> None:
    assert client.get("/api/agents").json()[0]["model"] == {"provider": "claude", "model": ""}
    bad = client.put("/api/agents/kampagnen/model", json={"provider": "nope"})
    assert bad.status_code == 422


def test_regenerate_replaces_last_answer(client: TestClient) -> None:
    chat = client.post("/api/agents/kampagnen/chats").json()
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Idee"})
    client.post(f"/api/chats/{chat['id']}/regenerate")
    messages = client.get(f"/api/chats/{chat['id']}/messages").json()
    assert [m["role"] for m in messages] == ["user", "assistant"]
    assert "noch einmal neu" in messages[1]["content"]


def test_rename_and_delete_all_chats(client: TestClient) -> None:
    chat = client.post("/api/agents/visuals/chats").json()
    renamed = client.patch(f"/api/chats/{chat['id']}", json={"title": "  Herbst  Kampagne "})
    assert renamed.json()["title"] == "Herbst Kampagne"
    client.delete("/api/agents/visuals/chats")
    assert client.get("/api/agents/visuals/chats").json() == []


def test_upload_lands_in_agent_folder(client: TestClient, tmp_path: Path) -> None:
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
    assert "./uploads/brief.txt" in answer["content"]


def test_reset_memory_recopies_template(client: TestClient, tmp_path: Path) -> None:
    chat = client.post("/api/agents/kampagnen/chats").json()
    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "x"})
    memory = tmp_path / "agents" / "kampagnen" / "AGENTS.md"
    memory.write_text("gelernt", encoding="utf-8")
    assert client.post("/api/agents/kampagnen/memory/reset").status_code == 204
    assert not memory.exists()


def test_codex_tokens_go_through_env(settings: Settings, tmp_path: Path) -> None:
    profile = load_profiles(settings.team_file, settings.templates_dir)["konkurrenz"]
    server = McpServer(
        "Notion",
        {"url": "https://mcp.notion.com/mcp", "headers": {"Authorization": "Bearer secret"}},
    )
    request = TurnRequest(
        profile=profile,
        workspace=profile.template.path,
        session_id="s",
        resume=False,
        message="m",
        mcp_servers={"notion": server},
    )
    args, env = CodexCliEngine().build_command(request)
    assert "secret" not in " ".join(args)
    assert env == {token_env("notion"): "secret"}
    assert 'web_search="live"' in args
    assert "--ignore-user-config" in args


def test_provider_model_lists_are_parsed() -> None:
    raw = json.dumps(
        {
            "models": [
                {"slug": "b", "display_name": "B", "visibility": "list", "priority": 2},
                {"slug": "hidden", "visibility": "hide", "priority": 0},
                {"slug": "a", "display_name": "A", "visibility": "list", "priority": 1},
            ]
        }
    )
    assert [m.id for m in codex_models(raw)] == ["a", "b"]
    listing = "\x1b[0mopencode-go/kimi-k3\nopencode-go/glm-5.4\nother/x\n"
    assert [m.label for m in opencode_models(listing)] == ["kimi-k3", "glm-5.4"]
