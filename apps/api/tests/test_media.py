import asyncio
import base64
import json
import re
import sqlite3
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langchain_core.tools import StructuredTool, tool
from langgraph.checkpoint.memory import InMemorySaver

from harness_api import media as media_module
from harness_api.engine import deep_agents as deep_agents_module
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from harness_api.media import (
    MediaRef,
    extract_media,
    extract_tool_media,
    save_media,
)
from harness_api.store import Store
from tests.conftest import ScriptedModel, make_settings, scripted

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 8

OLD_SCHEMA = """
CREATE TABLE chats (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    title TEXT NOT NULL,
    session_id TEXT NOT NULL,
    started INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    error TEXT,
    created_at TEXT NOT NULL
);
CREATE TABLE connections (
    agent_id TEXT NOT NULL,
    tool_key TEXT NOT NULL,
    vals TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (agent_id, tool_key)
);
CREATE TABLE agent_models (
    agent_id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    model TEXT NOT NULL DEFAULT ''
);
CREATE TABLE oauth_clients (
    issuer TEXT NOT NULL,
    redirect_uri TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (issuer, redirect_uri)
);
CREATE TABLE agent_settings (
    agent_id TEXT PRIMARY KEY,
    name TEXT,
    avatar TEXT
);
"""


def test_extract_media_from_text_urls() -> None:
    text = (
        "Fertig: https://cdn.example.com/a.png?w=1024 und "
        "https://cdn.example.com/clip.mp4 sowie http://cdn.example.com/b.jpg."
    )
    refs = extract_media(text)
    assert [ref.url for ref in refs] == [
        "https://cdn.example.com/a.png?w=1024",
        "https://cdn.example.com/clip.mp4",
    ]
    assert [ref.kind for ref in refs] == ["image", "video"]
    assert extract_media("Quelle: https://example.com/artikel ohne Bild") == []
    assert extract_media(json.dumps({"citation": "https://example.com/article"})) == []


def test_extract_media_from_json_fields_skips_thumbnails() -> None:
    payload = json.dumps(
        {
            "result": {
                "url": "https://cdn.example.com/asset/123",
                "image_url": "https://cdn.example.com/image/456",
                "thumbnail": "https://cdn.example.com/thumb/456.png",
                "videoUrl": "https://cdn.example.com/video/789",
            },
            "output": "https://cdn.example.com/plain-output",
        }
    )
    refs = extract_media(payload)
    urls = [ref.url for ref in refs]
    assert "https://cdn.example.com/asset/123" in urls
    assert "https://cdn.example.com/image/456" in urls
    assert "https://cdn.example.com/plain-output" in urls
    assert "https://cdn.example.com/video/789" in urls
    assert "https://cdn.example.com/thumb/456.png" not in urls
    assert len(urls) == len(set(urls))


def test_extract_media_keeps_thumbnail_when_nothing_else_exists() -> None:
    refs = extract_media(json.dumps({"thumbnail": "https://cdn.example.com/t.png"}))
    assert [ref.url for ref in refs] == ["https://cdn.example.com/t.png"]
    assert refs[0].thumbnail is True
    assert len(extract_media("https://cdn.example.com/a.png https://cdn.example.com/a.png")) == 1


def test_extract_media_from_content_blocks() -> None:
    image_data = base64.b64encode(PNG).decode()
    webp_data = base64.b64encode(b"RIFF\x00\x00\x00\x00WEBP").decode()
    video_data = base64.b64encode(b"\x00\x00\x00\x18ftypmp42").decode()
    content = [
        {
            "type": "text",
            "text": json.dumps({"url": "https://cdn.example.com/result/abc"}),
        },
        {"type": "image", "base64": image_data, "mime_type": "image/png"},
        {
            "type": "image",
            "source": {"type": "base64", "media_type": "image/webp", "data": webp_data},
        },
        {"type": "video", "base64": video_data, "mime_type": "video/mp4"},
        {
            "type": "resource_link",
            "uri": "https://cdn.example.com/link/123",
            "mimeType": "image/jpeg",
        },
        {"type": "image", "url": "https://cdn.example.com/from-block"},
    ]
    refs = extract_media(content)
    inline = [ref for ref in refs if ref.data is not None]
    assert [ref.mime for ref in inline] == ["image/png", "image/webp", "video/mp4"]
    assert inline[0].data == PNG
    assert inline[0].kind == "image"
    assert inline[2].kind == "video"
    urls = {ref.url for ref in refs if ref.url}
    assert {
        "https://cdn.example.com/result/abc",
        "https://cdn.example.com/link/123",
        "https://cdn.example.com/from-block",
    } <= urls


