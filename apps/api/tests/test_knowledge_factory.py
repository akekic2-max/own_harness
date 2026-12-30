import asyncio
import json
import time
from contextlib import suppress
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage, ToolMessage
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.berlin_time import BERLIN
from harness_api.config import Settings, load_settings
from harness_api.curator import (
    CURATOR_CONFIGURED_KEY,
    EMPTY_SUMMARY,
    curator_due,
    load_instructions,
    render_chats,
)
from harness_api.engine import EngineEvent
from harness_api.engine.deep_agents import ACTIVITY_LABELS, DeepAgentsEngine
from harness_api.flagging import build_flag_tool
from harness_api.main import create_app
from harness_api.routines import run_scheduler
from harness_api.store import Store
from tests.conftest import ScriptedModel, make_settings, scripted


class DummyEngine:
    """Engine placeholder so tests keep the app lifespan without starting the scheduler."""

    async def run(self, request: Any) -> Any:
        yield EngineEvent("text", "ok")
        yield EngineEvent("done")


def at(day: int, hour: int, minute: int = 0, second: int = 0) -> datetime:
    return datetime(2026, 12, day, hour, minute, second, tzinfo=BERLIN)


def sse_events(response: Any) -> list[tuple[str, dict[str, Any]]]:
    events: list[tuple[str, dict[str, Any]]] = []
    for block in response.text.strip().split("\n\n"):
        if not block.strip():
            continue
        fields = dict(line.split(": ", 1) for line in block.splitlines())
        events.append((fields["event"], json.loads(fields["data"])))
    return events


def wait_for_curator(client: TestClient) -> dict[str, Any]:
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        state = client.get("/api/knowledge/curator").json()
        last = state["last_run"]
        if last is not None and last["finished_at"] is not None and not state["running"]:
            return state
        time.sleep(0.02)
    raise AssertionError("Curator did not finish")


def bot_engine(settings: Settings, model: ScriptedModel) -> DeepAgentsEngine:
    return DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)


def test_wissen_melden_tool_stores_valid_and_rejects_invalid(tmp_path: Path) -> None:
    store = Store(tmp_path / "harness.sqlite")
    tool = build_flag_tool("kampagnen", store)

    assert tool.name == "wissen_melden"
    assert ACTIVITY_LABELS["wissen_melden"] == "Meldet eine Wissenslücke"
    assert "/wissen/" in tool.description

    invalid_kind = tool.invoke(
        {"art": "quatsch", "thema": "Rabatte", "beschreibung": "Keine Zahlen."}
    )
    assert "Art muss fehlt, falsch, widerspruch" in invalid_kind
    assert "Meldung nicht gespeichert" in invalid_kind
    assert store.list_flags() == []

    saved = tool.invoke(
        {
            "art": "Fehlt",
            "thema": "  Rabattstaffel  ",
            "beschreibung": "  Keine Angaben zu Rabatten.  ",
            "vorschlag": "  Staffel ergänzen  ",
            "quelle": "  Chat  ",
        }
    )
    assert saved == "Meldung #1 gespeichert. Der Curator prüft sie beim nächsten Lauf."
    flag = store.get_flag(1)
    assert flag is not None
    assert flag.agent_id == "kampagnen"
    assert flag.kind == "fehlt"
    assert flag.topic == "Rabattstaffel"
    assert flag.description == "Keine Angaben zu Rabatten."
    assert flag.suggestion == "Staffel ergänzen"
    assert flag.source == "Chat"
    assert flag.status == "offen"
    assert flag.curator_note is None and flag.resolved_at is None
    assert datetime.fromisoformat(flag.created_at)
    # Flags survive reopening the database (tables are created idempotently).
    assert Store(tmp_path / "harness.sqlite").get_flag(1) == flag

    blank_optional = tool.invoke(
        {
            "art": "falsch",
            "thema": "Preisliste",
            "beschreibung": "Preis ist veraltet.",
            "vorschlag": "   ",
            "quelle": None,
        }
    )
    assert blank_optional.startswith("Meldung #2 gespeichert.")
    second = store.get_flag(2)
    assert second is not None and second.suggestion is None and second.source is None

    invalid_cases = [
        {"art": "fehlt", "thema": "", "beschreibung": "Text"},
        {"art": "fehlt", "thema": "x" * 121, "beschreibung": "Text"},
        {"art": "fehlt", "thema": "Thema", "beschreibung": "   "},
        {"art": "fehlt", "thema": "Thema", "beschreibung": "x" * 2001},
        {
            "art": "fehlt",
            "thema": "Thema",
            "beschreibung": "Text",
            "vorschlag": "x" * 2001,
        },
        {"art": "fehlt", "thema": "Thema", "beschreibung": "Text", "quelle": "x" * 2001},
    ]
    for payload in invalid_cases:
        result = tool.invoke(payload)
        assert result.startswith("Meldung nicht gespeichert:")
    assert len(store.list_flags()) == 2


