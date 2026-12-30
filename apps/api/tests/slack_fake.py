"""Ein kleines Slack für Tests: nimmt Aufrufe an und schickt Ereignisse über einen WebSocket."""

import asyncio
import itertools
import json
import threading
import time
from collections.abc import Callable
from typing import Any

from aiohttp import web

BOT_USER = "UBOT"
GOOD = {"xoxb-gut", "xapp-gut", "xoxp-gut"}


class FakeSlack:
    """Läuft in einem eigenen Thread, damit die App es wie das echte Slack anspricht."""

    def __init__(self) -> None:
        self.posts: dict[str, dict[str, Any]] = {}
        self.thread: list[dict[str, Any]] = []
        self.uploads: list[str] = []
        self.acknowledged: list[str] = []
        self.errors: dict[str, str] = {}
        self.created: list[dict[str, Any]] = []
        self.deleted: list[str] = []
        self.install_tokens = {"bot_access_token": "xoxb-gut"}
        self.url = ""
        self._ids = itertools.count(1)
        self._socket: web.WebSocketResponse | None = None
        self._loop = asyncio.new_event_loop()
        self._ready = threading.Event()
        self._thread = threading.Thread(target=self._serve, daemon=True)

    def start(self) -> None:
        self._thread.start()
        assert self._ready.wait(5)

    def stop(self) -> None:
        asyncio.run_coroutine_threadsafe(self._runner.cleanup(), self._loop).result(10)
        self._loop.call_soon_threadsafe(self._loop.stop)
        self._thread.join(5)
        self._loop.close()

    @property
    def connected(self) -> bool:
        return self._socket is not None and not self._socket.closed

    def event(self, **event: Any) -> None:
        self._push("events_api", {"event": {"ts": self._ts(), **event}})

    def dm(self, text: str, user: str = "UADMIR", **more: Any) -> None:
        self.event(type="message", channel_type="im", channel="D1", user=user, text=text, **more)

    def mention(self, text: str, user: str = "UADMIR", **more: Any) -> None:
        text = f"<@{BOT_USER}> {text}"
        self.event(type="app_mention", channel="C1", user=user, text=text, **more)

    def channel(self, text: str, user: str = "UADMIR", **more: Any) -> None:
        """Eine Nachricht im Kanal, die den Bot nicht erwähnt."""
        self.event(
            type="message", channel_type="channel", channel="C1", user=user, text=text, **more
        )

    def click(self, card: dict[str, Any], action_id: str, user: str = "UADMIR") -> None:
        buttons = card["blocks"][-1]["elements"]
        action = next(item for item in buttons if item["action_id"] == action_id)
        message = {"ts": card["ts"]}
        if card.get("thread_ts"):
            message["thread_ts"] = card["thread_ts"]
        channel = {"id": card["channel"]}
        payload = {"user": {"id": user}, "channel": channel, "message": message}
        self._push("interactive", {**payload, "actions": [action]})

    def texts(self) -> list[str]:
        return [post.get("markdown_text") or post.get("text", "") for post in self.posts.values()]

    def cards(self) -> list[dict[str, Any]]:
        return [post for post in self.posts.values() if post.get("blocks")]

    def wait(self, check: Callable[[], Any]) -> Any:
        end = time.monotonic() + 10
        while time.monotonic() < end:
            if result := check():
                return result
            time.sleep(0.02)
        raise AssertionError(f"Slack zeigt nur: {self.texts()}")

    def _ts(self) -> str:
        return f"{next(self._ids)}.0"

    def _push(self, kind: str, payload: dict[str, Any]) -> None:
        self.wait(lambda: self.connected)
        message = {"type": kind, "envelope_id": self._ts(), "payload": payload}
        assert self._socket is not None
        sending = self._socket.send_json(message)
        asyncio.run_coroutine_threadsafe(sending, self._loop).result(5)

    def _serve(self) -> None:
        asyncio.set_event_loop(self._loop)
        self._loop.run_until_complete(self._listen())
        self._loop.run_forever()

    async def _listen(self) -> None:
        app = web.Application()
        app.router.add_get("/socket", self._connect)
        app.router.add_post("/files", self._file)
        app.router.add_route("*", "/api/{method}", self._call)
        self._runner = web.AppRunner(app, shutdown_timeout=0.1)
        await self._runner.setup()
        site = web.TCPSite(self._runner, "127.0.0.1", 0)
        await site.start()
        self.url = f"http://127.0.0.1:{self._runner.addresses[0][1]}"
        self._ready.set()

    async def _connect(self, request: web.Request) -> web.WebSocketResponse:
        self._socket = socket = web.WebSocketResponse()
        await socket.prepare(request)
        async for message in socket:
            self.acknowledged.append(json.loads(message.data)["envelope_id"])
        return socket

    async def _file(self, request: web.Request) -> web.Response:
        await request.read()
        return web.Response(text="OK")

    async def _call(self, request: web.Request) -> web.Response:
        if request.content_type == "application/json":
            body = json.loads(await request.text() or "{}")
        else:
            body = dict(await request.post()) or dict(request.query)
        if request.match_info["method"] == "oauth.v2.user.access":
            good = body["client_secret"] == "geheim" and body["code"] == "code-1"
            answer = {"ok": True, "access_token": "xoxp-gut", "user_id": "UADMIR"}
            return web.json_response(answer if good else {"ok": False, "error": "invalid_code"})
        token = body.get("token") or request.headers.get("Authorization", "")[7:]
        if token not in GOOD:
            return web.json_response({"ok": False, "error": "invalid_auth"})
        method = request.match_info["method"]
        if method in self.errors:
            return web.json_response({"ok": False, "error": self.errors[method]})
        return web.json_response({"ok": True, **self._answer(method, body)})

    def _answer(self, method: str, body: dict[str, Any]) -> dict[str, Any]:
        match method:
            case "auth.test":
                return {"user_id": BOT_USER}
            case "apps.connections.open":
                return {"url": self.url.replace("http", "ws") + "/socket"}
            case "apps.manifest.create":
                assert body["generate_app_token"] == "true"
                self.created.append(json.loads(body["manifest"]))
                return {"app_id": "A1", "app_token": "xapp-gut"}
            case "apps.managedInstall":
                return {"api_access_tokens": self.install_tokens}
            case "apps.manifest.delete":
                self.deleted.append(body["app_id"])
                return {}
            case "chat.postMessage":
                ts = self._ts()
                self.posts[ts] = {**body, "ts": ts}
                return {"ts": ts}
            case "chat.update":
                kept = {k: v for k, v in self.posts[body["ts"]].items() if k != "blocks"}
                self.posts[body["ts"]] = {**kept, **body}
                return {"ts": body["ts"]}
            case "conversations.replies":
                return {"messages": self.thread}
            case "files.getUploadURLExternal":
                self.uploads.append(body["filename"])
                return {"upload_url": f"{self.url}/files", "file_id": "F1"}
            case "files.completeUploadExternal":
                return {"files": [{"id": "F1"}]}
        raise AssertionError(method)
