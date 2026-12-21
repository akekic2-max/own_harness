import time
from collections.abc import Iterator
from dataclasses import replace
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.config import Settings, load_settings
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from harness_api.routines import (
    BERLIN,
    CUSTOM_KIND,
    DREAMING_KIND,
    DREAMING_PROMPT,
    EMPTY_BUFFER_MESSAGE,
    HEARTBEAT_KIND,
    due_routines,
    ensure_default_routines,
)
from harness_api.store import Routine, Store
from tests.conftest import ScriptedModel, make_settings, scripted

BASE_ROUTINE = Routine(
    id="routine-1",
    agent_id="kampagnen",
    name="Test",
    kind="custom",
    prompt="Los.",
    time="12:00",
    enabled=True,
    chat_id=None,
    last_run_at=None,
    last_status=None,
    last_message=None,
    created_at="2026-12-01T00:00:00+00:00",
)


def at(day: int, hour: int, minute: int = 0, second: int = 0) -> datetime:
    return datetime(2026, 12, day, hour, minute, second, tzinfo=BERLIN)


@pytest.fixture
def model() -> ScriptedModel:
    return scripted()


@pytest.fixture
def app(settings: Settings, model: ScriptedModel) -> FastAPI:
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    return create_app(settings, engine)


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app) as test_client:
        yield test_client


def run_now(client: TestClient, routine: Routine) -> Routine:
    return client.portal.call(client.app.state.routines.run_routine, routine)


def wait_for_routine(client: TestClient, agent_id: str, routine_id: str) -> dict[str, object]:
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        routines = client.get(f"/api/agents/{agent_id}/routines").json()
        routine = next(item for item in routines if item["id"] == routine_id)
        if routine["last_run_at"] is not None and not routine["running"]:
            return routine
        time.sleep(0.02)
    raise AssertionError("Routine did not finish")


def test_due_routines_before_and_after_time() -> None:
    routine = BASE_ROUTINE
    assert due_routines([routine], at(19, 11, 59, 59)) == []
    assert due_routines([routine], at(19, 12, 0)) == [routine]
    assert due_routines([routine], at(19, 15)) == [routine]


def test_due_routines_disabled_is_never_due() -> None:
    routine = replace(BASE_ROUTINE, enabled=False)
    assert due_routines([routine], at(19, 23, 59)) == []


def test_due_routines_already_ran_today() -> None:
    routine = replace(BASE_ROUTINE, last_run_at=at(19, 1, 0).isoformat())
    assert due_routines([routine], at(19, 12, 30)) == []


def test_due_routines_yesterday_or_never_is_due_and_catches_up() -> None:
    yesterday = replace(BASE_ROUTINE, time="03:00", last_run_at=at(18, 23, 0).isoformat())
    never = replace(BASE_ROUTINE, time="03:00", last_run_at=None)
    assert due_routines([yesterday, never], at(19, 15)) == [yesterday, never]
    # A run that catches up later today counts for today.
    after_catch_up = replace(never, last_run_at=at(19, 15).isoformat())
    assert due_routines([after_catch_up], at(19, 23, 59)) == []
    # The next calendar day is due again at the scheduled time.
    assert due_routines([after_catch_up], at(20, 2, 59)) == []
    assert due_routines([after_catch_up], at(20, 3, 0)) == [after_catch_up]


def test_new_routine_waits_for_its_next_time_after_creation() -> None:
    created_evening = replace(BASE_ROUTINE, time="09:00", created_at=at(19, 21).isoformat())
    assert due_routines([created_evening], at(19, 21, 30)) == []
    assert due_routines([created_evening], at(20, 8, 59)) == []
    assert due_routines([created_evening], at(20, 9, 0)) == [created_evening]
    created_morning = replace(BASE_ROUTINE, time="09:00", created_at=at(19, 7).isoformat())
    assert due_routines([created_morning], at(19, 10)) == [created_morning]


def test_due_routines_uses_berlin_calendar_day() -> None:
    # 2026-12-18 23:30 UTC is already 2026-12-19 00:30 in Berlin.
    ran_today_utc = replace(BASE_ROUTINE, time="12:00", last_run_at="2026-12-18T23:30:00+00:00")
    assert due_routines([ran_today_utc], at(19, 12, 30)) == []
    # 2026-12-18 22:30 UTC is still 2026-12-18 23:30 in Berlin.
    ran_yesterday_utc = replace(BASE_ROUTINE, time="12:00", last_run_at="2026-12-18T22:30:00+00:00")
    assert due_routines([ran_yesterday_utc], at(19, 12, 30)) == [ran_yesterday_utc]