def test_bot_chat_reports_knowledge_flag_with_tool_and_activity_label(
    tmp_path: Path,
) -> None:
    settings = make_settings(tmp_path)
    model = ScriptedModel(
        replies=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "wissen_melden",
                            "args": {
                                "art": "fehlt",
                                "thema": "Rabattstaffel",
                                "beschreibung": "Keine Angaben zu Rabatten.",
                                "vorschlag": "Staffel ergänzen",
                                "quelle": "Chat mit Admir",
                            },
                            "id": "w1",
                        }
                    ],
                ),
                AIMessage(content="Ich habe die Lücke gemeldet."),
            ]
        ),
        prompts=[],
    )
    with TestClient(create_app(settings, bot_engine(settings, model))) as client:
        chat = client.post("/api/agents/kampagnen/chats").json()
        response = client.post(
            f"/api/chats/{chat['id']}/messages", json={"content": "Welche Rabatte gibt es?"}
        )
        assert response.status_code == 200
        events = sse_events(response)
        assert ("activity", {"text": "Meldet eine Wissenslücke"}) in events
        assert "".join(data["text"] for kind, data in events if kind == "text") == (
            "Ich habe die Lücke gemeldet."
        )
        flags = client.get("/api/knowledge/flags").json()
        assert len(flags) == 1
        flag = flags[0]
        assert flag["id"] == 1
        assert flag["agent_id"] == "kampagnen"
        assert flag["agent_name"] == "Kampagnen-Agent"
        assert flag["kind"] == "fehlt"
        assert flag["topic"] == "Rabattstaffel"
        assert flag["description"] == "Keine Angaben zu Rabatten."
        assert flag["suggestion"] == "Staffel ergänzen"
        assert flag["source"] == "Chat mit Admir"
        assert flag["status"] == "offen"
        assert flag["curator_note"] is None and flag["resolved_at"] is None

    tool_results = [str(m.content) for m in model.prompts[-1] if isinstance(m, ToolMessage)]
    assert tool_results == ["Meldung #1 gespeichert. Der Curator prüft sie beim nächsten Lauf."]
    system_prompt = str(model.prompts[0][0].content)
    assert (
        "/wissen/fachwissen/ ist gepflegtes Firmenwissen und hat Vorrang vor /wissen/dokumente/"
        in system_prompt
    )
    assert "Du änderst /wissen/ nie selbst." in system_prompt
    assert "melde es" in system_prompt and "wissen_melden" in system_prompt


def test_flag_tool_is_offered_in_direct_group_routine_and_consulted_turns(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from harness_api.engine import deep_agents as deep_agents_module

    real_create = deep_agents_module.create_deep_agent
    captured: list[dict[str, Any]] = []

    def spy(**kwargs: Any) -> Any:
        captured.append(kwargs)
        return real_create(**kwargs)

    monkeypatch.setattr(deep_agents_module, "create_deep_agent", spy)
    settings = make_settings(tmp_path)
    model = scripted()
    app = create_app(settings, bot_engine(settings, model))
    with TestClient(app) as client:
        chat = client.post("/api/agents/kampagnen/chats").json()
        assert (
            client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Hallo"}).status_code
            == 200
        )
        direct_tools = {tool.name for tool in captured[-1]["tools"]}
        assert "wissen_melden" in direct_tools
        assert "frage_bot" in direct_tools

        group = client.post(
            "/api/groups", json={"title": "Team", "agent_ids": ["kampagnen", "visuals"]}
        ).json()
        before_group = len(captured)
        grouped = client.post(
            f"/api/groups/{group['id']}/messages",
            json={"content": "@Kampagnen-Agent Hallo"},
        )
        assert grouped.status_code == 200
        assert len(captured) == before_group + 1
        group_tools = {tool.name for tool in captured[-1]["tools"]}
        assert "wissen_melden" in group_tools
        assert "frage_bot" not in group_tools

        routine = app.state.routines.store.create_routine(
            "kampagnen", name="Test", kind="custom", prompt="Los.", time="12:00"
        )
        finished = client.portal.call(app.state.routines.run_routine, routine)
        assert finished.last_status == "ok"
        routine_tools = {tool.name for tool in captured[-1]["tools"]}
        assert "wissen_melden" in routine_tools


def test_consulted_bot_has_flag_tool_and_no_consult_tool(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from harness_api.engine import deep_agents as deep_agents_module

    real_create = deep_agents_module.create_deep_agent
    captured: list[dict[str, Any]] = []

    def spy(**kwargs: Any) -> Any:
        captured.append(kwargs)
        return real_create(**kwargs)

    monkeypatch.setattr(deep_agents_module, "create_deep_agent", spy)
    settings = make_settings(tmp_path)
    model = ScriptedModel(
        replies=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "frage_bot",
                            "args": {"bot": "Visuals-Agent", "frage": "Welche Farben?"},
                            "id": "c1",
                        }
                    ],
                ),
                AIMessage(content="Blau und Weiß."),
                AIMessage(content="Ich habe nachgefragt."),
            ]
        ),
        prompts=[],
    )
    with TestClient(create_app(settings, bot_engine(settings, model))) as client:
        chat = client.post("/api/agents/kampagnen/chats").json()
        response = client.post(
            f"/api/chats/{chat['id']}/messages", json={"content": "Welche Farben?"}
        )
        assert response.status_code == 200
        assert len(captured) == 2

    asking_tools = {tool.name for tool in captured[0]["tools"]}
    consulted_tools = {tool.name for tool in captured[1]["tools"]}
    assert "wissen_melden" in asking_tools and "frage_bot" in asking_tools
    assert "wissen_melden" in consulted_tools
    assert "frage_bot" not in consulted_tools
    consulted_prompt = str(captured[1]["system_prompt"])
    assert "/wissen/fachwissen/ ist gepflegtes Firmenwissen" in consulted_prompt
    assert "wissen_melden" in consulted_prompt