@pytest.mark.parametrize(
    "url",
    [
        "http://cdn.example.com/a.png",
        "https://localhost/a.png",
        "https://127.0.0.1/a.png",
        "https://10.0.0.5/a.png",
        "https://192.168.1.10/a.png",
        "https://169.254.169.254/latest/meta-data.png",
        "https://[::1]/a.png",
    ],
)
def test_extract_media_rejects_http_and_private_hosts(url: str) -> None:
    assert extract_media(f"Bild: {url}") == []
    assert extract_media(json.dumps({"url": url})) == []


def test_extract_tool_media_reads_offloaded_file(tmp_path: Path) -> None:
    workspace = tmp_path / "agent"
    offloaded = workspace / "large_tool_results" / "call-1"
    offloaded.parent.mkdir(parents=True)
    offloaded.write_text(
        json.dumps({"url": "https://cdn.example.com/generated/offloaded"}), encoding="utf-8"
    )
    stub = (
        "Tool result too large, the result of this tool call call-1 was saved in the "
        "filesystem at this path: /large_tool_results/call-1\nNo media in this preview."
    )
    refs = extract_tool_media(stub, workspace)
    assert [ref.url for ref in refs] == ["https://cdn.example.com/generated/offloaded"]


def test_save_media_downloads_image_with_mock_transport(tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "https://cdn.example.com/image.png"
        return httpx.Response(200, headers={"content-type": "image/png"}, content=PNG)

    saved = asyncio.run(
        save_media(
            MediaRef(url="https://cdn.example.com/image.png"),
            tmp_path,
            transport=httpx.MockTransport(handler),
        )
    )
    assert saved is not None
    assert saved.kind == "image"
    assert saved.mime == "image/png"
    assert re.fullmatch(r"generated/\d{8}-\d{6}-[0-9a-f]{8}\.png", saved.path)
    assert saved.name == saved.path.split("/")[-1]
    assert (tmp_path / saved.path).read_bytes() == PNG


def test_save_media_follows_redirect(tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "cdn.example.com":
            return httpx.Response(302, headers={"location": "https://media.example.com/final.webp"})
        return httpx.Response(
            200, headers={"content-type": "image/webp"}, content=b"RIFF\x00\x00\x00\x00WEBP"
        )

    saved = asyncio.run(
        save_media(
            MediaRef(url="https://cdn.example.com/download"),
            tmp_path,
            transport=httpx.MockTransport(handler),
        )
    )
    assert saved is not None
    assert saved.kind == "image"
    assert saved.mime == "image/webp"
    assert saved.path.endswith(".webp")


def test_save_media_rejects_html_and_svg(tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith(".png"):
            return httpx.Response(
                200, headers={"content-type": "text/html"}, content=b"<html></html>"
            )
        return httpx.Response(
            200, headers={"content-type": "image/svg+xml"}, content=b"<svg></svg>"
        )

    transport = httpx.MockTransport(handler)
    html = asyncio.run(
        save_media(MediaRef(url="https://cdn.example.com/fake.png"), tmp_path, transport=transport)
    )
    svg = asyncio.run(
        save_media(
            MediaRef(url="https://cdn.example.com/vector.svg"), tmp_path, transport=transport
        )
    )
    assert html is None
    assert svg is None
    generated = tmp_path / "generated"
    assert not generated.exists() or list(generated.iterdir()) == []


def test_save_media_rejects_oversized_download(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(media_module, "MAX_MEDIA_BYTES", 64)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200, headers={"content-type": "image/png"}, content=PNG + b"\x00" * 128
        )

    saved = asyncio.run(
        save_media(
            MediaRef(url="https://cdn.example.com/big.png"),
            tmp_path,
            transport=httpx.MockTransport(handler),
        )
    )
    assert saved is None
    generated = tmp_path / "generated"
    assert not generated.exists() or list(generated.iterdir()) == []


def test_save_media_video_inline_base64_and_private_url(tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            headers={"content-type": "video/mp4"},
            content=b"\x00\x00\x00\x18ftypmp42",
        )

    video = asyncio.run(
        save_media(
            MediaRef(url="https://cdn.example.com/clip.mp4"),
            tmp_path,
            transport=httpx.MockTransport(handler),
        )
    )
    assert video is not None
    assert video.kind == "video"
    assert video.mime == "video/mp4"
    assert video.path.endswith(".mp4")

    inline = asyncio.run(save_media(MediaRef(data=PNG, mime="image/png", kind="image"), tmp_path))
    assert inline is not None
    assert inline.kind == "image"
    assert inline.mime == "image/png"
    assert (tmp_path / inline.path).read_bytes() == PNG

    private = asyncio.run(save_media(MediaRef(url="https://127.0.0.1/a.png"), tmp_path))
    assert private is None


@tool
def generate_visual(prompt: str) -> str:
    """Generate an image for a prompt."""
    return json.dumps(
        {
            "result": {
                "url": "https://cdn.example.com/generated/result",
                "thumbnail": "https://cdn.example.com/thumb/result.png",
            }
        }
    )


def test_media_from_tool_result_streams_persists_and_lists(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    settings = make_settings(tmp_path)
    model = ScriptedModel(
        replies=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[
                        {"name": "generate_visual", "args": {"prompt": "Katze"}, "id": "call-1"}
                    ],
                ),
                AIMessage(content="Hier ist dein Bild."),
            ]
        ),
        prompts=[],
    )

    async def fake_load(_servers: object) -> list[object]:
        return [generate_visual]

    monkeypatch.setattr(generate_visual, "metadata", {"readOnlyHint": True})
    monkeypatch.setattr(deep_agents_module, "load_mcp_tools", fake_load)

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers.get("user-agent") == "marketing-harness/0.1"
        return httpx.Response(200, headers={"content-type": "image/png"}, content=PNG)

    monkeypatch.setattr(
        media_module,
        "_make_client",
        lambda transport=None: httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )

    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine)) as client:
        chat = client.post("/api/agents/kampagnen/chats").json()
        response = client.post(
            f"/api/chats/{chat['id']}/messages", json={"content": "Mach ein Bild"}
        )
        assert response.status_code == 200
        blocks = response.text.strip().split("\n\n")
        media_events = [block for block in blocks if block.startswith("event: media")]
        assert len(media_events) == 1
        data = json.loads(media_events[0].split("data: ", 1)[1])
        assert data["kind"] == "image"
        assert data["path"].startswith("generated/")
        assert data["name"] == data["path"].split("/")[-1]
        assert response.text.rstrip().endswith('event: done\ndata: {"text": ""}')

        messages = client.get(f"/api/chats/{chat['id']}/messages").json()
        assert messages[-1]["content"] == "Hier ist dein Bild."
        assert messages[-1]["media"] == [data]
        assert messages[0]["media"] is None

        library = client.get("/api/agents/kampagnen/library").json()
        assert [(item["path"], item["kind"], item["source"]) for item in library] == [
            (data["path"], "image", "agent")
        ]
        file_response = client.get(
            "/api/agents/kampagnen/library/file", params={"path": data["path"]}
        )
        assert file_response.status_code == 200
        assert file_response.content == PNG
        assert file_response.headers["content-type"] == "image/png"
        assert file_response.headers["content-disposition"].startswith("inline")
        assert file_response.headers["x-content-type-options"] == "nosniff"


