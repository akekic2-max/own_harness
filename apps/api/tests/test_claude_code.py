"""The Claude plan: sign-in state, what Claude Code may do and how its answer reaches the chat."""

import asyncio
import json
import sys
from contextlib import aclosing
from pathlib import Path, PurePosixPath, PureWindowsPath
from typing import Any

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import HumanMessage, SystemMessage
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.chat_models import chat_model
from harness_api.config import Settings
from harness_api.engine import EngineEvent, TurnRequest
from harness_api.engine.claude_code import ClaudeCodeEngine, _rule_path
from harness_api.main import create_app, make_engines
from harness_api.model_access import ModelRef
from harness_api.profiles import load_profiles
from harness_api.providers import ProviderInfo, Providers
from harness_api.workspace import prepare_workspace
from tests.conftest import make_settings

pytestmark = pytest.mark.skipif(sys.platform == "win32", reason="the fake program is a script")

ANSWER = [
    {"type": "system", "subtype": "init"},
    {
        "type": "stream_event",
        "event": {"type": "content_block_start", "content_block": {"type": "text", "text": ""}},
    },
    {
        "type": "stream_event",
        "event": {
            "type": "content_block_delta",
            "delta": {"type": "text_delta", "text": "Ich schaue nach."},
        },
    },
    {
        "type": "stream_event",
        "event": {
            "type": "content_block_start",
            "content_block": {"type": "tool_use", "name": "Read"},
        },
    },
    {
        "type": "stream_event",
        "event": {"type": "content_block_start", "content_block": {"type": "text", "text": ""}},
    },
    {
        "type": "stream_event",
        "event": {
            "type": "content_block_delta",
            "delta": {"type": "text_delta", "text": "499 Euro"},
        },
    },
    {"type": "result", "subtype": "success", "is_error": False, "result": "499 Euro"},
]


class FakeClaude:
    """Ein Programm anstelle von Claude Code: gibt feste Zeilen aus und merkt sich den Aufruf."""

    def __init__(self, folder: Path) -> None:
        self.path = folder / "claude"
        self.seen = folder / "seen.json"
        self.saved = folder / "saved"

    def prints(self, *lines: object) -> None:
        output = "\n".join(line if isinstance(line, str) else json.dumps(line) for line in lines)
        self.path.write_text(
            f"#!{sys.executable}\n"
            "import json, sys\n"
            "args = sys.argv[1:]\n"
            "option = '--system-prompt-file'\n"
            "prompt = args[args.index(option) + 1] if option in args else None\n"
            "seen = {'args': args, 'message': sys.stdin.read(),\n"
            "        'prompt': open(prompt, encoding='utf-8').read() if prompt else ''}\n"
            f"open({str(self.seen)!r}, 'w').write(json.dumps(seen))\n"
            f"print({output!r}, flush=True)\n"
            # Wie das echte Programm: erst antworten, dann den Chat speichern.
            "import pathlib, time\n"
            "time.sleep(0.2)\n"
            f"pathlib.Path({str(self.saved)!r}).touch()\n",
            encoding="utf-8",
        )
        self.path.chmod(0o755)

    def call(self) -> dict[str, Any]:
        return json.loads(self.seen.read_text())


@pytest.fixture
def claude(
    tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch, no_claude: None
) -> FakeClaude:
    fake = FakeClaude(tmp_path_factory.mktemp("bin"))
    fake.prints(*ANSWER)
    monkeypatch.setattr("harness_api.providers.find_claude", lambda: str(fake.path))
    monkeypatch.setattr("harness_api.engine.claude_code.find_claude", lambda: str(fake.path))
    monkeypatch.setattr("harness_api.claude_model.find_claude", lambda: str(fake.path))
    return fake


def request_for(settings: Settings, **changes: Any) -> TurnRequest:
    profile = load_profiles(settings.team_file, settings.templates_dir)["kampagnen"]
    values: dict[str, Any] = {
        "profile": profile,
        "workspace": prepare_workspace(settings.data_dir, profile),
        "thread_id": "11111111-1111-4111-8111-111111111111",
        "resume": False,
        "message": "Was kostet der Tisch? äöü",
    }
    return TurnRequest(**{**values, **changes})