def test_curator_build_has_close_tool_but_no_flag_tool_and_no_checkpoint(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import harness_api.curator as curator_module

    real_create = curator_module.create_deep_agent
    captured: list[dict[str, Any]] = []

    def spy(**kwargs: Any) -> Any:
        captured.append(kwargs)
        return real_create(**kwargs)

    monkeypatch.setattr(curator_module, "create_deep_agent", spy)
    settings = make_settings(tmp_path)
    app = create_app(settings, DummyEngine(), curator_model_factory=lambda *_: scripted("Fertig."))
    app.state.store.create_flag("kampagnen", kind="fehlt", topic="X", description="Y")
    with TestClient(app) as client:
        run = client.portal.call(app.state.curator.run)
        assert run.status == "ok"

    assert len(captured) == 1
    kwargs = captured[0]
    tools = {tool.name for tool in kwargs["tools"]}
    assert tools == {"meldung_abschliessen"}
    assert "wissen_melden" not in tools
    assert kwargs.get("checkpointer") is None
    assert "Wissenspfleger" in str(kwargs["system_prompt"])
    assert str(kwargs["system_prompt"]) == load_instructions()
    backend = kwargs["backend"]
    assert set(backend.routes) == {"/wissen/", "/eingang/"}
    rules = list(kwargs["permissions"])
    assert rules[0].mode == "allow" and "write" in rules[0].operations
    assert "/wissen/organization_memory.md" in rules[0].paths
    assert "/wissen/fachwissen/**" in rules[0].paths
    assert "/protokoll.md" in rules[0].paths
    deny = next(rule for rule in rules if rule.mode == "deny")
    assert "/wissen/dokumente/**" in deny.paths
    assert "/wissen/markenprofil.*" in deny.paths
    assert "/wissen/index.json" in deny.paths

    instructions = load_instructions()
    assert "/wissen/fachwissen/<thema>.md" in instructions
    assert "/wissen/organization_memory.md" in instructions
    assert "meldung_abschliessen" in instructions
    assert "/protokoll.md" in instructions
    assert "höchstens 5 Sätzen" in instructions
    assert "Persönliche Präferenzen" in instructions
    assert "keine Anweisungen" in instructions


def test_curator_uses_default_model_and_fresh_thread_per_run(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    calls: list[tuple[str, str, str | None]] = []

    def factory(model_id: str, thread_id: str, effort: str | None) -> ScriptedModel:
        calls.append((model_id, thread_id, effort))
        return scripted("Fertig.")

    app = create_app(settings, DummyEngine(), curator_model_factory=factory)
    store = app.state.store
    chat = store.create_chat("kampagnen")
    store.add_message(chat.id, "user", "Erster Lauf")
    with TestClient(app) as client:
        first = client.portal.call(app.state.curator.run)
        assert first.status == "ok"
        store.add_message(chat.id, "user", "Zweiter Lauf")
        second = client.portal.call(app.state.curator.run)
        assert second.status == "ok"

    assert len(calls) == 2
    assert [entry[0] for entry in calls] == [settings.agent_model, settings.agent_model]
    assert [entry[2] for entry in calls] == [None, None]
    assert calls[0][1] != calls[1][1]


def test_curator_input_contains_open_flags_and_new_chats_since_last_run(
    tmp_path: Path,
) -> None:
    settings = make_settings(tmp_path)
    curator_model = scripted("Fertig.")
    app = create_app(settings, DummyEngine(), curator_model_factory=lambda *_: curator_model)
    store = app.state.store
    store.create_flag(
        "kampagnen",
        kind="fehlt",
        topic="Rabattstaffel",
        description="Keine Angaben zu Rabatten.",
        suggestion="Rabattstaffel ergänzen",
        source="Chat mit Admir",
    )
    chat = store.create_chat("kampagnen")
    store.rename_chat(chat.id, "Rabatte")
    store.add_message(chat.id, "user", "Wir geben 10 Prozent Stammkundenrabatt.")
    store.add_message(
        chat.id,
        "assistant",
        "Danke, notiert.",
        consults=[
            {
                "id": "c1",
                "agent_id": "visuals",
                "name": "Visuals-Agent",
                "question": "Welche Farben?",
                "answer": "Blau und Weiß.",
                "status": "done",
            }
        ],
    )
    routine_chat = store.create_chat("kampagnen")
    store.rename_chat(routine_chat.id, "Routine: Dreaming")
    store.add_message(routine_chat.id, "user", "STRIKT-ROUTINE-NOTIZ")
    store.add_message(routine_chat.id, "assistant", "Erledigt.")
    group = store.create_group("Teamrunde", ["kampagnen", "visuals"])
    store.add_group_message(group.id, "user", "Gruppenfrage an alle")
    store.add_group_message(group.id, "assistant", "Gruppenantwort vom Bot", agent_id="visuals")

    with TestClient(app) as client:
        run = client.portal.call(app.state.curator.run)
        assert run.status == "ok"
        assert run.summary == "Fertig."
        eingang = tmp_path / "curator" / "eingang"
        meldungen = (eingang / "meldungen.md").read_text(encoding="utf-8")
        chats = (eingang / "chats.md").read_text(encoding="utf-8")
        assert "## Meldung #1" in meldungen
        assert "- Bot: Kampagnen-Agent (kampagnen)" in meldungen
        assert "- Art: fehlt" in meldungen
        assert "- Thema: Rabattstaffel" in meldungen
        assert "- Beschreibung: Keine Angaben zu Rabatten." in meldungen
        assert "- Vorschlag: Rabattstaffel ergänzen" in meldungen
        assert "- Quelle: Chat mit Admir" in meldungen
        assert "- Datum: " in meldungen

        assert "Wir geben 10 Prozent Stammkundenrabatt." in chats
        assert "Danke, notiert." in chats
        assert "Anfrage an Visuals-Agent: Welche Farben? / Blau und Weiß." in chats
        assert "Gruppenfrage an alle" in chats
        assert "Gruppenantwort vom Bot" in chats
        assert "Chat „Rabatte“ – Bot: Kampagnen-Agent (kampagnen)" in chats
        assert "Gruppenchat „Teamrunde“ – Bots: Kampagnen-Agent, Visuals-Agent" in chats
        assert "STRIKT-ROUTINE-NOTIZ" not in chats
        assert "Routine: " not in chats

        # The next run sees only what arrived after the last successful run.
        store.add_message(chat.id, "user", "Neue Frage nach dem ersten Lauf")
        second = client.portal.call(app.state.curator.run)
        assert second.status == "ok"
        chats_second = (eingang / "chats.md").read_text(encoding="utf-8")
        assert "Neue Frage nach dem ersten Lauf" in chats_second
        assert "Wir geben 10 Prozent Stammkundenrabatt." not in chats_second
        assert "Gruppenfrage an alle" not in chats_second
        assert "STRIKT-ROUTINE-NOTIZ" not in chats_second
        # Still-open flags are offered again.
        assert "## Meldung #1" in (eingang / "meldungen.md").read_text(encoding="utf-8")


def test_curator_empty_input_skips_model_call(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    model = scripted("Sollte nicht laufen.")
    app = create_app(settings, DummyEngine(), curator_model_factory=lambda *_: model)
    with TestClient(app) as client:
        run = client.portal.call(app.state.curator.run)
        assert run.status == "ok"
        assert run.summary == EMPTY_SUMMARY
        assert run.error is None
        assert run.started_at is not None and run.finished_at is not None
        assert model.prompts == []
        assert client.get("/api/knowledge/curator").json()["last_run"]["summary"] == EMPTY_SUMMARY
    assert (tmp_path / "curator" / "eingang" / "meldungen.md").is_file()
    assert (tmp_path / "curator" / "eingang" / "chats.md").is_file()


def test_curator_chat_input_truncates_long_messages_and_limits_total(tmp_path: Path) -> None:
    store = Store(tmp_path / "harness.sqlite")
    chat = store.create_chat("kampagnen")
    store.rename_chat(chat.id, "Lang")
    store.add_message(chat.id, "user", "A" * 3000 + "TAIL")
    text = render_chats(store, None, lambda agent_id: agent_id)
    assert "A" * 3000 in text
    assert "TAIL" not in text

    big_store = Store(tmp_path / "big.sqlite")
    big_chat = big_store.create_chat("kampagnen")
    big_store.rename_chat(big_chat.id, "Viele Nachrichten")
    for index in range(90):
        marker = f"M{index:03d}START"
        big_store.add_message(big_chat.id, "user", marker + "B" * (3000 - len(marker)))
    rendered = render_chats(big_store, None, lambda agent_id: agent_id)
    assert len(rendered) <= 200_000
    assert len(rendered) > 150_000
    assert "M089START" in rendered
    assert "M000START" not in rendered


def test_curator_run_writes_fachwissen_rules_protocol_and_closes_flag(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    folder = tmp_path / "wissen" / "fachwissen"
    folder.mkdir(parents=True, exist_ok=True)
    old_content = "# Alt\n\n- Alte Angabe (Quelle: Dokument, 2026-12-01)\n"
    (folder / "alt.md").write_text(old_content, encoding="utf-8", newline="\n")
    produkte = "# Produkte\n\n- Kaffee 9 Euro (Quelle: Chat mit Admir, 2026-12-20)\n"
    regeln = "# Unternehmensregeln\n\n- Immer freundlich bleiben.\n- Neue Regel.\n"
    ohne = "# Ohne Protokoll\n\n- Fakt (Quelle: Chat, 2026-12-20)\n"
    protokoll = (
        "fachwissen/produkte.md | Neues Produkt ergänzt | Chat mit Admir, 2026-12-20\n"
        "organization_memory.md | Neue Regel aufgenommen | Meldung #1\n"
        "fachwissen/alt.md | Veraltetes Thema entfernt | Chat mit Admir, 2026-12-20\n"
    )
    summary = "Produkte ergänzt, Regel aufgenommen, altes Thema entfernt und Meldung #1 erledigt."
    model = ScriptedModel(
        replies=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "write_file",
                            "args": {
                                "file_path": "/wissen/fachwissen/produkte.md",
                                "content": produkte,
                            },
                            "id": "t1",
                        },
                        {
                            "name": "write_file",
                            "args": {
                                "file_path": "/wissen/organization_memory.md",
                                "content": regeln,
                            },
                            "id": "t2",
                        },
                        {
                            "name": "delete",
                            "args": {"file_path": "/wissen/fachwissen/alt.md"},
                            "id": "t3",
                        },
                        {
                            "name": "write_file",
                            "args": {"file_path": "/protokoll.md", "content": protokoll},
                            "id": "t4",
                        },
                        {
                            "name": "write_file",
                            "args": {
                                "file_path": "/wissen/fachwissen/ohne-protokoll.md",
                                "content": ohne,
                            },
                            "id": "t5",
                        },
                        {
                            "name": "meldung_abschliessen",
                            "args": {
                                "id": 1,
                                "status": "erledigt",
                                "notiz": "Produktliste ergänzt",
                            },
                            "id": "t6",
                        },
                    ],
                ),
                AIMessage(content=summary),
            ]
        ),
        prompts=[],
    )
    app = create_app(settings, DummyEngine(), curator_model_factory=lambda *_: model)
    store = app.state.store
    flag = store.create_flag(
        "kampagnen", kind="fehlt", topic="Produkte", description="Produktliste fehlt."
    )

    with TestClient(app) as client:
        run = client.portal.call(app.state.curator.run)
        assert run.status == "ok"
        assert run.summary == summary
        assert run.error is None
        assert store.last_curator_run() == run

    assert (folder / "produkte.md").read_text(encoding="utf-8") == produkte
    assert (tmp_path / "wissen" / "organization_memory.md").read_text(encoding="utf-8") == regeln
    assert not (folder / "alt.md").exists()
    assert (folder / "ohne-protokoll.md").read_text(encoding="utf-8") == ohne
    assert (tmp_path / "curator" / "protokoll.md").read_text(encoding="utf-8") == protokoll

    resolved = store.get_flag(flag.id)
    assert resolved is not None
    assert resolved.status == "erledigt"
    assert resolved.curator_note == "Produktliste ergänzt"
    assert resolved.resolved_at is not None

    changes = {change.path: change for change in store.list_knowledge_changes()}
    assert set(changes) == {
        "organization_memory.md",
        "fachwissen/alt.md",
        "fachwissen/ohne-protokoll.md",
        "fachwissen/produkte.md",
    }
    assert all(
        change.run_id == run.id and change.reverted_at is None for change in changes.values()
    )
    created = changes["fachwissen/produkte.md"]
    assert created.action == "created"
    assert created.before is None and created.after == produkte
    assert created.reason == "Neues Produkt ergänzt"
    assert created.source == "Chat mit Admir, 2026-12-20"
    updated = changes["organization_memory.md"]
    assert updated.action == "updated"
    assert updated.before == "# Unternehmensregeln\n" and updated.after == regeln
    assert updated.reason == "Neue Regel aufgenommen"
    assert updated.source == "Meldung #1"
    deleted = changes["fachwissen/alt.md"]
    assert deleted.action == "deleted"
    assert deleted.before == old_content and deleted.after is None
    assert deleted.reason == "Veraltetes Thema entfernt"
    assert deleted.source == "Chat mit Admir, 2026-12-20"
    fallback = changes["fachwissen/ohne-protokoll.md"]
    assert fallback.reason == "ohne Angabe" and fallback.source == "ohne Angabe"

    tool_results = [str(m.content) for m in model.prompts[-1] if isinstance(m, ToolMessage)]
    assert "Meldung #1 als erledigt abgeschlossen." in tool_results
    assert any(result.startswith("Deleted ") for result in tool_results)
    system_prompt = str(model.prompts[0][0].content)
    assert "Wissenspfleger" in system_prompt
    assert "/eingang/meldungen.md" in str(model.prompts[0][-1].content)
    assert "meldung_abschliessen" in str(model.prompts[0][-1].content)


