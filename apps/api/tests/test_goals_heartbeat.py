import json
import sqlite3
from collections.abc import Iterator
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage, ToolMessage
from langgraph.checkpoint.memory import InMemorySaver

import harness_api.goals as goals_module
from harness_api.agent_builder import GOAL_ASSIST_ERROR, AgentBuilder
from harness_api.config import API_ROOT, Settings, load_settings
from harness_api.engine.deep_agents import ACTIVITY_LABELS, DeepAgentsEngine
from harness_api.goal_updates import (
    GOAL_UPDATE_TOOL_NAME,
    UPDATE_SAVED,
    build_goal_update_tool,
)
from harness_api.goals import write_goal
from harness_api.knowledge import write_rules
from harness_api.main import create_app
from harness_api.profiles import load_profiles
from harness_api.routines import (
    DREAMING_KIND,
    HEARTBEAT_DELETE_ERROR,
    HEARTBEAT_KIND,
    HEARTBEAT_NAME,
    NO_ACTIVE_GOALS_MESSAGE,
    ensure_default_routines,
    heartbeat_prompt,
)
from harness_api.store import GoalUpdateRecord, Routine, Store
from harness_api.workspace import prepare_workspace
from tests.conftest import ScriptedModel, make_settings, scripted

TEAM = load_profiles(API_ROOT / "team.toml", API_ROOT / "agents")
KAMPAGNEN = TEAM["kampagnen"]

ASSIST_DRAFT = {
    "title": "Messeauftritt vorbereiten",
    "desired_outcome": (
        "Bis zur Messe liegt ein vollständiger Standplan vor, der von der Marketingleitung "
        "freigegeben ist."
    ),
    "next_step": "Gesprächsleitfaden für den Stand entwerfen.",
}
GOAL_BODY = {
    "title": "Newsletter-Rhythmus",
    "desired_outcome": "Jeden Monat erscheint ein fertiger Newsletter.",
    "next_step": "Redaktionsplan entwerfen.",
}
UPDATED_GOAL = (
    "---\n"
    "status: active\n"
    "created: 2026-12-21\n"
    "updated: 2026-12-21\n"
    "---\n\n"
    "# Newsletter-Rhythmus\n\n"
    "## Desired outcome\n"
    "Jeden Monat erscheint ein fertiger Newsletter.\n\n"
    "## Current state\n"
    "Redaktionsplan liegt als Entwurf vor.\n\n"
    "## Next step\n"
    "Freigabe des Redaktionsplans durch die Person abwarten.\n"
)
NEW_AGENT = {
    "name": "Ziel-Bot",
    "tagline": "Testet Ziele",
    "color": "#2563eb",
    "instructions": "# Ziel-Bot\n\nDu arbeitest an Zielen.\n",
    "goals": [],
}


class DummyEngine:
    """Engine placeholder for tests that only run the curator."""

    async def run(self, request: Any) -> Any:
        """Fail when a chat turn is attempted."""
        raise AssertionError("chat engine must not run")


def replies(*texts: str) -> Iterator[AIMessage]:
    return iter(AIMessage(content=text) for text in texts)


def goal_reply(questions: list[str] | None = None, draft: dict[str, str] | None = None) -> str:
    return json.dumps({"questions": questions or [], "draft": draft}, ensure_ascii=False)


def make_client(
    settings: Settings,
    chat_model: ScriptedModel | None = None,
    builder_model: ScriptedModel | None = None,
) -> TestClient:
    chat = chat_model or scripted()
    builder_source = builder_model or scripted()
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: chat)
    builder = AgentBuilder(settings, model_factory=lambda *_: builder_source)
    return TestClient(create_app(settings, engine, builder=builder))


def heartbeat_for(store: Store, agent_id: str) -> Routine:
    return next(
        routine for routine in store.list_routines(agent_id) if routine.kind == HEARTBEAT_KIND
    )


def run_routine(client: TestClient, routine: Routine) -> Routine:
    return client.portal.call(client.app.state.routines.run_routine, routine)