def test_markdown_image_in_final_text_is_saved(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    settings = make_settings(tmp_path)
    model = ScriptedModel(
        replies=iter([AIMessage(content="Hier: ![Katze](https://cdn.example.com/markdown/cat)")]),
        prompts=[],
    )

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"content-type": "image/jpeg"}, content=JPEG)

    monkeypatch.setattr(
        media_module,
        "_make_client",
        lambda transport=None: httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine)) as client:
        chat = client.post("/api/agents/kampagnen/chats").json()
        response = client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Bild"})
        assert response.status_code == 200
        assert "event: media" in response.text
        messages = client.get(f"/api/chats/{chat['id']}/messages").json()
        media = messages[-1]["media"]
        assert len(media) == 1
        assert media[0]["kind"] == "image"
        assert media[0]["path"].endswith(".jpg")


def test_library_file_serves_generated_video_inline(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    model = ScriptedModel(replies=iter([AIMessage(content="Ok.")]), prompts=[])
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine)) as client:
        chat = client.post("/api/agents/kampagnen/chats").json()
        client.post(f"/api/chats/{chat['id']}/messages", json={"content": "hi"})
        workspace = tmp_path / "agents" / "kampagnen"
        generated = workspace / "generated"
        generated.mkdir(exist_ok=True)
        (generated / "clip.mp4").write_bytes(b"\x00\x00\x00\x18ftypmp42")
        (generated / "sound.mp3").write_bytes(b"ID3")

        video = client.get(
            "/api/agents/kampagnen/library/file", params={"path": "generated/clip.mp4"}
        )
        assert video.status_code == 200
        assert video.headers["content-type"] == "video/mp4"
        assert video.headers["content-disposition"].startswith("inline")
        assert video.headers["x-content-type-options"] == "nosniff"

        audio = client.get(
            "/api/agents/kampagnen/library/file", params={"path": "generated/sound.mp3"}
        )
        assert audio.status_code == 200
        assert audio.headers["content-disposition"].startswith("attachment")

        library = client.get("/api/agents/kampagnen/library").json()
        by_path = {item["path"]: item for item in library}
        assert by_path["generated/clip.mp4"]["kind"] == "media"
        assert by_path["generated/clip.mp4"]["source"] == "agent"


