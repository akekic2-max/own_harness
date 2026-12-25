"""A paid fal.ai order survives a lost answer and a restart and is never sent twice."""

import asyncio
import json
import threading
from collections.abc import Iterator
from datetime import timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import InMemorySaver

from harness_api import fal_collector, fal_orders, media
from harness_api.engine.base import McpServer
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.fal_collector import FalCollector
from harness_api.fal_orders import OrderBook
from harness_api.main import create_app
from harness_api.store import Store
from tests.conftest import ScriptedModel, make_settings, scripted

MODEL = "google/nano-banana-3"
PICTURE = "https://v3.fal.media/files/neu.png"
READ_ONLY = {"readOnlyHint": True}
TOOLS = [
    {"name": "submit_jobs", "inputSchema": {"type": "object"}},
    {"name": "wait_for_jobs", "inputSchema": {"type": "object"}, "annotations": READ_ONLY},
    {"name": "get_submission", "inputSchema": {"type": "object"}, "annotations": READ_ONLY},
]


class FakeFal(BaseHTTPRequestHandler):
    """A small fal.ai: runs each `submission_key` once and can lose the answer to an order."""

    protocol_version = "HTTP/1.1"
    jobs: dict[str, str]
    calls: list[str]
    lose_answer: bool
    refuse: bool
    finished: bool

    def log_message(self, *_: object) -> None:
        """Keep the test output clean."""

    def _send(self, status: int, body: bytes = b"", kind: str = "application/json") -> None:
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        self._send(405)

    def do_POST(self) -> None:
        call = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if "id" not in call:
            self._send(202)
            return
        result: dict[str, Any] = {"tools": TOOLS}
        if call["method"] == "initialize":
            info = {"name": "fal", "version": "1"}
            result = {
                "protocolVersion": "2025-03-26",
                "capabilities": {"tools": {}},
                "serverInfo": info,
            }
        elif call["method"] == "tools/call":
            name, args = call["params"]["name"], call["params"]["arguments"]
            self.calls.append(name)
            answer = getattr(self, name)(args)
            # So hing der Visuals-Bot: Der Auftrag kam an, die Antwort aber nie zurück.
            if name == "submit_jobs" and self.lose_answer:
                self._send(200, kind="text/event-stream")
                return
            text = {"type": "text", "text": json.dumps(answer)}
            result = {"content": [text], "isError": answer["status"] == "preflight_failed"}
        self._send(200, json.dumps({"jsonrpc": "2.0", "id": call["id"], "result": result}).encode())

    def submit_jobs(self, args: dict[str, Any]) -> dict[str, Any]:
        if self.refuse:
            jobs = [{"index": item["index"], "status": "not_started"} for item in args["requests"]]
            return {"status": "preflight_failed", "submitted_count": 0, "jobs": jobs}
        jobs = []
        for item in args["requests"]:
            number = self.jobs.setdefault(item["submission_key"], f"auftrag-{len(self.jobs) + 1}")
            jobs.append({"index": item["index"], "status": "submitted", "request_id": number})
        return {"status": "submitted", "jobs": jobs}

    def get_submission(self, args: dict[str, Any]) -> dict[str, Any]:
        number = self.jobs.get(args["submission_key"])
        if number is None:
            return {"status": "not_found"}
        return {"status": "submitted", "submission": {"request_id": number}}

    def wait_for_jobs(self, args: dict[str, Any]) -> dict[str, Any]:
        (job,) = args["jobs"]
        assert job["request_id"] in self.jobs.values()
        state = {"index": job["index"], "terminal": self.finished, "has_result": self.finished}
        if self.finished:
            state["result"] = {"images": [{"url": PICTURE}]}
        return {"status": "completed", "jobs": [state]}


@pytest.fixture
def fal(monkeypatch: pytest.MonkeyPatch) -> Iterator[type[FakeFal]]:
    class Fal(FakeFal):
        jobs: dict[str, str] = {}
        calls: list[str] = []
        lose_answer = False
        refuse = False
        finished = True

    def download(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"content-type": "image/png"}, content=b"\x89PNG")

    monkeypatch.setenv("NO_PROXY", "127.0.0.1")
    monkeypatch.setattr(fal_orders, "CALL_SECONDS", 1.0)
    monkeypatch.setattr(fal_collector, "ASK_AFTER", timedelta(0))
    monkeypatch.setattr(
        media,
        "_make_client",
        lambda transport=None: httpx.AsyncClient(transport=httpx.MockTransport(download)),
    )
    server = ThreadingHTTPServer(("127.0.0.1", 0), Fal)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    Fal.url = f"http://127.0.0.1:{server.server_port}/mcp"
    yield Fal
    server.shutdown()
    server.server_close()


def order(prompt: str = "Dose am Strand", count: int = 1) -> AIMessage:
    request = {"endpoint_id": MODEL, "input": {"prompt": prompt}}
    args = {"requests": [{"index": index, **request} for index in range(count)]}
    call = {"name": "fal_submit_jobs", "args": args, "id": f"id-{prompt}"}
    return AIMessage(content="", tool_calls=[call])


def talk(tmp_path: Path, fal: type[FakeFal], model: ScriptedModel, *, always: bool = True) -> str:
    """Run one chat turn in a freshly started app, so only the database remembers anything."""
    settings = make_settings(tmp_path)
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    app = create_app(settings, engine)
    app.state.store.save_connection(
        "visuals", "fal", {"name": "fal.ai", "url": fal.url, "token": "geheim"}
    )
    if always:
        app.state.store.allow_tool("visuals", "fal_submit_jobs", "fal", "Submit jobs")
    with TestClient(app) as client:
        chat = client.post("/api/agents/visuals/chats").json()
        text = client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Los"}).text
    assert "event: error" not in text
    return text


