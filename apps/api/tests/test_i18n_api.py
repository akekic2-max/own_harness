"""UI language tests: German stays the default, `X-UI-Language: en` translates backend UI texts."""

import ast
import base64
import json
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import InMemorySaver

import harness_api
from harness_api.agent_builder import DRAFT_ERROR, AgentBuilder
from harness_api.config import Settings
from harness_api.curator import EMPTY_SUMMARY
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.i18n import GERMAN_TO_ENGLISH, tr
from harness_api.main import create_app
from harness_api.providers import KEY_HINT, NETWORK_HINT, ProviderInfo
from harness_api.routines import EMPTY_BUFFER_MESSAGE
from tests.conftest import ScriptedModel, make_settings, scripted

EN = {"X-UI-Language": "en"}
DESCRIPTION = "Schreibt unseren monatlichen Newsletter für Bestandskunden, freundlich und kurz."

NEW_AGENT = {
    "name": "Newsletter-Agent",
    "tagline": "Schreibt monatliche Newsletter",
    "color": "#2563eb",
    "suggestions": ["Schreib den Newsletter", "Schlage Betreffzeilen vor"],
    "instructions": "# Newsletter-Agent\n\nDu bist der Newsletter-Agent.\n",
}

DRAFT = {
    "name": "Newsletter-Agent",
    "tagline": "Schreibt monatliche Newsletter",
    "tagline_en": "Writes monthly newsletters",
    "color": "#2563eb",
    "suggestions": ["Schreib den Newsletter", "Schlage Betreffzeilen vor", "Kürze den Text"],
    "suggestions_en": ["Write the newsletter", "Suggest subject lines", "Shorten the text"],
    "instructions": "# Newsletter-Agent\n\nDu bist der Newsletter-Agent.\n",
    "goals": [
        {
            "title": "Monatlicher Newsletter erscheint pünktlich",
            "desired_outcome": "Jeden Monat liegt ein fertiger Newsletter vor.",
            "next_step": "Zielgruppe und Rhythmus klären.",
        }
    ],
}

TRANSLATION = {
    "tagline_en": "Writes monthly newsletters for existing customers",
    "suggestions_en": [
        "Write the monthly newsletter",
        "Suggest three subject lines",
        "Shorten the text to 300 words",
    ],
}


def replies(*texts: str) -> Iterator[AIMessage]:
    return iter(AIMessage(content=text) for text in texts)


def make_client(
    settings: Settings,
    builder_model: ScriptedModel | None = None,
    chat_model: ScriptedModel | None = None,
) -> TestClient:
    builder = builder_model or scripted()
    chat = chat_model or scripted()
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: chat)
    agent_builder = AgentBuilder(settings, model_factory=lambda *_: builder)
    return TestClient(create_app(settings, engine, builder=agent_builder))


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return make_settings(tmp_path)


@pytest.fixture
def builder_model() -> ScriptedModel:
    return scripted()


@pytest.fixture
def client(settings: Settings, builder_model: ScriptedModel) -> Iterator[TestClient]:
    with make_client(settings, builder_model=builder_model) as test_client:
        yield test_client


def create_custom_agent(test_client: TestClient, payload: dict[str, object] | None = None) -> dict:
    response = test_client.post("/api/agents", json=payload or NEW_AGENT)
    assert response.status_code == 201
    return response.json()


