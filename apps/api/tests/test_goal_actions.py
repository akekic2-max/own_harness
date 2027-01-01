"""Answering a goal's question, working on one goal now, and links to finished files."""

import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.goal_runs import APPROVAL_FIRST_MESSAGE
from harness_api.heartbeat import HEARTBEAT_KIND
from harness_api.main import create_app
from harness_api.store import Store
from tests.conftest import ScriptedModel, make_settings, scripted

GOALS = "/api/agents/kampagnen/goals"


def report(goal: str, **values: str) -> AIMessage:
    args = {"ziel": goal, "getan": "Beiträge geplant.", "stand": "Plan fertig.", **values}
    return AIMessage(content="", tool_calls=[{"name": "ziel_update", "args": args, "id": "call"}])


def make_client(tmp_path: Path, model: ScriptedModel) -> TestClient:
    settings = make_settings(tmp_path)
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    return TestClient(create_app(settings, engine))


def store_of(client: TestClient) -> Store:
    app: Any = client.app
    return app.state.store


def add_goal(client: TestClient, title: str) -> str:
    body = {"title": title, "desired_outcome": "Fertig.", "next_step": "Anfangen."}
    return client.post(GOALS, json=body).json()["slug"]


def ask(client: TestClient, slug: str, question: str = "- Welches Budget?") -> None:
    store_of(client).create_goal_update(
        "kampagnen",
        slug=slug,
        title=slug,
        done="Plan erstellt.",
        state="Budget fehlt.",
        needs_user=question,
    )


def goal(client: TestClient, slug: str) -> dict[str, Any]:
    return next(item for item in client.get("/api/goals").json() if item["slug"] == slug)


def wait_until_done(client: TestClient, slug: str) -> dict[str, Any]:
    deadline = time.monotonic() + 10
    while (entry := goal(client, slug))["working"]:
        assert time.monotonic() < deadline, "goal run did not finish"
        time.sleep(0.05)
    return entry


def last_prompt(model: ScriptedModel) -> str:
    """Return the task the bot received in its first model call."""
    return str(model.prompts[0][-1].content)


def test_answer_reaches_the_bot_at_once_and_ends_the_waiting(tmp_path: Path) -> None:
    model = scripted(report("messe", getan="Budget eingeplant."), "Fertig.")
    with make_client(tmp_path, model) as client:
        slug = add_goal(client, "Messe")
        other = add_goal(client, "Newsletter")
        ask(client, slug)
        assert goal(client, slug)["waiting"] is True

        response = client.post(f"{GOALS}/{slug}/answer", json={"answer": "5.000 Euro"})

        assert response.status_code == 202
        entry = wait_until_done(client, slug)
        assert entry["waiting"] is False
        assert entry["run_error"] is None
        assert entry["last_update"]["done"] == "Budget eingeplant."
        prompt = last_prompt(model)
        assert "Welches Budget?" in prompt and "5.000 Euro" in prompt
        assert "nur das Ziel „Messe“" in prompt
        assert goal(client, other)["last_update"] is None


# Der Lauf wird genau dann fertig, wenn die Seite die Berichte gerade gelesen hat. Sie darf dann
# nicht „fertig“ mit dem alten Bericht zeigen, sonst fragt die Oberfläche nicht mehr nach.
@pytest.mark.parametrize("url", ["/api/goals", GOALS])
def test_run_ending_while_the_page_loads_still_counts_as_working(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, url: str
) -> None:
    with make_client(tmp_path, scripted("Fertig.")) as client:
        slug = add_goal(client, "Messe")
        app: Any = client.app
        active = app.state.goal_runs.active
        active.add(("kampagnen", slug))
        read_reports = Store.latest_goal_updates

        def run_ends_after_reading(store: Store) -> Any:
            reports = read_reports(store)
            active.clear()
            return reports

        monkeypatch.setattr(Store, "latest_goal_updates", run_ends_after_reading)

        [shown] = client.get(url).json()

        assert shown["working"] is True
        assert shown["team"][0]["state"] == "working"


def test_goal_run_leaves_the_daily_run_untouched(tmp_path: Path) -> None:
    model = scripted(report("messe"), "Fertig.")
    with make_client(tmp_path, model) as client:
        slug = add_goal(client, "Messe")
        assert client.post(f"{GOALS}/{slug}/run").status_code == 202
        assert wait_until_done(client, slug)["last_update"]["done"] == "Beiträge geplant."
        heartbeat = next(
            item
            for item in client.get("/api/agents/kampagnen/routines").json()
            if item["kind"] == HEARTBEAT_KIND
        )
        assert heartbeat["last_run_at"] is None


def test_unprocessed_answer_is_kept_for_the_next_run(tmp_path: Path) -> None:
    # The first run ends without a report, so the bot has not used the answer yet.
    model = scripted("Abgebrochen.", report("messe"), "Fertig.")
    with make_client(tmp_path, model) as client:
        slug = add_goal(client, "Messe")
        ask(client, slug)
        client.post(f"{GOALS}/{slug}/answer", json={"answer": "5.000 Euro"})
        assert wait_until_done(client, slug)["waiting"] is False

        app: Any = client.app
        heartbeat = next(
            item
            for item in store_of(client).list_routines("kampagnen")
            if item.kind == HEARTBEAT_KIND
        )
        assert client.portal is not None
        client.portal.call(app.state.routines.run_routine, heartbeat)

        assert "5.000 Euro" in str(model.prompts[1][-1].content)
        assert goal(client, slug)["last_update"]["done"] == "Beiträge geplant."


