import base64
import os
from collections.abc import Iterator
from datetime import datetime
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
    assert all(a["model"] == {"provider": "opencode", "model": "", "effort": None} for a in agents)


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
    assert (workspace / "instructions.md").exists()
    assert (workspace / "skills" / "kampagnenplan" / "SKILL.md").exists()


def test_agent_shows_how_its_latest_chat_ended(client: TestClient) -> None:
    def last_chat() -> dict[str, str] | None:
        agents = client.get("/api/agents").json()
        return next(a["last_chat"] for a in agents if a["id"] == "kampagnen")

    assert last_chat() is None
    chat = client.post("/api/agents/kampagnen/chats").json()
    assert last_chat() is None

    client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Plan A"})
    shown = last_chat()
    assert shown is not None
    assert shown["id"] == chat["id"]
    assert shown["content"] == "Fertig."
    assert shown["updated_at"] > chat["updated_at"]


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
    workspace = tmp_path / "agents" / "kampagnen"
    instructions = workspace / "instructions.md"
    instructions.write_text("geändert", encoding="utf-8")
    memory = workspace / "memories" / "user" / "AGENTS.md"
    memory.write_text("# Gedächtnis von Kampagnen-Agent\n\n- alt\n", encoding="utf-8")
    assert client.post("/api/agents/kampagnen/memory/reset").status_code == 204
    restored = instructions.read_text(encoding="utf-8")
    assert "Kampagnen-Agent" in restored
    assert "geändert" not in restored
    assert memory.read_text(encoding="utf-8") == "# Gedächtnis von Kampagnen-Agent\n"


def test_settings_defaults_and_key_repr() -> None:
    settings = make_settings(Path("x"), api_key="super-secret")
    assert settings.base_url == "https://opencode.ai/inference/go/openai/v1"
    assert settings.agent_model == "deepseek-v4.1-flash"
    assert "super-secret" not in repr(settings)


PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 16
WEBP = b"RIFF" + (12).to_bytes(4, "little") + b"WEBPVP8 " + b"\x00" * 4


def test_agent_name_override_and_default(client: TestClient) -> None:
    agents = client.get("/api/agents").json()
    assert agents[0]["name"] == "Kampagnen-Agent"
    assert all(agent["avatar_url"] is None for agent in agents)

    renamed = client.patch("/api/agents/kampagnen", json={"name": "  Marketing  Chef  "})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Marketing Chef"
    assert client.get("/api/agents").json()[0]["name"] == "Marketing Chef"

    empty = client.patch("/api/agents/kampagnen", json={"name": "   "})
    assert empty.status_code == 422
    long = client.patch("/api/agents/kampagnen", json={"name": "x" * 61})
    assert long.status_code == 422
    assert client.patch("/api/agents/nope", json={"name": "x"}).status_code == 404


def test_avatar_upload_get_replace_and_delete(client: TestClient, tmp_path: Path) -> None:
    client.patch("/api/agents/kampagnen", json={"name": "Kampagne"})
    assert client.get("/api/agents/kampagnen/avatar").status_code == 404

    uploaded = client.post(
        "/api/agents/kampagnen/avatar",
        json={"name": "me.png", "data": base64.b64encode(PNG).decode()},
    )
    assert uploaded.status_code == 200
    assert uploaded.json()["name"] == "Kampagne"
    avatar_url = uploaded.json()["avatar_url"]
    assert avatar_url.startswith("/api/agents/kampagnen/avatar?v=")
    image = client.get("/api/agents/kampagnen/avatar")
    assert image.status_code == 200
    assert image.headers["content-type"] == "image/png"
    assert image.content == PNG
    assert (tmp_path / "avatars" / "kampagnen.png").read_bytes() == PNG

    jpeg = client.post(
        "/api/agents/kampagnen/avatar",
        json={"name": "me.png", "data": base64.b64encode(JPEG).decode()},
    )
    assert jpeg.status_code == 200
    assert client.get("/api/agents/kampagnen/avatar").headers["content-type"] == "image/jpeg"
    assert not (tmp_path / "avatars" / "kampagnen.png").exists()

    webp = client.post(
        "/api/agents/kampagnen/avatar",
        json={"name": "me.webp", "data": base64.b64encode(WEBP).decode()},
    )
    assert webp.status_code == 200
    assert client.get("/api/agents/kampagnen/avatar").headers["content-type"] == "image/webp"

    gif = client.post(
        "/api/agents/kampagnen/avatar",
        json={"name": "me.gif", "data": base64.b64encode(b"GIF89a" + b"\x00" * 16).decode()},
    )
    assert gif.status_code == 422
    too_big_data = base64.b64encode(PNG + b"\x00" * (2 * 1024 * 1024)).decode()
    too_big = client.post(
        "/api/agents/kampagnen/avatar", json={"name": "big.png", "data": too_big_data}
    )
    assert too_big.status_code == 413

    assert client.delete("/api/agents/kampagnen/avatar").status_code == 204
    assert client.get("/api/agents/kampagnen/avatar").status_code == 404
    assert client.get("/api/agents").json()[0]["avatar_url"] is None
    assert not (tmp_path / "avatars" / "kampagnen.webp").exists()
    assert client.delete("/api/agents/kampagnen/avatar").status_code == 204
    assert client.post("/api/agents/nope/avatar", json={"data": ""}).status_code == 404