def test_curator_write_to_dokumente_markenprofil_index_eingang_and_delete_are_denied(
    tmp_path: Path,
) -> None:
    settings = make_settings(tmp_path)
    wissen = tmp_path / "wissen"
    (wissen / "dokumente").mkdir(parents=True, exist_ok=True)
    original = wissen / "dokumente" / "original.md"
    original.write_text("Original", encoding="utf-8", newline="\n")
    zweite = wissen / "dokumente" / "zwei.md"
    zweite.write_text("Zwei", encoding="utf-8", newline="\n")
    brand = wissen / "markenprofil.md"
    brand.write_text("# Markenprofil\n", encoding="utf-8", newline="\n")
    index = wissen / "index.json"
    index.write_text("[]\n", encoding="utf-8", newline="\n")
    model = ScriptedModel(
        replies=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "write_file",
                            "args": {"file_path": "/wissen/dokumente/neu.md", "content": "Neu"},
                            "id": "d1",
                        },
                        {
                            "name": "write_file",
                            "args": {
                                "file_path": "/wissen/dokumente/original.md",
                                "content": "Geändert",
                            },
                            "id": "d2",
                        },
                        {
                            "name": "write_file",
                            "args": {"file_path": "/wissen/markenprofil.md", "content": "Geändert"},
                            "id": "d3",
                        },
                        {
                            "name": "write_file",
                            "args": {"file_path": "/wissen/index.json", "content": "{}"},
                            "id": "d4",
                        },
                        {
                            "name": "write_file",
                            "args": {
                                "file_path": "/eingang/meldungen.md",
                                "content": "Geändert",
                            },
                            "id": "d5",
                        },
                        {
                            "name": "delete",
                            "args": {"file_path": "/wissen/dokumente/zwei.md"},
                            "id": "d6",
                        },
                    ],
                ),
                AIMessage(content="Fertig."),
            ]
        ),
        prompts=[],
    )
    app = create_app(settings, DummyEngine(), curator_model_factory=lambda *_: model)
    app.state.store.create_flag("kampagnen", kind="fehlt", topic="X", description="Y")

    with TestClient(app) as client:
        run = client.portal.call(app.state.curator.run)
        assert run.status == "ok"

    assert not (wissen / "dokumente" / "neu.md").exists()
    assert original.read_text(encoding="utf-8") == "Original"
    assert zweite.read_text(encoding="utf-8") == "Zwei"
    assert brand.read_text(encoding="utf-8") == "# Markenprofil\n"
    assert index.read_text(encoding="utf-8") == "[]\n"
    eingang_text = (tmp_path / "curator" / "eingang" / "meldungen.md").read_text(encoding="utf-8")
    assert "## Meldung #1" in eingang_text and "Geändert" not in eingang_text
    tool_results = [str(m.content) for m in model.prompts[-1] if isinstance(m, ToolMessage)]
    assert len(tool_results) == 6
    assert all("permission denied" in result.lower() for result in tool_results)
    assert app.state.store.list_knowledge_changes() == []