def test_ensure_default_routines_is_idempotent(tmp_path: Path) -> None:
    store = Store(tmp_path / "harness.sqlite")
    first = ensure_default_routines(store, "kampagnen", "03:00")
    second = ensure_default_routines(store, "kampagnen", "03:00")
    assert first.id == second.id
    routines = store.list_routines("kampagnen")
    assert len(routines) == 2
    assert [routine.kind for routine in routines] == [DREAMING_KIND, HEARTBEAT_KIND]
    assert routines[0] == first
    assert first.kind == DREAMING_KIND
    assert first.name == "Dreaming"
    assert first.time == "03:00"
    assert first.enabled is True
    assert first.prompt == DREAMING_PROMPT
    assert first.chat_id is None and first.last_run_at is None
    heartbeat = routines[1]
    assert heartbeat.name == "Heartbeat"
    assert heartbeat.time == "08:00"
    assert heartbeat.enabled is True
    assert heartbeat.prompt.startswith("Heartbeat (")
    other = ensure_default_routines(store, "visuals", "04:30")
    assert other.time == "04:30"
    assert len(store.list_routines("visuals")) == 2
    assert len(store.list_routines()) == 4


def test_default_routines_exist_at_startup_and_for_new_agents(
    client: TestClient, app: FastAPI
) -> None:
    runner = app.state.routines
    store = runner.store
    startup = store.list_routines()
    assert sorted(routine.agent_id for routine in startup) == [
        "kampagnen",
        "kampagnen",
        "konkurrenz",
        "konkurrenz",
        "visuals",
        "visuals",
    ]
    assert sorted({routine.kind for routine in startup}) == [DREAMING_KIND, HEARTBEAT_KIND]
    # The injected test engine must not auto-run the scheduler.
    assert all(routine.last_run_at is None for routine in startup)

    listed = client.get("/api/agents/kampagnen/routines")
    assert listed.status_code == 200
    routines = listed.json()
    assert len(routines) == 2
    assert routines[0]["kind"] == DREAMING_KIND
    assert routines[0]["name"] == "Dreaming"
    assert routines[0]["time"] == "03:00"
    assert routines[0]["prompt"] == DREAMING_PROMPT
    assert routines[0]["enabled"] is True
    assert routines[0]["running"] is False
    assert routines[1]["kind"] == HEARTBEAT_KIND
    assert routines[1]["name"] == "Heartbeat"
    assert routines[1]["time"] == "08:00"
    assert routines[1]["enabled"] is True
    assert len(store.list_routines("kampagnen")) == 2

    created = client.post(
        "/api/agents",
        json={
            "name": "Routinen-Bot",
            "tagline": "Testet Routinen",
            "color": "#112233",
            "instructions": "# Rolle\n\nTeste Routinen.",
        },
    )
    assert created.status_code == 201
    agent_id = created.json()["id"]
    new_routines = store.list_routines(agent_id)
    assert [(routine.kind, routine.name) for routine in new_routines] == [
        (DREAMING_KIND, "Dreaming"),
        (HEARTBEAT_KIND, "Heartbeat"),
    ]
    assert client.get(f"/api/agents/{agent_id}/routines").json()[0]["kind"] == DREAMING_KIND


def test_dreaming_skips_empty_buffer_without_model_call(
    client: TestClient, app: FastAPI, model: ScriptedModel, tmp_path: Path
) -> None:
    runner = app.state.routines
    dreaming = runner.store.list_routines("kampagnen")[0]
    buffer = tmp_path / "agents" / "kampagnen" / "memories" / "user" / "buffer.md"
    buffer.parent.mkdir(parents=True, exist_ok=True)
    buffer.write_text("# Memory Buffer\n\n\nZuletzt verdichtet: 2026-12-18\n\n", encoding="utf-8")

    result = run_now(client, dreaming)

    assert result.last_status == "skipped"
    assert result.last_message == EMPTY_BUFFER_MESSAGE
    assert result.last_run_at is not None
    assert result.chat_id is None
    assert model.prompts == []
    assert client.get("/api/agents/kampagnen/chats").json() == []