def test_error_details_follow_header_language(client: TestClient, settings: Settings) -> None:
    # 404 from main.py (agent lookup)
    english = client.post("/api/agents/nope/chats", headers=EN)
    assert english.status_code == 404
    assert english.json()["detail"] == "Agent not found"
    german = client.post("/api/agents/nope/chats")
    assert german.status_code == 404
    assert german.json()["detail"] == "Agent nicht gefunden"

    # 409 from main.py (regenerate without an answer)
    chat = client.post("/api/agents/kampagnen/chats").json()
    english_conflict = client.post(f"/api/chats/{chat['id']}/regenerate", headers=EN)
    assert english_conflict.status_code == 409
    assert english_conflict.json()["detail"] == "There is no answer to regenerate"
    german_conflict = client.post(f"/api/chats/{chat['id']}/regenerate")
    assert german_conflict.status_code == 409
    assert german_conflict.json()["detail"] == "Es gibt keine Antwort zum Neu-Erzeugen"

    # 422 from agent_builder.py (empty description after trimming)
    english_422 = client.post(
        "/api/agents/builder/questions", json={"description": "   "}, headers=EN
    )
    assert english_422.status_code == 422
    assert english_422.json()["detail"] == "Please describe what the agent should do."
    german_422 = client.post("/api/agents/builder/questions", json={"description": "   "})
    assert german_422.status_code == 422
    assert german_422.json()["detail"] == "Bitte beschreibe, was der Agent tun soll."

    # 422 from knowledge.py (KnowledgeError passed through HTTPException)
    upload = {
        "name": "brief.exe",
        "data": base64.b64encode(b"hello").decode(),
    }
    english_knowledge = client.post("/api/knowledge/documents", json=upload, headers=EN)
    assert english_knowledge.status_code == 422
    assert english_knowledge.json()["detail"] == "Only PDF, DOCX, TXT or MD are supported."
    german_knowledge = client.post("/api/knowledge/documents", json=upload)
    assert german_knowledge.status_code == 422
    assert german_knowledge.json()["detail"] == "Nur PDF, DOCX, TXT oder MD werden unterstützt."

    # 404 from curator.py (RevertError passed through HTTPException)
    english_revert = client.post("/api/knowledge/changes/999/revert", headers=EN)
    assert english_revert.status_code == 404
    assert english_revert.json()["detail"] == "Change not found"
    german_revert = client.post("/api/knowledge/changes/999/revert")
    assert german_revert.status_code == 404
    assert german_revert.json()["detail"] == "Änderung nicht gefunden"

    # 403 from main.py (team agent cannot be deleted)
    english_team = client.delete("/api/agents/kampagnen", headers=EN)
    assert english_team.status_code == 403
    assert english_team.json()["detail"] == "This agent belongs to the team and cannot be deleted."
    assert settings.data_dir.exists()


def test_builder_502_detail_is_translated(settings: Settings) -> None:
    builder_model = scripted("kein JSON", "kein JSON")
    with make_client(settings, builder_model=builder_model) as test_client:
        english = test_client.post(
            "/api/agents/builder/draft", json={"description": DESCRIPTION}, headers=EN
        )
        assert english.status_code == 502
        assert english.json()["detail"] == "The draft could not be created. Please try again."
    broken = scripted("kein JSON", "kein JSON")
    with make_client(settings, builder_model=broken) as test_client:
        german = test_client.post("/api/agents/builder/draft", json={"description": DESCRIPTION})
        assert german.status_code == 502
        assert german.json()["detail"] == DRAFT_ERROR


def test_team_agents_list_uses_english_ui_texts(client: TestClient) -> None:
    # Existing workspaces keep using the template as source for UI texts.
    client.post("/api/agents/kampagnen/chats")
    english = {agent["id"]: agent for agent in client.get("/api/agents", headers=EN).json()}
    kampagnen = english["kampagnen"]["template"]
    assert kampagnen["label"] == "Campaigns"
    assert kampagnen["tagline"] == "Plans and creates marketing campaigns"
    assert kampagnen["suggestions"] == [
        "Plan a campaign for our new product launch",
        "Write three variants for a LinkedIn post",
        "Create an editorial calendar for the next four weeks",
    ]
    assert english["konkurrenz"]["template"]["label"] == "Competitor analysis"
    assert english["visuals"]["template"]["tagline"] == "Develops images and videos with AI"

    german = {agent["id"]: agent for agent in client.get("/api/agents").json()}
    assert german["kampagnen"]["template"]["label"] == "Kampagnen"
    assert german["kampagnen"]["template"]["tagline"] == "Plant und erstellt Marketingkampagnen"
    assert german["kampagnen"]["template"]["suggestions"][0] == (
        "Plane eine Kampagne für unseren neuen Produktlaunch"
    )