def answer(settings: Settings, **changes: Any) -> list[EngineEvent]:
    async def collect() -> list[EngineEvent]:
        engine = ClaudeCodeEngine(settings.data_dir)
        return [event async for event in engine.run(request_for(settings, **changes))]

    return asyncio.run(collect())


def plan(settings: Settings) -> ProviderInfo | None:
    infos = asyncio.run(Providers(settings).check_all())
    return next((info for info in infos if info.key == "claude-code"), None)


def value_of(args: list[str], option: str) -> str:
    return args[args.index(option) + 1]


def test_answer_streams_text_and_activity(settings: Settings, claude: FakeClaude) -> None:
    assert [(event.kind, event.text) for event in answer(settings)] == [
        ("text", "Ich schaue nach."),
        ("activity", "Liest eine Datei"),
        ("text", "\n\n"),
        ("text", "499 Euro"),
        ("done", ""),
    ]
    assert claude.call()["message"] == "Was kostet der Tisch? äöü"


def test_a_message_is_never_a_command(settings: Settings, claude: FakeClaude) -> None:
    answer(settings, message="/clear")
    assert claude.call()["message"] == "Nachricht: /clear"


def test_bot_knows_its_role_memory_and_the_company_rules(
    settings: Settings, claude: FakeClaude
) -> None:
    workspace = request_for(settings).workspace
    (workspace / "memories/user/AGENTS.md").write_text("Mag kurze Texte.", encoding="utf-8")
    rules = settings.data_dir / "wissen/organization_memory.md"
    rules.write_text("Wir duzen.", encoding="utf-8")
    answer(settings)
    prompt = claude.call()["prompt"]
    assert (workspace / "instructions.md").read_text(encoding="utf-8") in prompt
    assert "Mag kurze Texte." in prompt
    assert "Wir duzen." in prompt
    assert "/skills/dreaming/SKILL.md" in prompt


# Die Grenzen setzt Claude Code selbst durch. Hier zählt, dass die Harness sie ihm immer mitgibt.
def test_bot_may_only_write_memory_and_drafts(settings: Settings, claude: FakeClaude) -> None:
    answer(settings)
    args = claude.call()["args"]
    assert {"--restricted", "--safe-mode", "--strict-mcp-config"} <= set(args)
    assert value_of(args, "--permission-mode") == "dontAsk"
    assert value_of(args, "--tools") == "Read,Glob,Grep,Edit,Write"
    assert (
        value_of(args, "--allowedTools")
        == "Edit(./memories/**),Edit(./ziele/**),Edit(./entwuerfe/**)"
    )


def test_asked_by_another_bot_the_memory_stays_untouched(
    settings: Settings, claude: FakeClaude
) -> None:
    answer(settings, consulted_by="Visuals-Agent")
    assert value_of(claude.call()["args"], "--allowedTools") == "Edit(./entwuerfe/**)"


def test_a_later_message_continues_the_same_chat(settings: Settings, claude: FakeClaude) -> None:
    thread = request_for(settings).thread_id
    answer(settings)
    assert value_of(claude.call()["args"], "--session-id") == thread
    answer(settings, resume=True, model="opus", effort="high")
    args = claude.call()["args"]
    assert value_of(args, "--resume") == thread
    assert value_of(args, "--model") == "opus"
    assert value_of(args, "--effort") == "high"


@pytest.mark.parametrize(
    ("line", "message"),
    [
        (
            {"type": "result", "is_error": True, "result": "Not logged in · Please run /login"},
            "Claude Code ist nicht angemeldet.",
        ),
        (
            {"type": "result", "is_error": True, "errors": ["No conversation found with ID x"]},
            "Claude Code hat diesen Chat nicht mehr gespeichert.",
        ),
        (
            {
                "type": "result",
                "is_error": True,
                "result": "There's an issue with the selected model (claude-opus-9-9).",
            },
            "Dieses Modell gibt es mit deinem Claude-Abo nicht.",
        ),
        (
            {"type": "result", "is_error": True, "result": "You've hit your session limit"},
            "Der Agent ist auf einen Fehler gestoßen: You've hit your session limit",
        ),
        (
            "error: unknown option '--restricted'",
            "Der Agent ist auf einen Fehler gestoßen: error: unknown option '--restricted'",
        ),
    ],
)
def test_failures_reach_the_person(
    settings: Settings, claude: FakeClaude, line: object, message: str
) -> None:
    claude.prints(line)
    [event] = answer(settings)
    assert event.kind == "error"
    assert event.text.startswith(message)