def test_failed_run_is_shown_at_the_goal(tmp_path: Path) -> None:
    def broken(*_: object) -> ScriptedModel:
        raise RuntimeError("Modell nicht erreichbar")

    settings = make_settings(tmp_path)
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=broken)
    with TestClient(create_app(settings, engine)) as client:
        slug = add_goal(client, "Messe")
        client.post(f"{GOALS}/{slug}/run")
        assert wait_until_done(client, slug)["run_error"]


def test_goal_run_does_not_discard_an_open_approval(tmp_path: Path) -> None:
    model = scripted()
    with make_client(tmp_path, model) as client:
        slug = add_goal(client, "Messe")
        store = store_of(client)
        heartbeat = next(
            item for item in store.list_routines("kampagnen") if item.kind == HEARTBEAT_KIND
        )
        chat = store.create_chat("kampagnen")
        store.set_routine_chat(heartbeat.id, chat.id)
        card = {
            "id": "karte",
            "tool": "mail_send",
            "app_key": "mail",
            "app": "Mail",
            "action": "send",
            "args": {},
            "status": "pending",
        }
        store.add_message(chat.id, "assistant", "", approvals=[card])

        client.post(f"{GOALS}/{slug}/run")

        assert wait_until_done(client, slug)["run_error"] == APPROVAL_FIRST_MESSAGE
        assert [item["id"] for item in store.pending_approvals()] == ["karte"]
        assert model.prompts == []


def test_answer_and_run_reject_goals_that_do_not_fit(tmp_path: Path) -> None:
    with make_client(tmp_path, scripted()) as client:
        slug = add_goal(client, "Messe")
        assert client.post(f"{GOALS}/nope/run").status_code == 404
        assert client.post(f"{GOALS}/nope/answer", json={"answer": "Ja"}).status_code == 404
        # Nothing was asked.
        assert client.post(f"{GOALS}/{slug}/answer", json={"answer": "Ja"}).status_code == 409
        ask(client, slug)
        assert client.post(f"{GOALS}/{slug}/answer", json={"answer": "  "}).status_code == 422
        client.patch(f"/api/goals/{slug}", json={"status": "paused"})
        assert client.post(f"{GOALS}/{slug}/run").status_code == 409
        assert client.post(f"{GOALS}/{slug}/answer", json={"answer": "Ja"}).status_code == 409


def test_goal_links_only_existing_visible_files(tmp_path: Path) -> None:
    with make_client(tmp_path, scripted()) as client:
        slug = add_goal(client, "Messe")
        workspace = tmp_path / "agents" / "kampagnen"
        (workspace / "entwuerfe").mkdir(parents=True)
        (workspace / "entwuerfe" / "plan-märz.md").write_text("# Plan", encoding="utf-8")
        store_of(client).create_goal_update(
            "kampagnen",
            slug=slug,
            title="Messe",
            done=(
                "Plan liegt in `/entwuerfe/plan-märz.md`. Auch /entwuerfe/plan-märz.md, "
                "/entwuerfe/fehlt.md, /memories/user/AGENTS.md und /entwuerfe/../../../x.md."
            ),
            state="Fertig.",
        )
        assert goal(client, slug)["result_files"] == ["entwuerfe/plan-märz.md"]


def test_deleting_a_goal_removes_its_notes_but_keeps_finished_files(tmp_path: Path) -> None:
    with make_client(tmp_path, scripted()) as client:
        slug = add_goal(client, "Messe")
        other = add_goal(client, "Newsletter")
        ask(client, slug)
        workspace = tmp_path / "agents" / "kampagnen"
        buffers = workspace / "memories" / "user" / "projects"
        buffers.mkdir(parents=True, exist_ok=True)
        for name in (slug, other):
            (buffers / f"{name}.md").write_text("# Projekt\n\n- Notiz\n", encoding="utf-8")
        draft = workspace / "entwuerfe" / "plan.md"
        draft.parent.mkdir(exist_ok=True)
        draft.write_text("# Plan", encoding="utf-8")

        assert client.delete(f"/api/goals/{slug}").status_code == 204

        assert [item["slug"] for item in client.get("/api/goals").json()] == [other]
        assert [path.stem for path in buffers.glob("*.md")] == [other]
        assert draft.is_file()
        assert client.delete(f"/api/goals/{slug}").status_code == 404
        # Ein neues Ziel mit gleichem Namen beginnt ohne die alte Frage.
        assert add_goal(client, "Messe") == slug
        assert goal(client, slug)["last_update"] is None


def test_goal_cannot_be_deleted_while_the_bot_works_on_goals(tmp_path: Path) -> None:
    with make_client(tmp_path, scripted()) as client:
        slug = add_goal(client, "Messe")
        app: Any = client.app
        runner = app.state.routines
        goal_runs = app.state.goal_runs
        goal_runs.active.add(("kampagnen", slug))
        assert client.delete(f"/api/goals/{slug}").status_code == 409
        goal_runs.active.clear()

        for routine in store_of(client).list_routines("kampagnen"):
            runner.running.add(routine.id)
            assert client.delete(f"/api/goals/{slug}").status_code == 409, routine.kind
            runner.running.clear()

        assert client.delete(f"/api/goals/{slug}").status_code == 204


def test_delete_goal_never_leaves_the_goal_folder(tmp_path: Path) -> None:
    with make_client(tmp_path, scripted()) as client:
        add_goal(client, "Messe")
        assert client.delete("/api/goals/..%2Fmesse").status_code == 404
        assert (tmp_path / "ziele" / "messe" / "ziel.md").is_file()