def test_skills_list_workspace_skills(client: TestClient) -> None:
    skills = client.get("/api/agents/kampagnen/skills").json()
    names = {skill["name"] for skill in skills}
    assert {"kampagnenplan", "social-posts"} <= names
    assert all(skill["description"] and skill["content"] for skill in skills)
    assert client.get("/api/agents/unbekannt/skills").status_code == 404


def test_instructions_round_trip(client: TestClient, tmp_path: Path) -> None:
    workspace = tmp_path / "agents" / "visuals"
    original = client.get("/api/agents/visuals/instructions").json()
    assert original["content"] == (workspace / "instructions.md").read_text(encoding="utf-8")

    content = "# Anweisungen\n\nImmer auf Deutsch antworten.\n"
    saved = client.put("/api/agents/visuals/instructions", json={"content": content})
    assert saved.status_code == 200
    assert saved.json()["content"] == content
    assert client.get("/api/agents/visuals/instructions").json()["content"] == content
    assert (workspace / "instructions.md").read_text(encoding="utf-8") == content

    too_long = client.put("/api/agents/visuals/instructions", json={"content": "x" * 100_001})
    assert too_long.status_code == 422
    assert client.get("/api/agents/nope/instructions").status_code == 404


def test_memory_round_trip_and_clear(client: TestClient, tmp_path: Path) -> None:
    memory = tmp_path / "agents" / "kampagnen" / "memories" / "user" / "AGENTS.md"
    header = "# Gedächtnis von Kampagnen-Agent\n"
    assert client.get("/api/agents/kampagnen/memory").json() == {"content": header}
    assert memory.read_text(encoding="utf-8") == header

    content = "# Gedächtnis von Kampagnen-Agent\n\n- Mag kurze Sätze.\n"
    saved = client.put("/api/agents/kampagnen/memory", json={"content": content})
    assert saved.status_code == 200
    assert saved.json() == {"content": content}
    assert client.get("/api/agents/kampagnen/memory").json() == {"content": content}
    assert memory.read_text(encoding="utf-8") == content
    # Each bot owns its own memory, so another bot of the same person is untouched.
    assert client.get("/api/agents/visuals/memory").json() == {
        "content": "# Gedächtnis von Visuals-Agent\n"
    }

    too_long = client.put("/api/agents/kampagnen/memory", json={"content": "x" * 100_001})
    assert too_long.status_code == 422

    assert client.delete("/api/agents/kampagnen/memory").status_code == 204
    assert client.get("/api/agents/kampagnen/memory").json() == {"content": header}
    assert memory.read_text(encoding="utf-8") == header

    assert client.get("/api/agents/nope/memory").status_code == 404
    assert client.put("/api/agents/nope/memory", json={"content": "x"}).status_code == 404
    assert client.delete("/api/agents/nope/memory").status_code == 404


def test_reset_memory_also_resets_learned_memory(client: TestClient, tmp_path: Path) -> None:
    workspace = tmp_path / "agents" / "kampagnen"
    bot_memory = workspace / "memories" / "user" / "AGENTS.md"
    header = "# Gedächtnis von Kampagnen-Agent\n"
    client.get("/api/agents/kampagnen/instructions")
    client.put("/api/agents/kampagnen/memory", json={"content": f"{header}\n- Gelernt.\n"})
    assert bot_memory.read_text(encoding="utf-8") != header
    (workspace / "instructions.md").write_text("geändert", encoding="utf-8")

    assert client.post("/api/agents/kampagnen/memory/reset").status_code == 204
    assert client.get("/api/agents/kampagnen/memory").json() == {"content": header}
    assert bot_memory.read_text(encoding="utf-8") == header
    instructions = client.get("/api/agents/kampagnen/instructions").json()
    assert "Kampagnen-Agent" in instructions["content"]
    assert (workspace / "instructions.md").read_text(encoding="utf-8") == instructions["content"]