# Der Chat hört nach dem letzten Ereignis auf zu lesen. Gespeichert sein muss er schon davor.
def test_the_chat_is_saved_before_the_answer_ends(settings: Settings, claude: FakeClaude) -> None:
    async def leave_at_the_end() -> None:
        async with aclosing(ClaudeCodeEngine(settings.data_dir).run(request_for(settings))) as run:
            async for event in run:
                if event.kind == "done":
                    assert claude.saved.exists()
                    return

    asyncio.run(leave_at_the_end())
    assert claude.saved.exists()


def test_goal_runs_are_refused_without_asking_claude(
    settings: Settings, claude: FakeClaude
) -> None:
    [event] = answer(settings, goal_tools=(object(),))
    assert event.kind == "error"
    assert not claude.seen.exists()


def test_missing_program_is_explained(settings: Settings) -> None:
    [event] = answer(settings)
    assert event.text.startswith("Claude Code ist auf diesem Gerät nicht installiert.")
    info = plan(settings)
    assert info is not None
    assert info.status == "missing"


@pytest.mark.parametrize(
    ("login", "status", "hint"),
    [
        ({"loggedIn": False, "authMethod": "none"}, "sign_in", "Claude Code ist nicht angemeldet."),
        ({"loggedIn": True, "authMethod": "claude.ai"}, "ready", ""),
        ({"loggedIn": True, "authMethod": "api_key"}, "ready", "Claude Code ist nicht mit einem"),
        ("kaputt", "sign_in", "Claude Code ist nicht angemeldet."),
    ],
)
def test_settings_show_the_sign_in(
    settings: Settings, claude: FakeClaude, login: object, status: str, hint: str
) -> None:
    claude.prints(login)
    info = plan(settings)
    assert info is not None
    assert info.status == status
    assert info.hint.startswith(hint)
    assert bool(info.models) == (status == "ready")
    assert not info.needs_key


# So nennt Claude Code mit einem Abo seine Auswahl, gekürzt auf die Felder, die zählen.
OFFERED = [
    {"value": "default", "resolvedModel": "claude-opus-5-6"},
    {"value": "opus", "resolvedModel": "claude-opus-5-6", "supportedEffortLevels": ["low", "max"]},
    {"value": "haiku", "resolvedModel": "claude-haiku-5-5"},
    {"value": "claude-opus-5", "resolvedModel": "claude-opus-5", "supportedEffortLevels": ["low"]},
    {"value": "claude-haiku-4-5-20251001", "resolvedModel": "claude-haiku-4-5-20251001"},
]


def test_every_version_of_the_plan_can_be_chosen(settings: Settings, claude: FakeClaude) -> None:
    # Das Programm gibt immer dasselbe aus, darum stehen Anmeldung und Auswahl in einer Zeile.
    answer = {"type": "control_response", "response": {"response": {"models": OFFERED}}}
    claude.prints({"loggedIn": True, "authMethod": "claude.ai", **answer})
    info = plan(settings)
    assert info is not None
    assert [(model.id, model.label, model.efforts) for model in info.models] == [
        ("opus", "Claude Opus (immer das neueste)", ["low", "max"]),
        ("claude-opus-5-6", "Claude Opus 5.6", ["low", "max"]),
        ("claude-opus-5", "Claude Opus 5", ["low"]),
        ("haiku", "Claude Haiku (immer das neueste)", []),
        ("claude-haiku-5-5", "Claude Haiku 5.5", []),
        ("claude-haiku-4-5-20251001", "Claude Haiku 4.5", []),
    ]