def test_dreaming_with_note_runs_turn_in_own_chat(
    client: TestClient, app: FastAPI, model: ScriptedModel, tmp_path: Path
) -> None:
    runner = app.state.routines
    dreaming = runner.store.list_routines("kampagnen")[0]
    buffer = tmp_path / "agents" / "kampagnen" / "memories" / "user" / "buffer.md"
    buffer.parent.mkdir(parents=True, exist_ok=True)
    buffer.write_text("# Memory Buffer\n\n- Person mag kurze Sätze.\n", encoding="utf-8")

    result = run_now(client, dreaming)

    assert result.last_status == "ok"
    assert result.last_message == "Fertig."
    assert result.last_run_at is not None
    assert result.chat_id is not None
    chat = runner.store.get_chat(result.chat_id)
    assert chat is not None and chat.title == "Routine: Dreaming"
    messages = client.get(f"/api/chats/{chat.id}/messages").json()
    assert [(item["role"], item["content"], item["error"]) for item in messages] == [
        ("user", DREAMING_PROMPT, None),
        ("assistant", "Fertig.", None),
    ]
    assert len(model.prompts) == 1
    assert DREAMING_PROMPT in str(model.prompts[0][-1].content)

    # Every run starts a fresh engine thread in the same chat.
    first_session = runner.store.get_chat(chat.id).session_id
    second = run_now(client, result)
    assert second.chat_id == chat.id
    second_chat = runner.store.get_chat(chat.id)
    assert second_chat.session_id != first_session
    assert second_chat.title == "Routine: Dreaming"
    assert len(client.get(f"/api/chats/{chat.id}/messages").json()) == 4
    assert len(model.prompts) == 2

    # A deleted routine chat is recreated on the next run.
    runner.store.delete_chat(chat.id)
    third = run_now(client, second)
    assert third.chat_id is not None and third.chat_id != chat.id
    recreated = runner.store.get_chat(third.chat_id)
    assert recreated is not None and recreated.title == "Routine: Dreaming"
    assert third.last_status == "ok"
    assert len(model.prompts) == 3


def test_engine_error_records_status_and_scheduler_keeps_running(
    client: TestClient, app: FastAPI, model: ScriptedModel
) -> None:
    class FlakyReplies:
        def __init__(self) -> None:
            self.calls = 0

        def __iter__(self) -> "FlakyReplies":
            return self

        def __next__(self) -> AIMessage:
            self.calls += 1
            if self.calls == 1:
                raise RuntimeError("boom")
            return AIMessage(content=f"Antwort {self.calls}")

    model.replies = FlakyReplies()
    runner = app.state.routines
    # Routines are created now, so they become due at their time on the next day.
    tomorrow_ten = (datetime.now(BERLIN) + timedelta(days=1)).replace(
        hour=10, minute=0, second=0, microsecond=0
    )
    runner.now = lambda: tomorrow_ten
    store = runner.store
    broken = store.create_routine(
        "kampagnen",
        name="A Fehler",
        kind=CUSTOM_KIND,
        prompt="Scheitere einmal.",
        time="09:00",
    )
    healthy = store.create_routine(
        "kampagnen",
        name="B Erfolg",
        kind=CUSTOM_KIND,
        prompt="Antworte.",
        time="09:30",
    )

    results = client.portal.call(runner.tick)

    by_name = {routine.name: routine for routine in results}
    assert by_name["Dreaming"].last_status == "skipped"
    assert by_name["A Fehler"].last_status == "error"
    assert "boom" in (by_name["A Fehler"].last_message or "")
    assert by_name["B Erfolg"].last_status == "ok"
    assert by_name["B Erfolg"].last_message == "Antwort 2"
    # The skipped Dreaming run and the failed run both made no/one model call.
    assert len(model.prompts) == 2

    # No retry on the same day, including after an error.
    assert client.portal.call(runner.tick) == []
    assert len(model.prompts) == 2
    assert store.get_routine(broken.id).last_status == "error"
    assert store.get_routine(healthy.id).last_status == "ok"

    # A routine whose agent vanished records an error instead of raising.
    orphan = store.create_routine(
        "gelöschter-agent", name="Waise", kind=CUSTOM_KIND, prompt="Los.", time="09:00"
    )
    orphan_result = client.portal.call(runner.run_routine, orphan)
    assert orphan_result.last_status == "error"
    assert orphan_result.last_message == "Agent nicht gefunden"
    assert orphan_result.last_run_at is not None