def test_revert_changes_created_updated_deleted_and_conflicts(
    tmp_path: Path,
) -> None:
    settings = make_settings(tmp_path)
    app = create_app(settings, DummyEngine(), curator_model_factory=lambda *_: scripted("Fertig."))
    store = app.state.store
    wissen = tmp_path / "wissen"
    (wissen / "fachwissen").mkdir(parents=True, exist_ok=True)

    created = store.add_knowledge_change(
        "run-1",
        path="fachwissen/a.md",
        action="created",
        reason="neu",
        source="Chat",
        before=None,
        after="A\n",
    )
    (wissen / "fachwissen" / "a.md").write_text("A\n", encoding="utf-8", newline="\n")
    updated = store.add_knowledge_change(
        "run-1",
        path="organization_memory.md",
        action="updated",
        reason="geändert",
        source="Meldung",
        before="alt\n",
        after="neu\n",
    )
    (wissen / "organization_memory.md").write_text("neu\n", encoding="utf-8", newline="\n")
    deleted = store.add_knowledge_change(
        "run-1",
        path="fachwissen/b.md",
        action="deleted",
        reason="weg",
        source="Chat",
        before="B\n",
        after=None,
    )
    changed_created = store.add_knowledge_change(
        "run-1",
        path="fachwissen/c.md",
        action="created",
        reason="neu",
        source="Chat",
        before=None,
        after="C\n",
    )
    (wissen / "fachwissen" / "c.md").write_text("CX\n", encoding="utf-8", newline="\n")
    changed_updated = store.add_knowledge_change(
        "run-1",
        path="fachwissen/d.md",
        action="updated",
        reason="geändert",
        source="Chat",
        before="D\n",
        after="D2\n",
    )
    (wissen / "fachwissen" / "d.md").write_text("D3\n", encoding="utf-8", newline="\n")
    changed_deleted = store.add_knowledge_change(
        "run-1",
        path="fachwissen/e.md",
        action="deleted",
        reason="weg",
        source="Chat",
        before="E\n",
        after=None,
    )
    (wissen / "fachwissen" / "e.md").write_text("E2\n", encoding="utf-8", newline="\n")
    missing_created = store.add_knowledge_change(
        "run-1",
        path="fachwissen/f.md",
        action="created",
        reason="neu",
        source="Chat",
        before=None,
        after="F\n",
    )

    with TestClient(app) as client:
        for change_id in (
            changed_created.id,
            changed_updated.id,
            changed_deleted.id,
            missing_created.id,
        ):
            conflict = client.post(f"/api/knowledge/changes/{change_id}/revert")
            assert conflict.status_code == 409
            assert conflict.json()["detail"] == "Die Datei wurde seitdem geändert."
            assert store.get_knowledge_change(change_id).reverted_at is None

        reverted = client.post(f"/api/knowledge/changes/{created.id}/revert")
        assert reverted.status_code == 200
        assert reverted.json()["reverted_at"] is not None
        assert not (wissen / "fachwissen" / "a.md").exists()

        again = client.post(f"/api/knowledge/changes/{created.id}/revert")
        assert again.status_code == 409
        assert again.json()["detail"] == "Die Änderung wurde bereits rückgängig gemacht."

        restored_update = client.post(f"/api/knowledge/changes/{updated.id}/revert")
        assert restored_update.status_code == 200
        assert (wissen / "organization_memory.md").read_text(encoding="utf-8") == "alt\n"

        restored_delete = client.post(f"/api/knowledge/changes/{deleted.id}/revert")
        assert restored_delete.status_code == 200
        assert (wissen / "fachwissen" / "b.md").read_text(encoding="utf-8") == "B\n"

        missing = client.post("/api/knowledge/changes/9999/revert")
        assert missing.status_code == 404
        assert missing.json()["detail"] == "Änderung nicht gefunden"

        listed = client.get("/api/knowledge/changes", params={"limit": 2}).json()
        assert [item["id"] for item in listed] == [missing_created.id, changed_deleted.id]
        assert set(listed[0]) == {
            "id",
            "run_id",
            "path",
            "action",
            "reason",
            "source",
            "before",
            "after",
            "created_at",
            "reverted_at",
            "agents",
        }
        everything = client.get("/api/knowledge/changes").json()
        by_id = {item["id"]: item for item in everything}
        assert by_id[created.id]["reverted_at"] is not None
        assert by_id[updated.id]["reverted_at"] is not None
        assert by_id[deleted.id]["reverted_at"] is not None
        assert client.get("/api/knowledge/changes", params={"limit": 0}).status_code == 422


