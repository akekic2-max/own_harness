"""Tests for finding the bots behind a knowledge topic."""

from pathlib import Path

from fastapi.testclient import TestClient

from harness_api.i18n import LANGUAGE_HEADER
from harness_api.main import create_app
from tests.test_knowledge_factory import DummyEngine, make_settings

TOPIC = "fachwissen/newsletter.md"


def add_topic(data_dir: Path, text: str = "# Newsletter\n\n- Dienstags\n") -> None:
    folder = data_dir / "wissen" / "fachwissen"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "newsletter.md").write_text(text, encoding="utf-8", newline="\n")


def test_topic_names_bots_from_recorded_sources(tmp_path: Path) -> None:
    app = create_app(make_settings(tmp_path), DummyEngine())
    store = app.state.store

    def record(source: str, action: str = "updated") -> int:
        return store.add_knowledge_change(
            "run", path=TOPIC, action=action, reason="Neu", source=source, before="", after=""
        ).id

    with TestClient(app) as client:
        add_topic(tmp_path)

        def bots() -> list[tuple[str, str]]:
            topic = client.get("/api/knowledge/fachwissen").json()[0]
            assert "text" not in topic
            return [(bot["id"], bot["name"]) for bot in topic["agents"]]

        # Was vor dem Neuanlegen galt, zählt nicht mehr.
        record("Chat mit Admir, Bot Visuals-Agent (visuals), 2026-12-01")
        record("Chats mit Admir, 2026-12-17", action="created")
        assert bots() == []

        change = record("Chat mit Admir, Bot Kampagnen-Agent (kampagnen), 2026-12-20")
        assert bots() == [("kampagnen", "Kampagnen-Agent")]
        latest = client.get("/api/knowledge/changes").json()[0]
        assert latest["source"] == "Chat mit Admir, Bot Kampagnen-Agent, 2026-12-20"
        assert latest["agents"] == [{"id": "kampagnen", "name": "Kampagnen-Agent"}]

        store.mark_knowledge_change_reverted(change)
        assert bots() == []

        chat = store.create_chat("visuals")
        store.rename_chat(chat.id, "Neues Logo")
        record("Chat „Neues Logo“, 2026-12-21")
        assert bots() == [("visuals", "Visuals-Agent")]


def test_topic_of_a_deleted_bot_is_found_through_its_report(tmp_path: Path) -> None:
    app = create_app(make_settings(tmp_path), DummyEngine())
    flag = app.state.store.create_flag("weg-4d65", kind="fehlt", topic="A", description="B")
    add_topic(tmp_path, f"# Newsletter\n\n- Dienstags (Quelle: Meldung #{flag.id}, 2026-12-21)\n")
    with TestClient(app) as client:
        topic = client.get("/api/knowledge/fachwissen").json()[0]
        assert topic["agents"] == [{"id": "weg-4d65", "name": "Gelöschter Bot"}]
        english = client.get("/api/knowledge/flags", headers={LANGUAGE_HEADER: "en"}).json()
        assert english[0]["agent_name"] == "Deleted bot"
