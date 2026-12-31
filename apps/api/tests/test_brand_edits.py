"""Changes made by hand in the brand profile."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.brand import brand_markdown_path, save_brand_profile
from harness_api.config import Settings
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from tests.conftest import scripted

URL = "/api/knowledge/brand"


def from_documents(**changes: object) -> dict[str, object]:
    color = {
        "hex": "#F06247",
        "name": "Koralle",
        "role": "Primärfarbe",
        "rgb": "240, 98, 71",
        "cmyk": "0, 73, 70, 0",
        "sources": ["Handbuch"],
    }
    font = {"family": "Oswald", "role": "Headlines", "weights": ["Bold"], "sources": []}
    tone = {"summary": "Locker.", "traits": ["locker"], "do": ["Kurz"], "dont": [], "examples": []}
    return {
        "colors": [color],
        "fonts": [font],
        "tone": tone,
        "brand_name": "Nordhang",
        "description": "Möbel.",
        "brief": None,
        "audience": None,
        "positioning": None,
        "notes": "",
        "updated_at": None,
        "generated_by": "ki",
        **changes,
    }


@pytest.fixture
def client(settings: Settings) -> Iterator[TestClient]:
    save_brand_profile(settings.data_dir, from_documents())
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: scripted())
    with TestClient(create_app(settings, engine)) as test_client:
        yield test_client


def test_change_reaches_page_and_agents_and_leaves_the_rest(
    client: TestClient, settings: Settings
) -> None:
    rules = [f"Regel {number}" for number in range(9)]
    saved = client.patch(URL, json={"brief": "Erste Zeile.\nZweite Zeile.", "do": rules}).json()

    assert saved == client.get(URL).json()
    assert saved["edited"] == ["brief", "do"]
    assert saved["tone"]["do"] == rules
    assert (saved["brand_name"], saved["tone"]["traits"]) == ("Nordhang", ["locker"])
    markdown = brand_markdown_path(settings.data_dir).read_text(encoding="utf-8")
    assert "- **Briefing:** Erste Zeile. Zweite Zeile." in markdown
    assert "- Regel 8" in markdown


def test_reading_documents_again_keeps_changes_and_null_drops_them(
    client: TestClient, settings: Settings
) -> None:
    client.patch(URL, json={"brand_name": "Nordhang Österreich"})
    save_brand_profile(settings.data_dir, from_documents(brand_name="Nordhang GmbH", brief="Neu."))

    kept = client.get(URL).json()
    assert (kept["brand_name"], kept["brief"]) == ("Nordhang Österreich", "Neu.")
    markdown = brand_markdown_path(settings.data_dir).read_text(encoding="utf-8")
    assert "Nordhang Österreich" in markdown

    dropped = client.patch(URL, json={"brand_name": None}).json()
    assert (dropped["brand_name"], dropped["edited"]) == ("Nordhang GmbH", [])


def test_text_can_be_emptied(client: TestClient) -> None:
    emptied = client.patch(URL, json={"description": "", "traits": []}).json()
    assert (emptied["description"], emptied["tone"]["traits"]) == ("", [])


def test_colors_and_fonts_keep_what_the_document_knows(client: TestClient) -> None:
    colors = [{"hex": "#F06247", "name": "Orange", "role": "Akzent"}, {"hex": "#0a141e"}]
    fonts = [{"family": "Oswald", "role": "Fließtext"}, {"family": "Inter"}]
    saved = client.patch(URL, json={"colors": colors, "fonts": fonts}).json()

    known, own = saved["colors"]
    assert (known["name"], known["cmyk"]) == ("Orange", "0, 73, 70, 0")
    assert (own["hex"], own["name"], own["rgb"]) == ("#0A141E", "#0A141E", "10, 20, 30")
    assert [font["weights"] for font in saved["fonts"]] == [["Bold"], []]


def test_english_roles_are_saved_in_german(client: TestClient) -> None:
    colors = [{"hex": "#F06247", "name": "Koralle", "role": "Accent"}]
    headers = {"X-UI-Language": "en"}
    english = client.patch(URL, json={"colors": colors}, headers=headers).json()
    assert english["colors"][0]["role"] == "Accent"
    assert client.get(URL).json()["colors"][0]["role"] == "Akzent"


@pytest.mark.parametrize(
    "body",
    [{"colors": [{"hex": "rot"}]}, {"fonts": [{"family": " "}]}, {"do": [""]}, {"logo": "x"}],
)
def test_invalid_changes_are_rejected(client: TestClient, body: dict[str, object]) -> None:
    assert client.patch(URL, json=body).status_code == 422
    assert client.get(URL).json()["edited"] == []