def test_store_migrates_media_column_on_old_database(tmp_path: Path) -> None:
    path = tmp_path / "harness.sqlite"
    connection = sqlite3.connect(path)
    connection.executescript(OLD_SCHEMA)
    connection.close()

    store = Store(path)
    check = sqlite3.connect(path)
    try:
        columns = {row[1] for row in check.execute("PRAGMA table_info(messages)")}
    finally:
        check.close()
    assert "media" in columns

    chat = store.create_chat("kampagnen")
    store.add_message(chat.id, "user", "hi")
    store.add_message(
        chat.id,
        "assistant",
        "Bild",
        None,
        [{"path": "generated/a.png", "kind": "image", "name": "a.png"}],
    )
    messages = store.list_messages(chat.id)
    assert messages[0]["media"] is None
    assert messages[1]["media"] == [{"path": "generated/a.png", "kind": "image", "name": "a.png"}]


# Eine Suche liefert nur Vorschaubilder von Designs, die es schon gibt. Geprüft wird der ganze Weg
# im Chat, auch wenn das Ergebnis ausgelagert und danach vom Bot gelesen oder zitiert wird.
SEARCH = "canva_search-designs"
EXPORT = "canva_export-design"
GENERATE = "canva_generate-design"
THUMB = "https://document-export.canva.com/{}/thumbnail/0001.png?X-Amz-Signature=abc"