def test_library_lists_only_assets(client: TestClient, tmp_path: Path) -> None:
    chat = client.post("/api/agents/kampagnen/chats").json()
    uploaded = client.post(
        f"/api/chats/{chat['id']}/files",
        json={"name": "brief.pdf", "data": base64.b64encode(b"%PDF-1.4").decode()},
    ).json()
    assert uploaded["path"] == "uploads/brief.pdf"
    workspace = tmp_path / "agents" / "kampagnen"
    (workspace / "bild.png").write_bytes(PNG)
    (workspace / "spot.mp4").write_bytes(b"\x00")
    (workspace / "plan.docx").write_bytes(b"PK")
    # Working notes and internal files are not assets.
    (workspace / "notizen.md").write_text("# Notizen", encoding="utf-8")
    (workspace / "notiz.txt").write_text("x", encoding="utf-8")
    (workspace / "daten.json").write_text("{}", encoding="utf-8")
    (workspace / "daten.bin").write_bytes(b"\x00\x01")
    (workspace / ".geheim").write_text("x", encoding="utf-8")
    for folder in ("skills", "subagents", "memories", "large_tool_results", "conversation_history"):
        (workspace / folder).mkdir(exist_ok=True)
        (workspace / folder / "extra.png").write_bytes(PNG)
    base = 1_700_000_000
    for offset, name in enumerate(["plan.docx", "spot.mp4", "bild.png", "uploads/brief.pdf"]):
        stamp = base + offset * 10
        os.utime(workspace / name, (stamp, stamp))

    items = client.get("/api/agents/kampagnen/library").json()
    paths = [item["path"] for item in items]
    assert paths == ["uploads/brief.pdf", "bild.png", "spot.mp4", "plan.docx"]
    by_path = {item["path"]: item for item in items}
    upload = by_path["uploads/brief.pdf"]
    assert upload["name"] == "brief.pdf"
    assert upload["size"] == 8
    assert upload["source"] == "upload"
    assert upload["kind"] == "document"
    assert datetime.fromisoformat(upload["modified"]).timestamp() == base + 30
    assert by_path["bild.png"]["source"] == "agent"
    assert by_path["bild.png"]["kind"] == "image"
    assert by_path["spot.mp4"]["kind"] == "media"
    assert by_path["plan.docx"]["kind"] == "document"


# Fertige Texte legt der Bot unter „entwuerfe“ ab. Gedächtnis, Ziele und Notizen sind auch
# Markdown, gehören aber nicht in die Bibliothek.
def test_library_lists_finished_drafts_but_no_internal_notes(
    client: TestClient, tmp_path: Path
) -> None:
    client.post("/api/agents/kampagnen/chats")
    workspace = tmp_path / "agents" / "kampagnen"
    for name in (
        "entwuerfe/anzeige.md",
        "entwuerfe/herbst/plan.md",
        "entwuerfe/daten.json",
        "notizen.md",
        "memories/user/goals/ziel.md",
        "memories/user/entwuerfe/notiz.md",
        "skills/texten/SKILL.md",
    ):
        path = workspace / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("Text", encoding="utf-8")

    items = client.get("/api/agents/kampagnen/library").json()

    assert {item["path"]: item["kind"] for item in items} == {
        "entwuerfe/anzeige.md": "document",
        "entwuerfe/herbst/plan.md": "document",
    }


def test_library_file_download_and_traversal(client: TestClient, tmp_path: Path) -> None:
    chat = client.post("/api/agents/visuals/chats").json()
    client.post(
        f"/api/chats/{chat['id']}/files",
        json={"name": "plan.txt", "data": base64.b64encode(b"Plan").decode()},
    )
    workspace = tmp_path / "agents" / "visuals"
    (workspace / "logo.png").write_bytes(PNG)
    (workspace / ".hidden").write_text("x", encoding="utf-8")

    text = client.get("/api/agents/visuals/library/file", params={"path": "uploads/plan.txt"})
    assert text.status_code == 200
    assert text.content == b"Plan"
    assert "attachment" in text.headers["content-disposition"]
    assert "plan.txt" in text.headers["content-disposition"]

    image = client.get("/api/agents/visuals/library/file", params={"path": "logo.png"})
    assert image.status_code == 200
    assert image.content == PNG
    assert image.headers["content-type"] == "image/png"
    assert image.headers["content-disposition"].startswith("inline")

    rejected = [
        "../x",
        "/etc/passwd",
        "\\windows\\win.ini",
        str(workspace / "instructions.md"),
        (workspace / "instructions.md").as_posix(),
        "instructions.md",
        "agent.json",
        "skills/x",
        "subagents/x",
        "memories/x",
        "memories/gelernt.md",
        "uploads/../instructions.md",
        ".hidden",
        "missing.txt",
    ]
    for path in rejected:
        response = client.get("/api/agents/visuals/library/file", params={"path": path})
        assert response.status_code == 404, path
    missing = client.get("/api/agents/nope/library/file", params={"path": "x.txt"})
    assert missing.status_code == 404