def test_builder_draft_delivers_english_fields_and_create_stores_them(
    client: TestClient, builder_model: ScriptedModel, tmp_path: Path
) -> None:
    builder_model.replies = replies(json.dumps(DRAFT, ensure_ascii=False))
    draft_response = client.post(
        "/api/agents/builder/draft", json={"description": DESCRIPTION}, headers=EN
    )
    assert draft_response.status_code == 200
    draft = draft_response.json()
    assert draft["tagline_en"] == DRAFT["tagline_en"]
    assert draft["suggestions_en"] == DRAFT["suggestions_en"]
    assert len(draft["suggestions_en"]) == 3

    created = create_custom_agent(
        client,
        {
            "name": draft["name"],
            "tagline": draft["tagline"],
            "tagline_en": draft["tagline_en"],
            "color": draft["color"],
            "suggestions": draft["suggestions"],
            "suggestions_en": draft["suggestions_en"],
            "instructions": draft["instructions"],
            "goals": DRAFT["goals"],
        },
    )
    assert created["template"]["tagline"] == DRAFT["tagline"]

    records = json.loads((tmp_path / "custom_agents.json").read_text(encoding="utf-8"))
    assert records[0]["tagline_en"] == DRAFT["tagline_en"]
    assert records[0]["suggestions_en"] == DRAFT["suggestions_en"]

    english = {a["id"]: a for a in client.get("/api/agents", headers=EN).json()}
    assert english[created["id"]]["template"]["tagline"] == DRAFT["tagline_en"]
    assert english[created["id"]]["template"]["suggestions"] == DRAFT["suggestions_en"]
    german = {a["id"]: a for a in client.get("/api/agents").json()}
    assert german[created["id"]]["template"]["tagline"] == DRAFT["tagline"]
    assert german[created["id"]]["template"]["suggestions"] == DRAFT["suggestions"]


def test_custom_agent_lazy_translation_runs_once_and_is_cached(
    client: TestClient, builder_model: ScriptedModel, tmp_path: Path
) -> None:
    created = create_custom_agent(client)
    assert builder_model.prompts == []

    builder_model.replies = replies(json.dumps(TRANSLATION, ensure_ascii=False))
    first = {a["id"]: a for a in client.get("/api/agents", headers=EN).json()}
    assert first[created["id"]]["template"]["tagline"] == TRANSLATION["tagline_en"]
    assert first[created["id"]]["template"]["suggestions"] == TRANSLATION["suggestions_en"]
    assert len(builder_model.prompts) == 1

    records = json.loads((tmp_path / "custom_agents.json").read_text(encoding="utf-8"))
    assert records[0]["tagline_en"] == TRANSLATION["tagline_en"]
    assert records[0]["suggestions_en"] == TRANSLATION["suggestions_en"]

    second = {a["id"]: a for a in client.get("/api/agents", headers=EN).json()}
    assert second[created["id"]]["template"]["tagline"] == TRANSLATION["tagline_en"]
    assert len(builder_model.prompts) == 1

    german = {a["id"]: a for a in client.get("/api/agents").json()}
    assert german[created["id"]]["template"]["tagline"] == NEW_AGENT["tagline"]
    assert german[created["id"]]["template"]["suggestions"] == NEW_AGENT["suggestions"]


def test_custom_agent_translation_failure_falls_back_and_retries_after_ten_minutes(
    client: TestClient,
    builder_model: ScriptedModel,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    created = create_custom_agent(client)
    clock = [1000.0]
    monkeypatch.setattr("harness_api.main.monotonic", lambda: clock[0])

    builder_model.replies = iter([])
    first = {a["id"]: a for a in client.get("/api/agents", headers=EN).json()}
    assert first[created["id"]]["template"]["tagline"] == NEW_AGENT["tagline"]
    assert len(builder_model.prompts) == 1

    # Failure is remembered for ten minutes: no blocking retry on the next request.
    builder_model.replies = replies(json.dumps(TRANSLATION, ensure_ascii=False))
    clock[0] += 599.0
    second = {a["id"]: a for a in client.get("/api/agents", headers=EN).json()}
    assert second[created["id"]]["template"]["tagline"] == NEW_AGENT["tagline"]
    assert len(builder_model.prompts) == 1

    clock[0] += 2.0
    third = {a["id"]: a for a in client.get("/api/agents", headers=EN).json()}
    assert third[created["id"]]["template"]["tagline"] == TRANSLATION["tagline_en"]
    assert len(builder_model.prompts) == 2

    fourth = {a["id"]: a for a in client.get("/api/agents", headers=EN).json()}
    assert fourth[created["id"]]["template"]["tagline"] == TRANSLATION["tagline_en"]
    assert len(builder_model.prompts) == 2


def stream_activity_label(settings: Settings, language: str) -> str:
    model = ScriptedModel(
        replies=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "read_file",
                            "args": {"file_path": "/skills/kampagnenplan/SKILL.md"},
                            "id": "call-1",
                        }
                    ],
                ),
                AIMessage(content="Fertig."),
            ]
        ),
        prompts=[],
    )
    headers = {"X-UI-Language": language} if language else {}
    with make_client(settings, chat_model=model) as test_client:
        chat = test_client.post("/api/agents/kampagnen/chats").json()
        response = test_client.post(
            f"/api/chats/{chat['id']}/messages",
            json={"content": "Hallo"},
            headers=headers,
        )
        return response.text