def test_routines_api_crud_validation_and_permissions(client: TestClient, app: FastAPI) -> None:
    base = "/api/agents/kampagnen/routines"
    listed = client.get(base)
    assert listed.status_code == 200
    routines = listed.json()
    assert len(routines) == 2
    dreaming = routines[0]
    assert set(dreaming) == {
        "id",
        "agent_id",
        "name",
        "kind",
        "prompt",
        "time",
        "enabled",
        "chat_id",
        "last_run_at",
        "last_status",
        "last_message",
        "running",
    }
    assert dreaming["agent_id"] == "kampagnen"
    assert dreaming["kind"] == DREAMING_KIND
    assert dreaming["prompt"] == DREAMING_PROMPT
    assert dreaming["chat_id"] is None
    assert dreaming["last_run_at"] is None
    assert dreaming["last_status"] is None
    assert dreaming["last_message"] is None
    assert client.get(base).json() == routines

    late = client.post(
        base, json={"name": "Abend", "prompt": "Abends zusammenfassen.", "time": "20:00"}
    )
    assert late.status_code == 201
    late_json = late.json()
    assert late_json["kind"] == CUSTOM_KIND
    assert late_json["enabled"] is True
    assert late_json["agent_id"] == "kampagnen"
    early = client.post(
        base,
        json={"name": "Früh", "prompt": "Morgens planen.", "time": "01:00", "enabled": False},
    )
    assert early.status_code == 201
    early_json = early.json()
    assert early_json["enabled"] is False
    ordered = client.get(base).json()
    assert [(item["kind"], item["time"]) for item in ordered] == [
        (DREAMING_KIND, "03:00"),
        (CUSTOM_KIND, "01:00"),
        (HEARTBEAT_KIND, "08:00"),
        (CUSTOM_KIND, "20:00"),
    ]

    invalid = [
        {"name": "", "prompt": "x", "time": "08:00"},
        {"name": "   ", "prompt": "x", "time": "08:00"},
        {"name": "x" * 61, "prompt": "x", "time": "08:00"},
        {"name": "x", "prompt": "", "time": "08:00"},
        {"name": "x", "prompt": "x" * 4001, "time": "08:00"},
        {"name": "x", "prompt": "x", "time": "24:00"},
        {"name": "x", "prompt": "x", "time": "8:00"},
        {"name": "x", "prompt": "x", "time": "08:60"},
        {"name": "x", "prompt": "x", "time": "08:00:00"},
    ]
    for payload in invalid:
        assert client.post(base, json=payload).status_code == 422

    patched = client.patch(
        f"{base}/{early_json['id']}",
        json={"name": "Frühstück", "prompt": "Neu.", "time": "07:15", "enabled": True},
    )
    assert patched.status_code == 200
    assert patched.json()["name"] == "Frühstück"
    assert patched.json()["prompt"] == "Neu."
    assert patched.json()["time"] == "07:15"
    assert patched.json()["enabled"] is True
    assert client.patch(f"{base}/{early_json['id']}", json={"time": "25:00"}).status_code == 422
    assert client.patch(f"{base}/nope", json={"name": "X"}).status_code == 404
    assert (
        client.patch(
            f"/api/agents/visuals/routines/{early_json['id']}", json={"name": "X"}
        ).status_code
        == 404
    )
    assert (
        client.patch(
            f"/api/agents/nope/routines/{early_json['id']}", json={"name": "X"}
        ).status_code
        == 404
    )

    assert client.patch(f"{base}/{dreaming['id']}", json={"name": "Anders"}).status_code == 422
    assert client.patch(f"{base}/{dreaming['id']}", json={"prompt": "Anders"}).status_code == 422
    changed = client.patch(f"{base}/{dreaming['id']}", json={"time": "02:30", "enabled": False})
    assert changed.status_code == 200
    assert changed.json()["time"] == "02:30"
    assert changed.json()["enabled"] is False
    assert changed.json()["name"] == "Dreaming"
    assert changed.json()["prompt"] == DREAMING_PROMPT

    refused = client.delete(f"{base}/{dreaming['id']}")
    assert refused.status_code == 403
    assert refused.json()["detail"] == "Die Dreaming-Routine kann nur deaktiviert werden."
    assert client.delete(f"/api/agents/visuals/routines/{early_json['id']}").status_code == 404
    assert client.delete(f"/api/agents/nope/routines/{early_json['id']}").status_code == 404

    store = app.state.routines.store
    chat = store.create_chat("kampagnen")
    store.rename_chat(chat.id, "Routine: Frühstück")
    store.set_routine_chat(early_json["id"], chat.id)
    assert client.delete(f"{base}/{early_json['id']}").status_code == 204
    assert all(item["id"] != early_json["id"] for item in client.get(base).json())
    assert store.get_routine(early_json["id"]) is None
    assert store.get_chat(chat.id) is not None
    assert any(item["id"] == chat.id for item in client.get("/api/agents/kampagnen/chats").json())
    assert client.delete(f"{base}/{early_json['id']}").status_code == 404