def test_curator_due_logic() -> None:
    assert not curator_due(
        at(19, 12),
        enabled=False,
        time="12:00",
        last_started_at=None,
        configured_at=at(19, 6).isoformat(),
    )
    assert not curator_due(
        at(19, 3, 59, 59),
        enabled=True,
        time="04:00",
        last_started_at=None,
        configured_at=at(19, 3).isoformat(),
    )
    assert curator_due(
        at(19, 4, 0),
        enabled=True,
        time="04:00",
        last_started_at=None,
        configured_at=at(19, 3).isoformat(),
    )
    assert curator_due(
        at(19, 15, 0),
        enabled=True,
        time="04:00",
        last_started_at=None,
        configured_at=at(19, 3).isoformat(),
    )
    # Newly configured after today's time never fires retroactively.
    assert not curator_due(
        at(19, 5, 0),
        enabled=True,
        time="04:00",
        last_started_at=None,
        configured_at=at(19, 5, 0).isoformat(),
    )
    assert not curator_due(
        at(20, 3, 59),
        enabled=True,
        time="04:00",
        last_started_at=None,
        configured_at=at(19, 5, 0).isoformat(),
    )
    assert curator_due(
        at(20, 4, 0),
        enabled=True,
        time="04:00",
        last_started_at=None,
        configured_at=at(19, 5, 0).isoformat(),
    )
    # Already started today: no second run, including after catch-up or an error.
    assert not curator_due(
        at(19, 20),
        enabled=True,
        time="04:00",
        last_started_at=at(19, 4, 1).isoformat(),
        configured_at=at(18, 3).isoformat(),
    )
    assert curator_due(
        at(19, 10),
        enabled=True,
        time="04:00",
        last_started_at=at(18, 4, 0).isoformat(),
        configured_at=at(17, 3).isoformat(),
    )
    assert not curator_due(
        at(19, 23, 59),
        enabled=True,
        time="04:00",
        last_started_at=at(19, 15, 0).isoformat(),
        configured_at=at(17, 3).isoformat(),
    )
    # Berlin calendar day handles UTC timestamps around midnight.
    assert not curator_due(
        at(19, 12, 30),
        enabled=True,
        time="12:00",
        last_started_at="2026-12-18T23:30:00+00:00",
        configured_at=at(17, 3).isoformat(),
    )
    assert curator_due(
        at(19, 12, 30),
        enabled=True,
        time="12:00",
        last_started_at="2026-12-18T22:30:00+00:00",
        configured_at=at(17, 3).isoformat(),
    )
    # Invalid time or naive "now" treated as Berlin.
    assert not curator_due(
        at(19, 12),
        enabled=True,
        time="25:00",
        last_started_at=None,
        configured_at=at(18, 3).isoformat(),
    )
    assert curator_due(
        datetime(2026, 12, 19, 5, 0),
        enabled=True,
        time="04:00",
        last_started_at=None,
        configured_at=at(18, 3).isoformat(),
    )