def test_activity_label_in_sse_is_english_for_english_header(settings: Settings) -> None:
    english = stream_activity_label(settings, "en")
    assert "event: activity" in english
    assert '"text": "Reads a file"' in english
    assert "Liest eine Datei" not in english

    german = stream_activity_label(settings, "")
    assert "event: activity" in german
    assert '"text": "Liest eine Datei"' in german


def test_routine_last_message_skipped_is_translated_for_display(
    settings: Settings, tmp_path: Path
) -> None:
    with make_client(settings) as test_client:
        runner = test_client.app.state.routines
        dreaming = runner.store.list_routines("kampagnen")[0]
        buffer = tmp_path / "agents" / "kampagnen" / "memories" / "user" / "buffer.md"
        buffer.parent.mkdir(parents=True, exist_ok=True)
        buffer.write_text("# Memory Buffer\n", encoding="utf-8")

        result = test_client.portal.call(runner.run_routine, dreaming)
        assert result.last_status == "skipped"
        assert result.last_message == EMPTY_BUFFER_MESSAGE

        german = {r["id"]: r for r in test_client.get("/api/agents/kampagnen/routines").json()}
        assert german[dreaming.id]["last_message"] == "Keine neuen Notizen – nichts zu verdichten."
        english = {
            r["id"]: r for r in test_client.get("/api/agents/kampagnen/routines", headers=EN).json()
        }
        assert english[dreaming.id]["last_message"] == "No new notes – nothing to condense."


def test_curator_empty_summary_is_translated_for_display(client: TestClient) -> None:
    store = client.app.state.store
    run = store.create_curator_run("run-i18n", started_at="2026-12-21T08:00:00+00:00")
    store.finish_curator_run(
        run.id,
        status="ok",
        summary=EMPTY_SUMMARY,
        error=None,
        finished_at="2026-12-21T08:00:01+00:00",
    )
    german = client.get("/api/knowledge/curator").json()
    assert german["last_run"]["summary"] == "Nichts Neues – kein Lauf nötig."
    english = client.get("/api/knowledge/curator", headers=EN).json()
    assert english["last_run"]["summary"] == "Nothing new – no run needed."


def test_catalog_and_provider_hints_are_translated(client: TestClient) -> None:
    english_tools = {tool["key"]: tool for tool in client.get("/api/tools", headers=EN).json()}
    assert english_tools["notion"]["description"] == "Read and edit pages and databases"
    german_tools = {tool["key"]: tool for tool in client.get("/api/tools").json()}
    assert german_tools["notion"]["description"] == "Seiten und Datenbanken lesen und bearbeiten"

    info = ProviderInfo(
        key="opencode",
        label="OpenCode",
        description="Modelle über die OpenCode-API mit deinem API-Schlüssel",
        status="login",
        hint=f"{KEY_HINT} {NETWORK_HINT}",
    )
    english = info.public("en")
    assert english["description"] == "Models via the OpenCode API with your API key"
    assert english["hint"] == (
        "Enter OPENCODE_API_KEY in apps/api/.env. The model list could not be loaded. "
        "Please try again later."
    )
    german = info.public()
    assert german["description"] == info.description
    assert german["hint"] == f"{KEY_HINT} {NETWORK_HINT}"