def collect(tmp_path: Path, fal: type[FakeFal]) -> list[Path]:
    """Let a new collector look once and return the pictures in the library."""

    async def servers(_: str) -> dict[str, McpServer]:
        return {"fal": McpServer("fal.ai", {"url": fal.url, "headers": {}})}

    settings = make_settings(tmp_path)
    collector = FalCollector(book(tmp_path).store, settings.data_dir, servers)
    asyncio.run(collector.collect())
    return list((settings.data_dir / "agents" / "visuals" / "generated").glob("*.png"))


def book(tmp_path: Path) -> OrderBook:
    return OrderBook(Store(make_settings(tmp_path).data_dir / "harness.sqlite"), "visuals")


def states(tmp_path: Path) -> list[str]:
    return [row["status"] for row in book(tmp_path).store.fal_orders("visuals")]


def test_lost_answer_neither_hangs_nor_loses_the_picture(
    tmp_path: Path, fal: type[FakeFal]
) -> None:
    fal.lose_answer = True
    model = scripted(order(), "Ich melde mich.")
    text = talk(tmp_path, fal, model)
    assert "Ich melde mich." in text
    assert "Bestelle sie nicht noch einmal" in str(model.prompts[-1])
    assert states(tmp_path) == ["open"]

    # Nach dem Neustart: erst die Nummer erfragen, dann das Bild holen.
    assert collect(tmp_path, fal) == []
    assert book(tmp_path).open()[0].handles == {"request_id": "auftrag-1"}
    assert len(collect(tmp_path, fal)) == 1
    assert states(tmp_path) == ["done"]
    assert fal.calls == ["submit_jobs", "get_submission", "wait_for_jobs"]


def test_open_order_is_not_sent_again(tmp_path: Path, fal: type[FakeFal]) -> None:
    fal.lose_answer = True
    model = scripted(order(), order(), "Läuft schon.")
    talk(tmp_path, fal, model)
    assert fal.calls == ["submit_jobs"]
    assert "wurde nicht noch einmal abgeschickt" in str(model.prompts[-1])


def test_open_order_asks_again_despite_always(tmp_path: Path, fal: type[FakeFal]) -> None:
    talk(tmp_path, fal, scripted(order(), "Bestellt."))
    model = scripted(order("Dose im Schnee"))
    text = talk(tmp_path, fal, model)
    assert "event: approval" in text
    card = json.loads(text.split("event: approval\ndata: ")[1].splitlines()[0])
    assert "Dose am Strand" in card["warning"]
    # Der Hinweis ist keine Angabe, sonst ginge er beim Ändern der Karte an fal.ai.
    assert [arg["name"] for arg in card["args"]] == ["requests"]
    assert fal.calls == ["submit_jobs"]
    assert "Dose am Strand" in str(model.prompts[0][0].content)
    assert "auftrag-1" in str(model.prompts[0][0].content)


def test_every_order_asks_first(tmp_path: Path, fal: type[FakeFal]) -> None:
    assert "event: approval" in talk(tmp_path, fal, scripted(order()), always=False)
    assert fal.calls == []
    assert states(tmp_path) == []


def test_variations_in_one_order_are_all_sent(tmp_path: Path, fal: type[FakeFal]) -> None:
    talk(tmp_path, fal, scripted(order(count=3), "Bestellt."))
    assert [entry.handles["request_id"] for entry in book(tmp_path).open()] == [
        "auftrag-1",
        "auftrag-2",
        "auftrag-3",
    ]


def test_refused_order_can_be_sent_again(tmp_path: Path, fal: type[FakeFal]) -> None:
    fal.refuse = True
    talk(tmp_path, fal, scripted(order(), "Geht nicht."))
    assert states(tmp_path) == ["failed"]
    fal.refuse = False
    talk(tmp_path, fal, scripted(order(), "Bestellt."))
    assert states(tmp_path) == ["failed", "open"]


def test_unfinished_order_stays_open_and_ends_unclear(
    tmp_path: Path, fal: type[FakeFal], monkeypatch: pytest.MonkeyPatch
) -> None:
    fal.finished = False
    talk(tmp_path, fal, scripted(order(), "Bestellt."))
    assert collect(tmp_path, fal) == []
    assert states(tmp_path) == ["open"]
    monkeypatch.setattr(fal_collector, "GIVE_UP_AFTER", timedelta(0))
    collect(tmp_path, fal)
    assert states(tmp_path) == ["unclear"]
    assert "kann trotzdem Geld gekostet haben" in book(tmp_path).prompt()


def test_order_that_never_arrived_is_closed(
    tmp_path: Path, fal: type[FakeFal], monkeypatch: pytest.MonkeyPatch
) -> None:
    book(tmp_path).store.add_fal_order("nie-angekommen", "visuals", MODEL, {"prompt": "Dose"})
    collect(tmp_path, fal)
    assert states(tmp_path) == ["open"]
    monkeypatch.setattr(fal_collector, "NEVER_ARRIVED_AFTER", timedelta(0))
    collect(tmp_path, fal)
    assert states(tmp_path) == ["failed"]


def test_same_picture_is_saved_once(tmp_path: Path, fal: type[FakeFal]) -> None:
    talk(tmp_path, fal, scripted(order(), "Bestellt."))
    job = {"index": 0, "endpoint_id": MODEL, "request_id": "auftrag-1"}
    wait = {"name": "fal_wait_for_jobs", "args": {"jobs": [job]}, "id": "id-warten"}
    text = talk(tmp_path, fal, scripted(AIMessage(content="", tool_calls=[wait]), "Fertig."))
    assert "event: media" in text
    assert len(collect(tmp_path, fal)) == 1