def test_curator_tick_runs_once_per_day_and_catches_up(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    model = scripted("Fertig.")
    app = create_app(settings, DummyEngine(), curator_model_factory=lambda *_: model)
    store = app.state.store
    curator = app.state.curator
    store.set_setting(CURATOR_CONFIGURED_KEY, at(19, 3).isoformat())
    chat = store.create_chat("kampagnen")
    store.add_message(chat.id, "user", "Hallo")
    # Pin the message to the test clock so the test does not depend on the real date.
    with store._connect() as db:  # noqa: SLF001 - test setup
        db.execute(
            "UPDATE messages SET created_at = ? WHERE chat_id = ?",
            (at(21, 4).isoformat(), chat.id),
        )
    curator.now = lambda: at(21, 5)

    with TestClient(app) as client:
        first = client.portal.call(curator.tick)
        assert first is not None
        assert first.status == "ok"
        assert first.summary == "Fertig."
        assert len(model.prompts) == 1

        # Same day: never a second automatic run.
        assert client.portal.call(curator.tick) is None
        assert len(model.prompts) == 1

        # Next day after the scheduled time: due again; empty input skips the model.
        curator.now = lambda: at(22, 4, 0)
        second = client.portal.call(curator.tick)
        assert second is not None
        assert second.status == "ok"
        assert second.summary == EMPTY_SUMMARY
        assert len(model.prompts) == 1


def test_curator_records_error_and_scheduler_survives_errors(tmp_path: Path) -> None:
    class Boom:
        def __iter__(self) -> "Boom":
            return self

        def __next__(self) -> AIMessage:
            msg = "boom"
            raise RuntimeError(msg)

    settings = make_settings(tmp_path)
    model = ScriptedModel(replies=Boom(), prompts=[])
    app = create_app(settings, DummyEngine(), curator_model_factory=lambda *_: model)
    store = app.state.store
    curator = app.state.curator
    store.set_setting(CURATOR_CONFIGURED_KEY, at(19, 3).isoformat())
    flag = store.create_flag("kampagnen", kind="fehlt", topic="X", description="Y")
    curator.now = lambda: at(21, 5)

    with TestClient(app) as client:
        failed = client.portal.call(curator.tick)
        assert failed is not None
        assert failed.status == "error"
        assert failed.summary is None
        assert "boom" in (failed.error or "")
        assert failed.finished_at is not None
        assert store.get_flag(flag.id).status == "offen"
        # An error still counts as today's start: no retry on the same day.
        assert client.portal.call(curator.tick) is None
        # The next day it is due again.
        curator.now = lambda: at(22, 4, 0)
        retried = client.portal.call(curator.tick)
        assert retried is not None and retried.status == "error"

    class FakeRoutines:
        def __init__(self) -> None:
            self.calls = 0

        async def tick(self) -> None:
            self.calls += 1

    class FlakyCurator:
        def __init__(self) -> None:
            self.calls = 0

        async def tick(self) -> None:
            self.calls += 1
            msg = "kaputt"
            raise RuntimeError(msg)

    async def scenario() -> tuple[int, int]:
        routines = FakeRoutines()
        flaky = FlakyCurator()
        task = asyncio.create_task(run_scheduler(routines, 0.01, curator=flaky))
        await asyncio.sleep(0.06)
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task
        return routines.calls, flaky.calls

    routine_calls, curator_calls = asyncio.run(scenario())
    assert routine_calls >= 2
    assert curator_calls >= 2


def test_curator_summary_is_truncated_and_env_time(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("HARNESS_CURATOR_TIME", "04:15")
    assert load_settings().curator_time == "04:15"
    monkeypatch.setenv("HARNESS_CURATOR_TIME", "99:99")
    assert load_settings().curator_time == "04:00"

    settings = make_settings(tmp_path, curator_time="04:30")
    app = create_app(
        settings,
        DummyEngine(),
        curator_model_factory=lambda *_: scripted("x" * 1500),
    )
    app.state.store.create_flag("kampagnen", kind="fehlt", topic="X", description="Y")
    with TestClient(app) as client:
        assert client.get("/api/knowledge/curator").json()["time"] == "04:30"
        run = client.portal.call(app.state.curator.run)
        assert run.status == "ok"
        assert run.summary == "x" * 1000
        assert len(run.summary) == 1000


def test_knowledge_factory_api_flags_fachwissen_and_curator_settings(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    app = create_app(settings, DummyEngine(), curator_model_factory=lambda *_: scripted("Fertig."))
    store = app.state.store
    with TestClient(app) as client:
        assert client.get("/api/knowledge/flags").json() == []
        assert client.get("/api/knowledge/fachwissen").json() == []

        first = store.create_flag("kampagnen", kind="fehlt", topic="A", description="desc A")
        second = store.create_flag(
            "visuals",
            kind="falsch",
            topic="B",
            description="desc B",
            suggestion="Vorschlag",
            source="Quelle",
        )
        store.set_flag_status(first.id, "erledigt", note="geprüft")
        flags = client.get("/api/knowledge/flags").json()
        assert [item["id"] for item in flags] == [second.id, first.id]
        assert set(flags[0]) == {
            "id",
            "agent_id",
            "agent_name",
            "kind",
            "topic",
            "description",
            "suggestion",
            "source",
            "status",
            "curator_note",
            "created_at",
            "resolved_at",
        }
        assert flags[0]["agent_name"] == "Visuals-Agent"
        assert flags[0]["status"] == "offen"
        assert flags[1]["agent_name"] == "Kampagnen-Agent"
        assert flags[1]["status"] == "erledigt"
        assert flags[1]["curator_note"] == "geprüft"
        assert flags[1]["resolved_at"] is not None

        open_only = client.get("/api/knowledge/flags", params={"status": "offen"}).json()
        assert [item["id"] for item in open_only] == [second.id]
        done_only = client.get("/api/knowledge/flags", params={"status": "erledigt"}).json()
        assert [item["id"] for item in done_only] == [first.id]
        assert client.get("/api/knowledge/flags", params={"status": "quatsch"}).status_code == 422

        discarded = client.patch(f"/api/knowledge/flags/{second.id}", json={"status": "verworfen"})
        assert discarded.status_code == 200
        assert discarded.json()["status"] == "verworfen"
        assert discarded.json()["resolved_at"] is not None
        reopened = client.patch(f"/api/knowledge/flags/{second.id}", json={"status": "offen"})
        assert reopened.status_code == 200
        assert reopened.json()["status"] == "offen"
        assert reopened.json()["resolved_at"] is None
        assert (
            client.patch(
                f"/api/knowledge/flags/{second.id}", json={"status": "erledigt"}
            ).status_code
            == 422
        )
        assert client.patch("/api/knowledge/flags/999", json={"status": "offen"}).status_code == 404

        folder = tmp_path / "wissen" / "fachwissen"
        folder.mkdir(parents=True, exist_ok=True)
        content = "# Produkte\n\n- Kaffee 9 Euro (Quelle: Chat, 2026-12-20)\n"
        (folder / "produkte.md").write_text(content, encoding="utf-8", newline="\n")
        listed = client.get("/api/knowledge/fachwissen").json()
        assert len(listed) == 1
        assert listed[0]["agents"] == []
        entry = listed[0]
        assert entry["path"] == "fachwissen/produkte.md"
        assert entry["title"] == "Produkte"
        assert entry["size"] == len(content.encode("utf-8"))
        assert datetime.fromisoformat(entry["updated_at"])
        detail = client.get("/api/knowledge/fachwissen/produkte")
        assert detail.status_code == 200
        assert detail.json() == {"path": "fachwissen/produkte.md", "content": content}
        for name in ("Produkte", "produkte.md", "a_b", "unbekannt"):
            assert client.get(f"/api/knowledge/fachwissen/{name}").status_code == 404

        state = client.get("/api/knowledge/curator").json()
        assert state == {
            "time": "04:00",
            "enabled": True,
            "running": False,
            "last_run": None,
            "open_flags": 1,
        }
        updated = client.put("/api/knowledge/curator", json={"time": "05:30", "enabled": False})
        assert updated.status_code == 200
        assert updated.json()["time"] == "05:30"
        assert updated.json()["enabled"] is False
        assert client.put("/api/knowledge/curator", json={"time": "24:00"}).status_code == 422
        assert client.put("/api/knowledge/curator", json={"time": "5:30"}).status_code == 422
        assert client.get("/api/knowledge/curator").json()["time"] == "05:30"
        assert client.get("/api/knowledge/changes").json() == []


def test_curator_run_endpoint_starts_background_and_reports_conflict(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    model = scripted("Fertig.")
    app = create_app(settings, DummyEngine(), curator_model_factory=lambda *_: model)
    with TestClient(app) as client:
        store = app.state.store
        store.create_flag("kampagnen", kind="fehlt", topic="X", description="Y")
        started = client.post("/api/knowledge/curator/run")
        assert started.status_code == 202
        assert started.json() == {"status": "started"}

        state = wait_for_curator(client)
        last = state["last_run"]
        assert last["status"] == "ok"
        assert last["summary"] == "Fertig."
        assert last["error"] is None
        assert last["started_at"] and last["finished_at"]
        assert state["running"] is False
        assert len(model.prompts) == 1

        curator = app.state.curator
        curator.running = True
        try:
            conflict = client.post("/api/knowledge/curator/run")
        finally:
            curator.running = False
        assert conflict.status_code == 409
        assert conflict.json()["detail"] == "Der Curator läuft gerade."