def test_run_endpoint_starts_background_turn_and_reports_conflicts(
    client: TestClient, app: FastAPI, model: ScriptedModel
) -> None:
    base = "/api/agents/kampagnen/routines"
    created = client.post(
        base, json={"name": "Morgenbrief", "prompt": "Fasse zusammen.", "time": "08:30"}
    )
    assert created.status_code == 201
    routine_id = created.json()["id"]

    started = client.post(f"{base}/{routine_id}/run")
    assert started.status_code == 202
    assert started.json() == {"status": "started"}

    finished = wait_for_routine(client, "kampagnen", routine_id)
    assert finished["last_status"] == "ok"
    assert finished["last_message"] == "Fertig."
    assert finished["last_run_at"] is not None
    assert finished["running"] is False
    chat_id = finished["chat_id"]
    assert chat_id is not None
    chats = client.get("/api/agents/kampagnen/chats").json()
    chat = next(item for item in chats if item["id"] == chat_id)
    assert chat["title"] == "Routine: Morgenbrief"
    messages = client.get(f"/api/chats/{chat_id}/messages").json()
    assert [(item["role"], item["content"]) for item in messages] == [
        ("user", "Fasse zusammen."),
        ("assistant", "Fertig."),
    ]
    assert len(model.prompts) == 1

    runner = app.state.routines
    runner.busy.add(chat_id)
    try:
        conflict = client.post(f"{base}/{routine_id}/run")
    finally:
        runner.busy.discard(chat_id)
    assert conflict.status_code == 409
    assert conflict.json()["detail"] == "Die Routine läuft gerade"

    assert runner.reserve(routine_id)
    try:
        running_conflict = client.post(f"{base}/{routine_id}/run")
    finally:
        runner.running.discard(routine_id)
    assert running_conflict.status_code == 409
    assert running_conflict.json()["detail"] == "Die Routine läuft gerade"

    assert client.post(f"{base}/nope/run").status_code == 404
    assert client.post(f"/api/agents/visuals/routines/{routine_id}/run").status_code == 404
    assert client.post(f"/api/agents/nope/routines/{routine_id}/run").status_code == 404


def test_deleting_agent_removes_its_routines(client: TestClient, app: FastAPI) -> None:
    created = client.post(
        "/api/agents",
        json={
            "name": "Kurzlebig",
            "tagline": "Wird gelöscht",
            "color": "#445566",
            "instructions": "# Rolle\n\nTeste.",
        },
    )
    assert created.status_code == 201
    agent_id = created.json()["id"]
    base = f"/api/agents/{agent_id}/routines"
    assert [item["kind"] for item in client.get(base).json()] == [DREAMING_KIND, HEARTBEAT_KIND]
    custom = client.post(base, json={"name": "Täglich", "prompt": "Los.", "time": "06:00"})
    assert custom.status_code == 201
    store = app.state.routines.store
    assert len(store.list_routines(agent_id)) == 3
    assert client.delete(f"/api/agents/{agent_id}").status_code == 204
    assert store.list_routines(agent_id) == []
    assert store.get_routine(custom.json()["id"]) is None
    assert client.get(base).status_code == 404


def test_routine_settings_from_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HARNESS_DREAMING_TIME", "04:15")
    monkeypatch.setenv("HARNESS_ROUTINES", "false")
    monkeypatch.setenv("HARNESS_ROUTINE_INTERVAL", "12.5")
    settings = load_settings()
    assert settings.dreaming_time == "04:15"
    assert settings.routines_enabled is False
    assert settings.routine_interval == 12.5

    monkeypatch.setenv("HARNESS_DREAMING_TIME", "99:99")
    monkeypatch.setenv("HARNESS_ROUTINES", "0")
    invalid = load_settings()
    assert invalid.dreaming_time == "03:00"
    assert invalid.routines_enabled is False

    monkeypatch.delenv("HARNESS_ROUTINES")
    monkeypatch.delenv("HARNESS_ROUTINE_INTERVAL")
    defaults = load_settings()
    assert defaults.routines_enabled is True
    assert defaults.routine_interval == 30.0

    custom = make_settings(Path("x"), dreaming_time="05:45", routines_enabled=False)
    assert custom.dreaming_time == "05:45"
    assert custom.routines_enabled is False