@pytest.mark.parametrize("models", [None, ["kaputt"], [{"value": "opus"}]])
def test_the_newest_models_stay_when_the_list_is_missing(
    settings: Settings, claude: FakeClaude, models: object
) -> None:
    answer = {"type": "control_response", "response": {"response": {"models": models}}}
    claude.prints({"loggedIn": True, "authMethod": "claude.ai", **answer})
    info = plan(settings)
    assert info is not None
    assert [model.id for model in info.models] == ["opus", "sonnet", "haiku"]
    assert "high" in info.models[0].efforts
    shown: Any = info.public("en")["models"]
    assert shown[0]["label"] == "Claude Opus (always the latest)"


# Auf einem Server fürs Team liefen sonst die Fragen aller über das Abo einer Person.
def test_a_team_server_does_not_offer_the_plan(tmp_path: Path, claude: FakeClaude) -> None:
    team = make_settings(tmp_path, access_code="geheim")
    assert plan(team) is None
    assert "claude-code" not in make_engines(team, InMemorySaver())  # type: ignore[arg-type]
    assert "claude-code" in make_engines(make_settings(tmp_path), InMemorySaver())  # type: ignore[arg-type]


def test_goals_are_found_and_changed_where_they_really_are(
    settings: Settings, claude: FakeClaude
) -> None:
    folder = settings.data_dir / "ziele" / "messe"
    folder.mkdir(parents=True)
    (folder / "ziel.md").write_text("# Messe gut besucht", encoding="utf-8")

    answer(settings, goals={"messe": folder})
    call = claude.call()
    assert "# Messe gut besucht" in call["prompt"]
    assert f"/ziele/messe/ziel.md: {folder}." in call["prompt"]
    assert str(folder) in call["args"]
    assert f"Edit(/{folder}/**)" in value_of(call["args"], "--allowedTools")

    # Wen ein anderer Bot fragt, der ändert auch keine Ziele.
    answer(settings, goals={"messe": folder}, consulted_by="Visuals-Agent")
    assert value_of(claude.call()["args"], "--allowedTools") == "Edit(./entwuerfe/**)"


def test_rule_paths_follow_claude_code_on_windows_and_unix() -> None:
    assert _rule_path(PureWindowsPath(r"C:\Daten\ziele\messe")) == "//c/Daten/ziele/messe"
    assert _rule_path(PurePosixPath("/daten/ziele/messe")) == "//daten/ziele/messe"


# Damit legt die Einrichtung auch nur mit dem Abo einen Bot an.
def test_single_questions_use_the_plan_without_any_tools(
    settings: Settings, claude: FakeClaude
) -> None:
    claude.prints({"type": "result", "is_error": False, "result": "OK"})
    model = chat_model(settings, ModelRef("claude-code", "sonnet"), "s")
    assert model.invoke([SystemMessage("Kurz."), HumanMessage("/clear")]).text == "OK"
    call = claude.call()
    assert (call["prompt"], call["message"]) == ("Kurz.", "Nachricht: /clear")
    assert value_of(call["args"], "--tools") == ""


@pytest.mark.parametrize(
    ("result", "message"),
    [
        ("Please run /login", "Claude Code ist nicht angemeldet"),
        ("There's an issue with the selected model (x).", "Dieses Modell gibt es mit deinem"),
    ],
)
def test_single_questions_explain_what_to_fix(
    settings: Settings, claude: FakeClaude, result: str, message: str
) -> None:
    claude.prints({"type": "result", "is_error": True, "result": result})
    model = chat_model(settings, ModelRef("claude-code", "sonnet"), "s")
    with pytest.raises(RuntimeError, match=message):
        model.invoke("Hallo")


def test_the_plan_is_enough_for_the_setup(tmp_path: Path, claude: FakeClaude) -> None:
    claude.prints({"type": "result", "is_error": False, "result": "OK"})
    choice = {"provider": "claude-code", "model": "sonnet"}
    with TestClient(create_app(make_settings(tmp_path, routines_enabled=False))) as client:
        assert client.get("/api/setup").json()["ready"] is False
        assert client.put("/api/setup/model", json=choice).status_code == 204
        assert client.get("/api/setup").json()["ready"] is True