def test_brand_profile_role_labels_are_translated(client: TestClient, tmp_path: Path) -> None:
    branch = tmp_path / "wissen" / "markenprofil.json"
    branch.parent.mkdir(parents=True, exist_ok=True)
    branch.write_text(
        json.dumps(
            {
                "colors": [
                    {
                        "hex": "#112233",
                        "name": "Markenblau",
                        "role": "Primärfarbe",
                        "rgb": None,
                        "cmyk": None,
                        "sources": [],
                    }
                ],
                "fonts": [{"family": "Inter", "role": "Fließtext", "weights": [], "sources": []}],
                "tone": None,
                "brand_name": "Beispiel",
                "description": None,
                "brief": None,
                "audience": None,
                "positioning": None,
                "notes": "",
                "open_notes": "",
                "updated_at": "2026-12-21T08:00:00+00:00",
                "generated_by": "ki",
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    english = client.get("/api/knowledge/brand", headers=EN).json()
    assert english["colors"][0]["role"] == "Primary color"
    assert english["fonts"][0]["role"] == "Body text"
    german = client.get("/api/knowledge/brand").json()
    assert german["colors"][0]["role"] == "Primärfarbe"
    assert german["fonts"][0]["role"] == "Fließtext"


def test_chat_titles_only_translate_backend_generated_text(client: TestClient) -> None:
    chat = client.post("/api/agents/kampagnen/chats", headers=EN).json()
    assert chat["title"] == "New chat"
    german_chat = client.post("/api/agents/kampagnen/chats").json()
    assert german_chat["title"] == "Neuer Chat"

    renamed = client.patch(
        f"/api/chats/{german_chat['id']}", json={"title": "Liest eine Datei"}, headers=EN
    ).json()
    assert renamed["title"] == "Liest eine Datei"
    titles = {
        c["id"]: c["title"] for c in client.get("/api/agents/kampagnen/chats", headers=EN).json()
    }
    assert titles[german_chat["id"]] == "Liest eine Datei"


def test_new_goal_default_state_is_translated_for_display(
    client: TestClient, tmp_path: Path
) -> None:
    payload = {"title": "Launch", "desired_outcome": "Seite ist live", "next_step": "Planen"}
    created = client.post("/api/agents/kampagnen/goals", json=payload, headers=EN).json()
    assert created["current_state"] == "Not started yet."
    goal_file = tmp_path / "agents" / "kampagnen" / "memories" / "user" / "goals" / "launch.md"
    assert "Noch nicht begonnen." in goal_file.read_text(encoding="utf-8")

    german = client.get("/api/agents/kampagnen/goals").json()
    assert german[0]["current_state"] == "Noch nicht begonnen."
    english = client.get("/api/agents/kampagnen/goals", headers=EN).json()
    assert english[0]["current_state"] == "Not started yet."


def test_tr_templates_and_unknown_texts() -> None:
    assert tr("Unbekannter Text", "de") == "Unbekannter Text"
    assert tr("Unbekannter Text", "en") == "Unbekannter Text"
    assert tr("Unbekannter Bot: abc", "en") == "Unknown bot: abc"
    assert (
        tr("Name und Auftrag der Dreaming-Routine können nicht geändert werden.", "en")
        == "The name and task of the Dreaming routine cannot be changed."
    )
    assert (
        tr("Der Agent ist auf einen Fehler gestoßen: boom", "en")
        == "The agent ran into an error: boom"
    )
    assert (
        tr("Registrierung bei der App fehlgeschlagen (403).", "en")
        == "Registration with the app failed (403)."
    )
    assert tr("Liest eine Datei", "en") == "Reads a file"


def _literal_text(node: ast.expr) -> str | None:
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.JoinedStr):
        parts: list[str] = []
        for value in node.values:
            if isinstance(value, ast.Constant):
                parts.append(str(value.value))
            elif isinstance(value, ast.FormattedValue):
                parts.append("{" + ast.unparse(value.value) + "}")
        return "".join(parts)
    return None


def test_all_http_exception_text_literals_are_in_translation_table() -> None:
    root = Path(harness_api.__file__).parent
    missing: list[str] = []
    checked = 0
    for path in sorted(root.rglob("*.py")):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            func = node.func
            name = (
                func.id
                if isinstance(func, ast.Name)
                else func.attr
                if isinstance(func, ast.Attribute)
                else ""
            )
            if name != "HTTPException" or len(node.args) < 2:
                continue
            text = _literal_text(node.args[1])
            if text is None:
                continue
            checked += 1
            if text not in GERMAN_TO_ENGLISH:
                missing.append(f"{path.name}:{node.lineno}: {text!r}")
    assert checked >= 30
    assert not missing, "HTTPException texts without English translation: " + "; ".join(missing)