def run_canva_turn(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, results: dict[str, str], *replies: AIMessage
) -> tuple[list[str], list[str]]:
    """Run one chat turn and return the downloaded URLs and the library's image paths."""
    downloads: list[str] = []

    def app_tool(name: str) -> StructuredTool:
        async def call() -> str:
            return results[name]

        return StructuredTool.from_function(
            coroutine=call,
            name=name,
            description=name,
            metadata={"readOnlyHint": name != GENERATE},
        )

    async def fake_load(_servers: object) -> list[object]:
        return [app_tool(name) for name in results]

    def handler(request: httpx.Request) -> httpx.Response:
        downloads.append(str(request.url))
        # Jede Adresse liefert ein eigenes Bild, denn gleiche Bilder werden nur einmal abgelegt.
        image = PNG + str(request.url).encode()
        return httpx.Response(200, headers={"content-type": "image/png"}, content=image)

    monkeypatch.setattr(deep_agents_module, "load_mcp_tools", fake_load)
    monkeypatch.setattr(
        media_module,
        "_make_client",
        lambda transport=None: httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )
    settings = make_settings(tmp_path)
    engine = DeepAgentsEngine(
        settings, InMemorySaver(), model_factory=lambda *_: scripted(*replies)
    )
    app = create_app(settings, engine)
    # Die Erzeugung ist dauerhaft erlaubt, damit der Test nicht auf eine Karte wartet.
    app.state.store.save_connection("kampagnen", "canva", {"name": "Canva", "url": "https://c.de"})
    app.state.store.allow_tool("kampagnen", GENERATE, "canva", "Generate")
    with TestClient(app) as client:
        chat = client.post("/api/agents/kampagnen/chats").json()
        response = client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Los"})
        assert "event: error" not in response.text
        assert "event: approval" not in response.text
        library = client.get("/api/agents/kampagnen/library").json()
    return downloads, [item["path"] for item in library if item["kind"] == "image"]


def tool_call(name: str, **args: object) -> AIMessage:
    return AIMessage(content="", tool_calls=[{"name": name, "args": args, "id": f"id-{name}"}])


def search_result(count: int, **extra: str) -> str:
    return json.dumps(
        {
            "items": [
                {"title": "D", "thumbnail": {"url": THUMB.format(i)}} | extra for i in range(count)
            ]
        }
    )


@pytest.mark.parametrize(
    "result",
    [
        search_result(51),
        search_result(51, url="https://www.canva.com/d/abc"),
        search_result(51, preview="https://document-export.canva.com/p.png"),
        "Treffer: " + THUMB.format(1),
    ],
    ids=["nur-vorschau", "mit-design-link", "anderes-feld", "freitext"],
)
def test_search_hits_stay_out_of_the_library(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, result: str
) -> None:
    answer = AIMessage(content=f"Gefunden: ![D]({THUMB.format(1)})")
    downloads, images = run_canva_turn(
        tmp_path, monkeypatch, {SEARCH: result}, tool_call(SEARCH), answer
    )
    assert (downloads, images) == ([], [])


def test_offloaded_search_hits_stay_out_of_the_library(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = f"/large_tool_results/id-{SEARCH}"
    downloads, images = run_canva_turn(
        tmp_path,
        monkeypatch,
        {SEARCH: search_result(1500)},
        tool_call(SEARCH),
        tool_call("read_file", file_path=path),
    )
    assert list(tmp_path.rglob(f"large_tool_results/id-{SEARCH}"))
    assert (downloads, images) == ([], [])


def test_exports_and_generated_previews_are_still_saved(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    export = "https://export-download.canva.com/design.png"
    results = {
        SEARCH: search_result(3),
        EXPORT: json.dumps({"urls": [export]}),
        GENERATE: json.dumps({"candidates": [{"thumbnails": [{"url": THUMB.format("neu")}]}]}),
    }
    downloads, images = run_canva_turn(
        tmp_path, monkeypatch, results, *(tool_call(name) for name in results)
    )
    assert sorted(downloads) == sorted([export, THUMB.format("neu")])
    assert len(images) == 2