def test_goal_assist_asks_when_details_are_missing(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    write_rules(settings.data_dir, "# Unternehmensregeln\n\n- Freigabe durch Marketingleitung.")
    builder_model = scripted(
        goal_reply(
            questions=["Bis wann muss der Stand stehen?", "Wer gibt den Plan frei?"],
        )
    )
    with make_client(settings, builder_model=builder_model) as client:
        client.put(
            "/api/agents/kampagnen/instructions",
            json={"content": "# Kampagnen-Agent\n\nDu planst Kampagnen.\n"},
        )
        response = client.post(
            "/api/agents/kampagnen/goals/assist",
            json={"title": "Messeauftritt", "desired_outcome": "", "answers": []},
        )

    assert response.status_code == 200
    assert response.json() == {
        "questions": ["Bis wann muss der Stand stehen?", "Wer gibt den Plan frei?"],
        "draft": None,
    }
    assert len(builder_model.prompts) == 1
    system_prompt = str(builder_model.prompts[0][0].content)
    assert "Bot Kampagnen-Agent" in system_prompt
    assert "Abschlusskriterien" in system_prompt
    assert "Rückfragen" in system_prompt
    assert "desired_outcome" in system_prompt and "next_step" in system_prompt
    user_prompt = str(builder_model.prompts[0][-1].content)
    assert "Du planst Kampagnen." in user_prompt
    assert "Freigabe durch Marketingleitung." in user_prompt
    assert "<title>Messeauftritt</title>" in user_prompt
    assert "(noch leer – aus dem Titel ableiten)" in user_prompt
    assert "(keine Rückfragen)" in user_prompt


def test_goal_assist_returns_draft_after_answers(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    builder_model = scripted(goal_reply(draft=ASSIST_DRAFT))
    answers = [
        {"question": "Bis wann?", "answer": "Bis zur Messe im Mai"},
        {"question": "Wer gibt frei?", "answer": ""},
    ]
    with make_client(settings, builder_model=builder_model) as client:
        response = client.post(
            "/api/agents/kampagnen/goals/assist",
            json={
                "title": "Messeauftritt",
                "desired_outcome": "Ein fertiger Messeauftritt.",
                "answers": answers,
            },
        )

    assert response.status_code == 200
    assert response.json() == {"questions": [], "draft": ASSIST_DRAFT}
    user_prompt = str(builder_model.prompts[0][-1].content)
    assert "Bis zur Messe im Mai" in user_prompt
    assert "(keine Angabe – triff eine Annahme)" in user_prompt


def test_goal_assist_retries_missing_draft_after_answers(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    builder_model = scripted(
        goal_reply(questions=["Noch eine Frage?"]),
        goal_reply(draft=ASSIST_DRAFT),
    )
    with make_client(settings, builder_model=builder_model) as client:
        response = client.post(
            "/api/agents/kampagnen/goals/assist",
            json={
                "title": "Messeauftritt",
                "desired_outcome": "",
                "answers": [{"question": "Bis wann?", "answer": "Im Mai"}],
            },
        )

    assert response.status_code == 200
    assert response.json() == {"questions": [], "draft": ASSIST_DRAFT}
    assert len(builder_model.prompts) == 2
    retry_prompt = str(builder_model.prompts[1][-1].content)
    assert "draft" in retry_prompt and "vollständigen Entwurf" in retry_prompt


def test_goal_assist_returns_502_after_invalid_replies(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    builder_model = scripted("kein JSON", goal_reply(questions=["Doch noch eine Frage?"]))
    with make_client(settings, builder_model=builder_model) as client:
        response = client.post(
            "/api/agents/kampagnen/goals/assist",
            json={
                "title": "Messeauftritt",
                "desired_outcome": "",
                "answers": [{"question": "Bis wann?", "answer": "Im Mai"}],
            },
        )

    assert response.status_code == 502
    assert response.json()["detail"] == GOAL_ASSIST_ERROR
    assert len(builder_model.prompts) == 2

    broken = scripted("kein JSON", "auch kein JSON")
    with make_client(settings, builder_model=broken) as client:
        failed = client.post(
            "/api/agents/kampagnen/goals/assist",
            json={"title": "Messeauftritt", "answers": []},
        )
    assert failed.status_code == 502
    assert failed.json()["detail"] == GOAL_ASSIST_ERROR


def test_goal_assist_404_and_request_validation(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    builder_model = scripted(goal_reply(draft=ASSIST_DRAFT))
    with make_client(settings, builder_model=builder_model) as client:
        assert client.post("/api/agents/nope/goals/assist", json={"title": "X"}).status_code == 404
        bad_bodies = [
            {"title": ""},
            {"title": "   "},
            {"title": "x" * 501},
            {"title": "Titel", "desired_outcome": "x" * 1001},
            {
                "title": "Titel",
                "answers": [{"question": f"Frage {i}?", "answer": "Ja"} for i in range(6)],
            },
        ]
        for body in bad_bodies:
            response = client.post("/api/agents/kampagnen/goals/assist", json=body)
            assert response.status_code == 422, body
    assert builder_model.prompts == []


def test_goal_assist_truncates_instructions_and_rules_to_6000_chars(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    write_rules(settings.data_dir, "B" * 7000)
    builder_model = scripted(goal_reply(draft=ASSIST_DRAFT))
    with make_client(settings, builder_model=builder_model) as client:
        client.put("/api/agents/kampagnen/instructions", json={"content": "A" * 7000})
        response = client.post(
            "/api/agents/kampagnen/goals/assist",
            json={"title": "Messeauftritt", "desired_outcome": ""},
        )
    assert response.status_code == 200
    prompt = str(builder_model.prompts[0][-1].content)
    assert "A" * 6000 in prompt and "A" * 6001 not in prompt
    assert "B" * 6000 in prompt and "B" * 6001 not in prompt


def test_heartbeat_routine_exists_per_bot_and_is_protected(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(goals_module, "today", lambda: "2026-12-21")
    settings = make_settings(tmp_path)
    model = scripted()
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    app = create_app(settings, engine)
    with TestClient(app) as client:
        store = app.state.routines.store
        for agent_id in ("kampagnen", "konkurrenz", "visuals"):
            kinds = [routine.kind for routine in store.list_routines(agent_id)]
            assert kinds == [DREAMING_KIND, HEARTBEAT_KIND]
            heartbeat = heartbeat_for(store, agent_id)
            assert heartbeat.name == HEARTBEAT_NAME
            assert heartbeat.time == "08:00"
            assert heartbeat.enabled is True
            assert heartbeat.prompt == heartbeat_prompt("2026-12-21")
            assert heartbeat.prompt.startswith(
                "Heartbeat (2026-12-21): Treibe deine aktiven Ziele voran."
            )
            assert heartbeat.prompt.endswith(
                "Schließe mit einer kurzen Zusammenfassung für die Person."
            )
        with pytest.raises(sqlite3.IntegrityError):
            store.create_routine(
                "kampagnen",
                name="Zweiter Heartbeat",
                kind=HEARTBEAT_KIND,
                prompt="Los.",
                time="09:00",
            )

        base = "/api/agents/kampagnen/routines"
        listed = client.get(base).json()
        heartbeat_json = next(item for item in listed if item["kind"] == HEARTBEAT_KIND)
        assert heartbeat_json["name"] == "Heartbeat"
        assert heartbeat_json["time"] == "08:00"
        assert heartbeat_json["enabled"] is True
        assert heartbeat_json["prompt"] == heartbeat_prompt("2026-12-21")
        routine_url = f"{base}/{heartbeat_json['id']}"
        assert client.patch(routine_url, json={"name": "Anders"}).status_code == 422
        assert client.patch(routine_url, json={"prompt": "Anders"}).status_code == 422
        changed = client.patch(routine_url, json={"time": "09:15", "enabled": False})
        assert changed.status_code == 200
        assert changed.json()["time"] == "09:15"
        assert changed.json()["enabled"] is False
        assert changed.json()["name"] == "Heartbeat"

        refused = client.delete(routine_url)
        assert refused.status_code == 403
        assert refused.json()["detail"] == HEARTBEAT_DELETE_ERROR
        assert HEARTBEAT_DELETE_ERROR == "Die Heartbeat-Routine kann nur deaktiviert werden."
        dreaming_json = next(item for item in listed if item["kind"] == DREAMING_KIND)
        dreaming_refused = client.delete(f"{base}/{dreaming_json['id']}")
        assert dreaming_refused.status_code == 403
        assert (
            dreaming_refused.json()["detail"] == "Die Dreaming-Routine kann nur deaktiviert werden."
        )

        created = client.post("/api/agents", json=NEW_AGENT)
        assert created.status_code == 201
        new_kinds = [
            item["kind"]
            for item in client.get(f"/api/agents/{created.json()['id']}/routines").json()
        ]
        assert new_kinds == [DREAMING_KIND, HEARTBEAT_KIND]


def test_heartbeat_time_setting_and_existing_database_migration(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("HARNESS_HEARTBEAT_TIME", "06:45")
    assert load_settings().heartbeat_time == "06:45"
    monkeypatch.setenv("HARNESS_HEARTBEAT_TIME", "99:99")
    assert load_settings().heartbeat_time == "08:00"
    monkeypatch.delenv("HARNESS_HEARTBEAT_TIME")
    assert load_settings().heartbeat_time == "08:00"
    assert make_settings(tmp_path).heartbeat_time == "08:00"

    store = Store(tmp_path / "harness.sqlite")
    dreaming = store.create_routine(
        "kampagnen",
        name="Dreaming",
        kind=DREAMING_KIND,
        prompt="Routine Dreaming",
        time="03:00",
    )
    same = ensure_default_routines(store, "kampagnen", "03:00", "06:45")
    assert same.id == dreaming.id
    routines = store.list_routines("kampagnen")
    assert [routine.kind for routine in routines] == [DREAMING_KIND, HEARTBEAT_KIND]
    assert routines[1].time == "06:45"
    ensure_default_routines(store, "kampagnen", "03:00", "06:45")
    assert len(store.list_routines("kampagnen")) == 2


def test_heartbeat_skips_without_active_goals_without_model_call(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    model = scripted()
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    app = create_app(settings, engine)
    with TestClient(app) as client:
        created = client.post("/api/agents/kampagnen/goals", json=GOAL_BODY)
        assert created.status_code == 201
        slug = created.json()["slug"]
        paused = client.patch(f"/api/agents/kampagnen/goals/{slug}", json={"status": "paused"})
        assert paused.status_code == 200

        store = app.state.routines.store
        result = run_routine(client, heartbeat_for(store, "kampagnen"))

        assert result.last_status == "skipped"
        assert result.last_message == NO_ACTIVE_GOALS_MESSAGE == "Keine aktiven Ziele."
        assert result.last_run_at is not None
        assert result.chat_id is None
        assert model.prompts == []
        assert client.get("/api/agents/kampagnen/chats").json() == []


def test_heartbeat_runs_with_fake_model_updating_goal_and_storing_update(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(goals_module, "today", lambda: "2026-12-21")
    settings = make_settings(tmp_path)
    model = ScriptedModel(
        replies=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "write_file",
                            "args": {
                                "file_path": "/memories/user/goals/newsletter-rhythmus.md",
                                "content": UPDATED_GOAL,
                            },
                            "id": "call-write",
                        }
                    ],
                ),
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "ziel_update",
                            "args": {
                                "ziel": "Newsletter-Rhythmus",
                                "getan": "Redaktionsplan als Entwurf erstellt.",
                                "stand": "Entwurf liegt in entwurf-redaktionsplan.md.",
                                "braucht_dich": "Freigabe des Redaktionsplans",
                            },
                            "id": "call-update",
                        }
                    ],
                ),
                AIMessage(
                    content="Newsletter-Rhythmus: Plan entworfen, wartet auf deine Freigabe."
                ),
            ]
        ),
        prompts=[],
    )
    import harness_api.engine.deep_agents as deep_agents_module

    real_create = deep_agents_module.create_deep_agent
    captured: list[dict[str, Any]] = []

    def spy(**kwargs: Any) -> Any:
        captured.append(kwargs)
        return real_create(**kwargs)

    monkeypatch.setattr(deep_agents_module, "create_deep_agent", spy)
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    app = create_app(settings, engine)
    with TestClient(app) as client:
        created = client.post("/api/agents/kampagnen/goals", json=GOAL_BODY)
        assert created.status_code == 201
        store = app.state.routines.store
        result = run_routine(client, heartbeat_for(store, "kampagnen"))

        assert result.last_status == "ok"
        assert result.last_message == (
            "Newsletter-Rhythmus: Plan entworfen, wartet auf deine Freigabe."
        )
        assert result.last_run_at is not None
        chat = store.get_chat(result.chat_id or "")
        assert chat is not None and chat.title == "Routine: Heartbeat"
        messages = client.get(f"/api/chats/{chat.id}/messages").json()
        assert messages[0]["content"] == heartbeat_prompt("2026-12-21")
        goal_path = (
            tmp_path
            / "agents"
            / "kampagnen"
            / "memories"
            / "user"
            / "goals"
            / "newsletter-rhythmus.md"
        )
        assert goal_path.read_text(encoding="utf-8") == UPDATED_GOAL

        updates = store.list_goal_updates("kampagnen", "newsletter-rhythmus")
        assert len(updates) == 1
        update = updates[0]
        assert update.title == "Newsletter-Rhythmus"
        assert update.done == "Redaktionsplan als Entwurf erstellt."
        assert update.state == "Entwurf liegt in entwurf-redaktionsplan.md."
        assert update.needs_user == "Freigabe des Redaktionsplans"
        assert update.source == "heartbeat"
        assert update.routine_run_at is not None
        assert datetime.fromisoformat(update.created_at)

        history = client.get("/api/agents/kampagnen/goals/newsletter-rhythmus/updates").json()
        assert history == [
            {
                "id": update.id,
                "created_at": update.created_at,
                "done": update.done,
                "state": update.state,
                "needs_user": update.needs_user,
                "answer": None,
                "source": "heartbeat",
            }
        ]

    tools = {getattr(tool, "name", "") for tool in captured[-1]["tools"]}
    assert GOAL_UPDATE_TOOL_NAME in tools
    assert "wissen_melden" in tools
    tool_results = [str(m.content) for m in model.prompts[-1] if isinstance(m, ToolMessage)]
    assert UPDATE_SAVED in tool_results


def test_heartbeat_continues_thread_while_dreaming_stays_fresh(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    model = scripted("Heartbeat eins.", "Heartbeat zwei.")
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    app = create_app(settings, engine)
    with TestClient(app) as client:
        created = client.post("/api/agents/kampagnen/goals", json=GOAL_BODY)
        assert created.status_code == 201
        store = app.state.routines.store
        heartbeat = heartbeat_for(store, "kampagnen")

        first = run_routine(client, heartbeat)
        first_chat = store.get_chat(first.chat_id or "")
        assert first.last_status == "ok"
        assert first_chat is not None
        assert first_chat.title == "Routine: Heartbeat"
        assert first_chat.started is True
        first_thread = first_chat.thread_id

        second = run_routine(client, first)
        second_chat = store.get_chat(second.chat_id or "")
        assert second.last_status == "ok"
        assert second_chat is not None
        assert second_chat.id == first_chat.id
        assert second_chat.thread_id == first_thread
        assert second_chat.started is True
        messages = client.get(f"/api/chats/{first_chat.id}/messages").json()
        assert [item["role"] for item in messages] == [
            "user",
            "assistant",
            "user",
            "assistant",
        ]
        assert len(model.prompts) == 2

        buffer = tmp_path / "agents" / "kampagnen" / "memories" / "user" / "buffer.md"
        buffer.write_text("# Memory Buffer\n\n- Person mag kurze Sätze.\n", encoding="utf-8")
        dreaming = next(
            routine for routine in store.list_routines("kampagnen") if routine.kind == DREAMING_KIND
        )
        dreamed = run_routine(client, dreaming)
        dream_chat = store.get_chat(dreamed.chat_id or "")
        assert dreamed.last_status == "ok"
        assert dream_chat is not None
        assert dream_chat.title == "Routine: Dreaming"
        assert dream_chat.id != first_chat.id
        dream_thread = dream_chat.thread_id

        again = run_routine(client, dreamed)
        fresh_chat = store.get_chat(again.chat_id or "")
        assert fresh_chat is not None
        assert fresh_chat.id == dream_chat.id
        assert fresh_chat.thread_id != dream_thread
        assert len(client.get(f"/api/chats/{dream_chat.id}/messages").json()) == 4


def test_ziel_update_tool_stores_updates_and_rejects_invalid_input(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    store = Store(tmp_path / "harness.sqlite")
    workspace = prepare_workspace(settings.data_dir, KAMPAGNEN)
    goal = write_goal(
        workspace,
        "Newsletter-Rhythmus",
        "Jeden Monat erscheint ein fertiger Newsletter.",
        "Redaktionsplan entwerfen.",
    )
    tool = build_goal_update_tool("kampagnen", store, workspace)

    assert tool.name == GOAL_UPDATE_TOOL_NAME == "ziel_update"
    assert ACTIVITY_LABELS["ziel_update"] == "Meldet Fortschritt zu einem Ziel"
    assert "Ziel" in tool.description

    unknown = tool.invoke({"ziel": "Gibt es nicht", "getan": "x", "stand": "y"})
    assert unknown.startswith("Update nicht gespeichert:")
    assert "Unbekanntes Ziel" in unknown
    invalid_cases = [
        {"ziel": "   ", "getan": "x", "stand": "y"},
        {"ziel": goal.slug, "getan": "   ", "stand": "y"},
        {"ziel": goal.slug, "getan": "x" * 2001, "stand": "y"},
        {"ziel": goal.slug, "getan": "x", "stand": ""},
        {"ziel": goal.slug, "getan": "x", "stand": "y" * 2001},
        {"ziel": goal.slug, "getan": "x", "stand": "y", "braucht_dich": "z" * 1001},
    ]
    for payload in invalid_cases:
        result = tool.invoke(payload)
        assert result.startswith("Update nicht gespeichert:"), payload
    assert store.list_goal_updates("kampagnen", goal.slug) == []

    saved_slug = tool.invoke(
        {
            "ziel": goal.slug,
            "getan": "  Entwurf erstellt.  ",
            "stand": "  Entwurf liegt vor.  ",
            "braucht_dich": "  Freigabe.  ",
        }
    )
    assert saved_slug == UPDATE_SAVED == "Update gespeichert."
    saved_title = tool.invoke(
        {
            "ziel": "  newsletter-rhythmus  ",
            "getan": "Kurzfassung geschrieben.",
            "stand": "Kurzfassung liegt vor.",
            "braucht_dich": "   ",
        }
    )
    assert saved_title == UPDATE_SAVED

    updates = store.list_goal_updates("kampagnen", goal.slug)
    assert len(updates) == 2
    newest, oldest = updates
    assert isinstance(oldest, GoalUpdateRecord)
    assert oldest.done == "Entwurf erstellt."
    assert oldest.state == "Entwurf liegt vor."
    assert oldest.needs_user == "Freigabe."
    assert oldest.title == "Newsletter-Rhythmus"
    assert oldest.source == "heartbeat"
    assert oldest.routine_run_at is not None
    assert newest.done == "Kurzfassung geschrieben."
    assert newest.needs_user is None


def test_goal_update_tool_is_only_offered_in_heartbeat_turns(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import harness_api.engine.deep_agents as deep_agents_module

    real_create = deep_agents_module.create_deep_agent
    captured: list[dict[str, Any]] = []

    def spy(**kwargs: Any) -> Any:
        captured.append(kwargs)
        return real_create(**kwargs)

    monkeypatch.setattr(deep_agents_module, "create_deep_agent", spy)
    settings = make_settings(tmp_path)
    model = scripted(
        "Chat fertig.",
        "Gruppe fertig.",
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
        "Blau und Weiß.",
        "Ich habe nachgefragt.",
    )
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    app = create_app(settings, engine)
    with TestClient(app) as client:
        chat = client.post("/api/agents/kampagnen/chats").json()
        assert (
            client.post(f"/api/chats/{chat['id']}/messages", json={"content": "Hallo"}).status_code
            == 200
        )
        chat_tools = {tool.name for tool in captured[-1]["tools"]}
        assert "ziel_update" not in chat_tools and "wissen_melden" in chat_tools

        group = client.post(
            "/api/groups",
            json={"title": "Team", "agent_ids": ["kampagnen", "visuals"]},
        ).json()
        assert (
            client.post(
                f"/api/groups/{group['id']}/messages",
                json={"content": "@Kampagnen-Agent Hallo"},
            ).status_code
            == 200
        )
        group_tools = {tool.name for tool in captured[-1]["tools"]}
        assert "ziel_update" not in group_tools

        before_consult = len(captured)
        assert (
            client.post(
                f"/api/chats/{chat['id']}/messages", json={"content": "Welche Farben?"}
            ).status_code
            == 200
        )
        consult_builds = captured[before_consult:]
        assert len(consult_builds) >= 2
        for build in consult_builds:
            assert "ziel_update" not in {tool.name for tool in build["tools"]}

        created = client.post("/api/agents/kampagnen/goals", json=GOAL_BODY)
        assert created.status_code == 201
        heartbeat = heartbeat_for(app.state.routines.store, "kampagnen")
        assert run_routine(client, heartbeat).last_status == "ok"
        heartbeat_tools = {tool.name for tool in captured[-1]["tools"]}
        assert "ziel_update" in heartbeat_tools


def test_curator_has_no_goal_update_tool(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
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

    tools = {tool.name for tool in captured[0]["tools"]}
    assert "ziel_update" not in tools
    assert tools == {"meldung_abschliessen"}


def test_goal_dashboard_lists_all_goals_sorted_with_waiting(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    settings = make_settings(tmp_path)
    app = create_app(settings, DummyEngine())
    with TestClient(app) as client:
        store = app.state.store

        def set_day(day: str) -> None:
            monkeypatch.setattr(goals_module, "today", lambda: day)

        set_day("2026-11-30")
        waiting_old = client.post(
            "/api/agents/konkurrenz/goals",
            json={
                "title": "Wartet alt",
                "desired_outcome": "Erstes Ziel erreicht.",
                "next_step": "Auf Antwort warten.",
            },
        ).json()
        store.create_goal_update(
            "konkurrenz",
            slug=waiting_old["slug"],
            title=waiting_old["title"],
            done="Recherche abgeschlossen.",
            state="Wartet auf Freigabe.",
            needs_user="Wer gibt frei?",
            created_at="2026-11-30T10:00:00+00:00",
        )
        set_day("2026-12-01")
        waiting_new = client.post(
            "/api/agents/kampagnen/goals",
            json={
                "title": "Wartet auf Freigabe",
                "desired_outcome": "Plan ist freigegeben.",
                "next_step": "Freigabe abwarten.",
            },
        ).json()
        store.create_goal_update(
            "kampagnen",
            slug=waiting_new["slug"],
            title=waiting_new["title"],
            done="Entwurf erstellt.",
            state="Entwurf liegt vor.",
            needs_user="Bitte prüfen.",
            created_at="2026-12-01T10:00:00+00:00",
        )
        set_day("2026-12-02")
        abandoned = client.post(
            "/api/agents/visuals/goals",
            json={
                "title": "Aufgegeben",
                "desired_outcome": "Nicht mehr nötig.",
                "next_step": "Nichts.",
            },
        ).json()
        assert (
            client.patch(
                f"/api/agents/visuals/goals/{abandoned['slug']}",
                json={"status": "abandoned"},
            ).status_code
            == 200
        )
        set_day("2026-12-03")
        paused = client.post(
            "/api/agents/visuals/goals",
            json={
                "title": "Pausiert mit Frage",
                "desired_outcome": "Später fertig.",
                "next_step": "Warten.",
            },
        ).json()
        assert (
            client.patch(
                f"/api/agents/visuals/goals/{paused['slug']}", json={"status": "paused"}
            ).status_code
            == 200
        )
        store.create_goal_update(
            "visuals",
            slug=paused["slug"],
            title=paused["title"],
            done="Nichts getan.",
            state="Pausiert.",
            needs_user="Entscheidung offen.",
            created_at="2026-12-03T10:00:00+00:00",
        )
        set_day("2026-12-04")
        completed = client.post(
            "/api/agents/konkurrenz/goals",
            json={
                "title": "Erledigt",
                "desired_outcome": "Fertig.",
                "next_step": "Abschließen.",
            },
        ).json()
        assert (
            client.patch(
                f"/api/agents/konkurrenz/goals/{completed['slug']}",
                json={"status": "completed"},
            ).status_code
            == 200
        )
        set_day("2026-12-05")
        active = client.post(
            "/api/agents/kampagnen/goals",
            json={
                "title": "Aktiv neu",
                "desired_outcome": "Neu erreicht.",
                "next_step": "Anfangen.",
            },
        ).json()

        listed = client.get("/api/goals")
        assert listed.status_code == 200
        entries = listed.json()
        assert [entry["slug"] for entry in entries] == [
            waiting_new["slug"],
            waiting_old["slug"],
            active["slug"],
            paused["slug"],
            completed["slug"],
            abandoned["slug"],
        ]
        expected_keys = {
            "agent_id",
            "agent_name",
            "slug",
            "title",
            "status",
            "created",
            "updated",
            "desired_outcome",
            "current_state",
            "next_step",
            "waiting",
            "last_update",
            "notes",
            "open_notes",
            "result_files",
            "working",
            "run_error",
        }
        assert all(set(entry) == expected_keys for entry in entries)
        by_slug = {entry["slug"]: entry for entry in entries}
        assert by_slug[waiting_new["slug"]]["waiting"] is True
        assert by_slug[waiting_new["slug"]]["agent_id"] == "kampagnen"
        assert by_slug[waiting_new["slug"]]["agent_name"] == "Kampagnen-Agent"
        assert by_slug[waiting_new["slug"]]["status"] == "active"
        assert by_slug[waiting_new["slug"]]["last_update"] == {
            "id": by_slug[waiting_new["slug"]]["last_update"]["id"],
            "created_at": "2026-12-01T10:00:00+00:00",
            "done": "Entwurf erstellt.",
            "state": "Entwurf liegt vor.",
            "needs_user": "Bitte prüfen.",
            "answer": None,
            "source": "heartbeat",
        }
        assert set(by_slug[waiting_new["slug"]]["last_update"]) == {
            "id",
            "created_at",
            "done",
            "state",
            "needs_user",
            "answer",
            "source",
        }
        assert by_slug[waiting_old["slug"]]["waiting"] is True
        assert by_slug[active["slug"]]["waiting"] is False
        assert by_slug[active["slug"]]["last_update"] is None
        assert by_slug[paused["slug"]]["waiting"] is False
        assert by_slug[paused["slug"]]["last_update"]["needs_user"] == "Entscheidung offen."
        assert by_slug[completed["slug"]]["waiting"] is False
        assert by_slug[abandoned["slug"]]["waiting"] is False

        kampagnen_goals = client.get("/api/agents/kampagnen/goals").json()
        kampagnen_by_slug = {entry["slug"]: entry for entry in kampagnen_goals}
        assert kampagnen_by_slug[waiting_new["slug"]]["waiting"] is True
        assert kampagnen_by_slug[waiting_new["slug"]]["last_update"]["done"] == (
            "Entwurf erstellt."
        )
        assert kampagnen_by_slug[active["slug"]]["waiting"] is False
        assert kampagnen_by_slug[active["slug"]]["last_update"] is None


def test_goal_updates_history_and_404s(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    app = create_app(settings, DummyEngine())
    with TestClient(app) as client:
        created = client.post("/api/agents/kampagnen/goals", json=GOAL_BODY)
        assert created.status_code == 201
        slug = created.json()["slug"]
        store = app.state.store

        history_url = f"/api/agents/kampagnen/goals/{slug}/updates"
        empty = client.get(history_url)
        assert empty.status_code == 200 and empty.json() == []

        store.create_goal_update(
            "kampagnen",
            slug=slug,
            title="Newsletter-Rhythmus",
            done="Erster Schritt.",
            state="Begonnen.",
            created_at="2026-12-01T09:00:00+00:00",
        )
        store.create_goal_update(
            "kampagnen",
            slug=slug,
            title="Newsletter-Rhythmus",
            done="Zweiter Schritt.",
            state="Fast fertig.",
            needs_user="Freigabe.",
            source="heartbeat",
            created_at="2026-12-02T09:00:00+00:00",
        )
        store.create_goal_update(
            "kampagnen",
            slug=slug,
            title="Newsletter-Rhythmus",
            done="Dritter Schritt.",
            state="Fertig.",
            source="chat",
            created_at="2026-12-03T09:00:00+00:00",
        )
        response = client.get(history_url)
        assert response.status_code == 200
        history = response.json()
        assert [item["done"] for item in history] == [
            "Dritter Schritt.",
            "Zweiter Schritt.",
            "Erster Schritt.",
        ]
        assert set(history[0]) == {
            "id",
            "created_at",
            "done",
            "state",
            "needs_user",
            "answer",
            "source",
        }
        assert history[0]["needs_user"] is None
        assert history[0]["source"] == "chat"
        assert history[1]["needs_user"] == "Freigabe."
        assert history[1]["created_at"] == "2026-12-02T09:00:00+00:00"
        assert history[2]["created_at"] == "2026-12-01T09:00:00+00:00"

        assert client.get("/api/agents/nope/goals/x/updates").status_code == 404
        assert client.get("/api/agents/kampagnen/goals/unbekannt/updates").status_code == 404
        assert client.get("/api/agents/kampagnen/goals/..%2Fx/updates").status_code == 404


def test_delete_agent_removes_goal_updates(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    app = create_app(settings, DummyEngine())
    with TestClient(app) as client:
        created = client.post("/api/agents", json=NEW_AGENT)
        assert created.status_code == 201
        agent_id = created.json()["id"]
        goal = client.post(f"/api/agents/{agent_id}/goals", json=GOAL_BODY)
        assert goal.status_code == 201
        slug = goal.json()["slug"]
        store = app.state.store
        store.create_goal_update(
            agent_id,
            slug=slug,
            title="Newsletter-Rhythmus",
            done="Getan.",
            state="Stand.",
        )
        assert len(store.list_goal_updates(agent_id, slug)) == 1

        deleted = client.delete(f"/api/agents/{agent_id}")
        assert deleted.status_code == 204
        assert store.list_goal_updates(agent_id, slug) == []
        assert (agent_id, slug) not in store.latest_goal_updates()


def test_goal_dates_with_notes_are_normalized(tmp_path: Path) -> None:
    from harness_api.goals import goals_dir, list_goals, normalize_goal_files

    folder = goals_dir(tmp_path)
    folder.mkdir(parents=True)
    path = folder / "ziel.md"
    path.write_text(
        "---\nstatus: active\ncreated: 2026-12-21\n"
        "updated: 2026-12-22 (Entwurf erstellt)\n---\n\n"
        "# Ziel\n\n## Desired outcome\nFertig.\n\n"
        "## Current state\nHalb.\n\n## Next step\nWeiter.\n",
        encoding="utf-8",
    )

    assert list_goals(tmp_path)[0].updated == "2026-12-22"
    normalize_goal_files(tmp_path)

    text = path.read_text(encoding="utf-8")
    assert "updated: 2026-12-22\n" in text
    assert "Entwurf erstellt" not in text
    assert "## Current state\nHalb." in text
