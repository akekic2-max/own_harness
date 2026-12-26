import base64
import json
import threading
from collections.abc import Iterator
from io import BytesIO
from pathlib import Path

import pytest
from docx import Document
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.brand import (
    MAX_PROMPT_TEXT,
    BrandProfileBuilder,
    brand_json_path,
    brand_markdown_path,
    collect_candidates,
    extract_color_candidates,
    extract_docx_font_names,
    extract_pdf_font_names,
    is_standard_font,
    load_brand_profile,
    parse_font_name,
    refresh_brand_profile,
    render_brand_markdown,
    validate_model_output,
)
from harness_api.config import Settings
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.knowledge import add_document, delete_document
from harness_api.main import create_app
from tests.conftest import ScriptedModel, make_settings, scripted


@pytest.fixture
def model() -> ScriptedModel:
    return scripted()


@pytest.fixture
def client(settings: Settings, model: ScriptedModel) -> Iterator[TestClient]:
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: model)
    with TestClient(create_app(settings, engine)) as test_client:
        yield test_client


def encoded(data: bytes) -> str:
    return base64.b64encode(data).decode()


def upload(client: TestClient, name: str, data: bytes):
    return client.post(
        "/api/knowledge/documents", json={"name": name, "data": encoded(data)}
    )


def tiny_pdf(fonts: tuple[str, ...] = ("Helvetica",), text: str = "Marke") -> bytes:
    stream = b"BT /F1 18 Tf 30 100 Td (" + text.encode("ascii") + b") Tj ET"
    font_start = 5
    font_refs = b" ".join(
        f"/F{index + 1} {font_start + index} 0 R".encode() for index in range(len(fonts))
    )
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] "
        b"/Resources << /Font << " + font_refs + b" >> >> /Contents 4 0 R >>",
        b"<< /Length "
        + str(len(stream)).encode()
        + b" >>\nstream\n"
        + stream
        + b"\nendstream",
    ]
    for font in fonts:
        objects.append(
            b"<< /Type /Font /Subtype /Type1 /BaseFont /" + font.encode("ascii") + b" >>"
        )
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for number, obj in enumerate(objects, start=1):
        offsets.append(len(out))
        out.extend(f"{number} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = len(out)
    out.extend(f"xref\n0 {len(objects) + 1}\n".encode())
    out.extend(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        out.extend(f"{offset:010d} 00000 n \n".encode())
    out.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    )
    return bytes(out)


def make_docx(font: str, text: str) -> bytes:
    buffer = BytesIO()
    document = Document()
    paragraph = document.add_paragraph()
    run = paragraph.add_run(text)
    run.font.name = font
    document.save(buffer)
    return buffer.getvalue()


SAMPLE_TEXT = """Markenleitfaden

HEX            #0327B5
RGB            3, 39, 181
CMYK        0, 73, 71, 0
R=3 G=39 B=181




Akzentfarbe #f06247 und nochmal #F06247
Kurzform #f62 und Weiss #fff

Oswald ist die Hauptschrift für Headlines. Inter ist die Schrift für Fließtext.
"""


def test_extract_colors_handles_hex_rgb_triples_and_dedupes() -> None:
    colors = extract_color_candidates(SAMPLE_TEXT)

    main = colors["#0327B5"]
    assert main["count"] == 3
    assert main["rgb"] == "3, 39, 181"
    assert main["cmyk"] == "0, 73, 71, 0"
    assert 0 < len(main["context"]) <= 120

    accent = colors["#F06247"]
    assert accent["count"] == 2
    assert accent["rgb"] is None
    assert accent["cmyk"] is None
    assert colors["#FF6622"]["count"] == 1
    assert colors["#FFFFFF"]["count"] == 1
    assert set(colors) == {"#0327B5", "#F06247", "#FF6622", "#FFFFFF"}

    other = extract_color_candidates("RGB 0, 128, 255\nCMYK 10, 20, 30, 40")
    assert other["#0080FF"]["rgb"] == "0, 128, 255"
    assert other["#0080FF"]["cmyk"] == "10, 20, 30, 40"


def test_parse_font_name_and_standard_font_filtering() -> None:
    assert parse_font_name("ABCDEF+Oswald-Regular") == ("Oswald", "Regular")
    assert parse_font_name("Oswald,Bold") == ("Oswald", "Bold")
    assert parse_font_name("/Times-Roman") == ("Times", "Roman")
    assert parse_font_name("Inter") == ("Inter", None)
    assert is_standard_font("Helvetica")
    assert is_standard_font("Arial-BoldMT")
    assert is_standard_font("TimesNewRoman")
    assert not is_standard_font("Oswald")


def test_pdf_and_docx_font_candidates(tmp_path: Path) -> None:
    pdf = tiny_pdf(("Helvetica", "ABCDEF+Oswald-Regular", "ABCDEF+Oswald-Bold"))
    assert extract_pdf_font_names(pdf) == [
        "/Helvetica",
        "/ABCDEF+Oswald-Regular",
        "/ABCDEF+Oswald-Bold",
    ]
    add_document(tmp_path, "ci.pdf", pdf)

    _colors, fonts, _texts = collect_candidates(tmp_path)
    assert [font["family"] for font in fonts] == ["Oswald"]
    assert fonts[0]["styles"] == ["Regular", "Bold"]
    assert fonts[0]["sources"] == ["ci.pdf"]

    plain_dir = tmp_path / "plain"
    add_document(plain_dir, "brief.pdf", tiny_pdf(("ABCDEF+Helvetica",)))
    _colors, plain_fonts, _texts = collect_candidates(plain_dir)
    assert [font["family"] for font in plain_fonts] == ["Helvetica"]

    docx = make_docx("Inter", "Word Inhalt")
    assert extract_docx_font_names(docx) == ["Inter"]
    docx_dir = tmp_path / "word"
    add_document(docx_dir, "konzept.docx", docx)
    _colors, word_fonts, _texts = collect_candidates(docx_dir)
    assert [font["family"] for font in word_fonts] == ["Inter"]


def test_validate_model_output_drops_hallucinated_entries() -> None:
    colors = [
        {
            "hex": "#0327B5",
            "count": 2,
            "rgb": "3, 39, 181",
            "cmyk": "0, 73, 71, 0",
            "context": "HEX #0327B5",
            "sources": ["ci.pdf"],
        }
    ]
    fonts = [
        {"family": "Oswald", "styles": ["Regular"], "count": 2, "sources": ["ci.pdf"]}
    ]
    raw = {
        "colors": [
            {"hex": "#0327B5", "name": "Markenblau", "role": "Primärfarbe"},
            {"hex": "#123456", "name": "Erfunden", "role": "Akzent"},
        ],
        "fonts": [
            {"family": "Oswald", "role": "Headlines", "weights": ["Regular", "Bold"]},
            {"family": "Inter", "role": "Fließtext", "weights": ["Regular"]},
            {"family": "Comic Sans", "role": "Fließtext", "weights": []},
        ],
        "notes": "Blau und klar.",
    }
    result = validate_model_output(
        raw, colors, fonts, [("ci.txt", "Oswald für Headlines, Inter für Text.")]
    )

    assert result["generated_by"] == "ki"
    assert result["colors"] == [
        {
            "hex": "#0327B5",
            "name": "Markenblau",
            "role": "Primärfarbe",
            "rgb": "3, 39, 181",
            "cmyk": "0, 73, 71, 0",
            "sources": ["ci.pdf"],
        }
    ]
    assert [font["family"] for font in result["fonts"]] == ["Oswald", "Inter"]
    assert result["fonts"][0]["role"] == "Headlines"
    assert result["fonts"][0]["weights"] == ["Regular", "Bold"]
    assert result["fonts"][1]["weights"] == ["Regular"]
    assert result["notes"] == "Blau und klar."


def test_fallback_without_model_sorts_candidates(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    builder = BrandProfileBuilder(settings)
    colors = [
        {"hex": "#111111", "count": 1, "rgb": None, "cmyk": None, "sources": ["a.txt"]},
        {
            "hex": "#222222",
            "count": 3,
            "rgb": "34, 34, 34",
            "cmyk": None,
            "sources": ["b.txt"],
        },
    ]
    fonts = [
        {"family": "Inter", "styles": [], "count": 1, "sources": ["a.txt"]},
        {"family": "Oswald", "styles": ["Regular", "Bold"], "count": 2, "sources": ["b.txt"]},
    ]
    result = builder.synthesize(colors, fonts, [("b.txt", "Oswald Inter")])
    assert result["generated_by"] == "automatisch"
    assert result["tone"] is None
    assert [color["hex"] for color in result["colors"]] == ["#222222", "#111111"]
    assert result["colors"][0]["name"] == "#222222"
    assert result["colors"][0]["role"] is None
    assert result["colors"][0]["rgb"] == "34, 34, 34"
    assert [font["family"] for font in result["fonts"]] == ["Oswald", "Inter"]
    assert result["fonts"][0]["weights"] == ["Regular", "Bold"]
    assert result["fonts"][0]["role"] is None

    broken = BrandProfileBuilder(
        make_settings(tmp_path, api_key="test-key"), model_factory=lambda *_: scripted("kein json")
    )
    failed = broken.synthesize(colors, fonts, [])
    assert failed["generated_by"] == "automatisch"
    assert failed["tone"] is None


def test_brand_endpoints_and_upload_regeneration(client: TestClient, tmp_path: Path) -> None:
    empty = client.get("/api/knowledge/brand")
    assert empty.status_code == 200
    assert empty.json() == {
        "colors": [],
        "fonts": [],
        "tone": None,
        "brand_name": None,
        "description": None,
        "brief": None,
        "audience": None,
        "positioning": None,
        "notes": "",
        "updated_at": None,
        "generated_by": None,
        "edited": [],
    }

    first = upload(client, "ci.txt", SAMPLE_TEXT.encode("utf-8"))
    assert first.status_code == 201
    assert brand_json_path(tmp_path).is_file()
    assert brand_markdown_path(tmp_path).is_file()

    profile = client.get("/api/knowledge/brand").json()
    assert profile["generated_by"] == "automatisch"
    assert profile["updated_at"] is not None
    assert profile["tone"] is None
    assert [color["hex"] for color in profile["colors"]] == [
        "#0327B5",
        "#F06247",
        "#FF6622",
        "#FFFFFF",
    ]
    assert profile["colors"][0]["name"] == "#0327B5"
    assert profile["colors"][0]["role"] is None
    assert profile["colors"][0]["rgb"] == "3, 39, 181"
    assert profile["colors"][0]["cmyk"] == "0, 73, 71, 0"
    assert profile["colors"][0]["sources"] == ["ci.txt"]
    assert profile["fonts"] == []

    markdown = brand_markdown_path(tmp_path).read_text(encoding="utf-8")
    assert markdown.startswith("# Markenprofil\n")
    assert "| Name | Rolle | HEX | RGB | CMYK |" in markdown
    assert "#0327B5" in markdown
    assert "3, 39, 181" in markdown

    second = upload(client, "extras.txt", b"Nur eine Akzentfarbe #10AB20")
    assert second.status_code == 201
    profile = client.get("/api/knowledge/brand").json()
    assert "#10AB20" in [color["hex"] for color in profile["colors"]]

    refreshed = client.post("/api/knowledge/brand/refresh")
    assert refreshed.status_code == 200
    assert refreshed.json()["colors"] == profile["colors"]
    assert refreshed.json()["updated_at"] is not None

    deleted = client.delete(f"/api/knowledge/documents/{first.json()['id']}")
    assert deleted.status_code == 204
    profile = client.get("/api/knowledge/brand").json()
    assert [color["hex"] for color in profile["colors"]] == ["#10AB20"]

    deleted_all = client.delete(f"/api/knowledge/documents/{second.json()['id']}")
    assert deleted_all.status_code == 204
    profile = client.get("/api/knowledge/brand").json()
    assert profile["colors"] == []
    assert profile["fonts"] == []
    assert profile["tone"] is None
    assert brand_markdown_path(tmp_path).read_text(encoding="utf-8") == (
        "# Markenprofil\n\nNoch keine Markendaten.\n"
    )


def test_brand_refresh_uses_model_and_keeps_only_evidence(tmp_path: Path) -> None:
    reply = json.dumps(
        {
            "colors": [
                {"hex": "#0327B5", "name": "Markenblau", "role": "Primärfarbe"},
                {"hex": "#ABCDEF", "name": "Erfunden", "role": "Akzent"},
            ],
            "fonts": [
                {"family": "Oswald", "role": "Headlines", "weights": ["Regular"]},
                {"family": "Inter", "role": "Fließtext", "weights": ["Regular", "Bold"]},
                {"family": "Phantom", "role": "Fließtext", "weights": []},
            ],
            "brand_name": "Nordlicht",
            "description": "Nordlicht steht für klare, warme Kommunikation.",
            "brief": "Sprich die Zielgruppe direkt an. Nutze Weißraum und Markenfarben sparsam.",
            "audience": "Mittelständische Teams in Deutschland.",
            "positioning": "Die freundliche Alternative für klares Marketing.",
            "tone": {
                "summary": "Wir schreiben klar und freundlich.",
                "traits": ["Klar", "Freundlich"],
                "do": ["Kurze Sätze"],
                "dont": ["Keine Floskeln"],
                "examples": [{"bad": "Wir freuen uns sehr!", "good": "Gern."}],
            },
            "notes": "Logo nur auf hellem Grund.",
        }
    )
    settings = make_settings(tmp_path, api_key="test-key")
    fake = scripted(reply, reply)
    engine_model = scripted()
    engine = DeepAgentsEngine(settings, InMemorySaver(), model_factory=lambda *_: engine_model)
    brand_builder = BrandProfileBuilder(settings, model_factory=lambda *_: fake)
    with TestClient(create_app(settings, engine, brand_builder=brand_builder)) as api:
        uploaded = upload(api, "marke.txt", SAMPLE_TEXT.encode("utf-8"))
        assert uploaded.status_code == 201
        profile = api.get("/api/knowledge/brand").json()
        assert profile["generated_by"] == "ki"
        assert profile["notes"] == "Logo nur auf hellem Grund."
        assert profile["brand_name"] == "Nordlicht"
        assert profile["description"] == "Nordlicht steht für klare, warme Kommunikation."
        assert profile["brief"].startswith("Sprich die Zielgruppe direkt an.")
        assert profile["audience"] == "Mittelständische Teams in Deutschland."
        assert profile["positioning"] == "Die freundliche Alternative für klares Marketing."
        assert profile["tone"]["summary"] == "Wir schreiben klar und freundlich."
        assert profile["tone"]["traits"] == ["Klar", "Freundlich"]
        assert profile["tone"]["do"] == ["Kurze Sätze"]
        assert profile["tone"]["dont"] == ["Keine Floskeln"]
        assert profile["tone"]["examples"] == [{"bad": "Wir freuen uns sehr!", "good": "Gern."}]
        assert [color["hex"] for color in profile["colors"]] == ["#0327B5"]
        assert profile["colors"][0]["name"] == "Markenblau"
        assert profile["colors"][0]["role"] == "Primärfarbe"
        assert [font["family"] for font in profile["fonts"]] == ["Oswald", "Inter"]
        assert profile["fonts"][0]["role"] == "Headlines"
        assert profile["fonts"][1]["weights"] == ["Regular", "Bold"]
        markdown = brand_markdown_path(tmp_path).read_text(encoding="utf-8")
        assert "## Über die Marke" in markdown
        assert "- **Name:** Nordlicht" in markdown
        assert "- **Briefing:** Sprich die Zielgruppe direkt an." in markdown
        assert "## Tonalität" in markdown
        assert "### So schreiben wir" in markdown
        assert "**Statt:** Wir freuen uns sehr!" in markdown
        assert "**Besser:** Gern." in markdown
        assert "Phantom" not in markdown

        refreshed = api.post("/api/knowledge/brand/refresh")
        assert refreshed.status_code == 200
        assert refreshed.json()["generated_by"] == "ki"
        assert refreshed.json()["tone"]["summary"] == "Wir schreiben klar und freundlich."
        assert len(fake.prompts) == 2

    assert load_brand_profile(tmp_path)["colors"][0]["name"] == "Markenblau"
    assert load_brand_profile(tmp_path)["tone"]["traits"] == ["Klar", "Freundlich"]


def test_validate_model_output_parses_and_clamps_tone() -> None:
    raw = {
        "colors": [],
        "fonts": [],
        "notes": "",
        "tone": {
            "summary": "  Wir schreiben " + "klug " * 80 + "  ",
            "traits": [
                "Klar",
                "Klar",
                "Freundlich",
                "Mutig",
                "Präzise",
                "Nahbar",
                "Zusätzlich",
                "Extra",
            ],
            "do": [f"Regel {index}" for index in range(8)],
            "dont": ["Keine Floskeln", "", 5, "Keine Floskeln"],
            "examples": [
                {"bad": "Wir freuen uns sehr!", "good": "Gern."},
                {"bad": "Nur schlecht", "good": ""},
                {"bad": "Zu lang " * 80, "good": "Kurz"},
                {"bad": "b", "good": "g"},
                {"bad": "c", "good": "d"},
            ],
        },
    }
    result = validate_model_output(raw, [], [], [("tone.txt", "Tonalität")])
    tone = result["tone"]
    assert tone is not None
    assert len(tone["summary"]) <= 300
    assert tone["summary"].startswith("Wir schreiben klug")
    assert tone["traits"] == ["Klar", "Freundlich", "Mutig", "Präzise", "Nahbar", "Zusätzlich"]
    assert tone["do"] == [f"Regel {index}" for index in range(6)]
    assert tone["dont"] == ["Keine Floskeln"]
    assert len(tone["examples"]) == 3
    assert tone["examples"][0] == {"bad": "Wir freuen uns sehr!", "good": "Gern."}
    assert len(tone["examples"][2]["bad"]) <= 300
    assert result["brand_name"] is None
    assert result["brief"] is None


def test_validate_model_output_clamps_brand_fields() -> None:
    raw = {
        "colors": [],
        "fonts": [],
        "notes": "",
        "brand_name": "  " + "Marke " * 100,
        "description": "Ein Satz. " * 60,
        "brief": "Kurz und klar.",
        "audience": "   ",
        "positioning": 123,
        "tone": None,
    }
    result = validate_model_output(raw, [], [], [])

    assert 0 < len(result["brand_name"]) <= 300
    assert result["brand_name"].startswith("Marke Marke")
    assert 300 < len(result["description"]) <= 600
    assert result["brief"] == "Kurz und klar."
    assert result["audience"] is None
    assert result["positioning"] is None
    assert result["tone"] is None


def test_validate_model_output_clamps_brand_texts_to_600() -> None:
    long_text = "Klare Kommunikation für Teams. " * 30
    raw = {
        "colors": [],
        "fonts": [],
        "notes": "",
        "brand_name": "Marke " * 100,
        "description": long_text,
        "brief": long_text,
        "audience": long_text,
        "positioning": long_text,
        "tone": None,
    }
    result = validate_model_output(raw, [], [], [])

    assert len(result["brand_name"]) <= 300
    for field in ("description", "brief", "audience", "positioning"):
        assert 300 < len(result[field]) <= 600
    markdown = render_brand_markdown(result)
    assert result["brief"] in markdown
    assert result["positioning"] in markdown


def test_render_brand_markdown_contains_tone_and_brand_sections() -> None:
    markdown = render_brand_markdown(
        {
            "colors": [],
            "fonts": [],
            "brand_name": "Nordlicht",
            "description": "Klare, warme Kommunikation.",
            "brief": "Sprich direkt. Setze die Farben sparsam ein.",
            "audience": "Teams im Mittelstand.",
            "positioning": "Freundlich und klar.",
            "tone": {
                "summary": "Wir schreiben klar und freundlich.",
                "traits": ["Klar", "Freundlich"],
                "do": ["Kurze Sätze"],
                "dont": ["Keine Floskeln"],
                "examples": [{"bad": "Wir freuen uns sehr!", "good": "Gern."}],
            },
            "notes": "",
        }
    )

    assert "## Über die Marke" in markdown
    assert "- **Name:** Nordlicht" in markdown
    assert "- **Beschreibung:** Klare, warme Kommunikation." in markdown
    assert "- **Briefing:** Sprich direkt. Setze die Farben sparsam ein." in markdown
    assert "- **Zielgruppe:** Teams im Mittelstand." in markdown
    assert "- **Positionierung:** Freundlich und klar." in markdown
    assert "## Tonalität" in markdown
    assert "Wir schreiben klar und freundlich." in markdown
    assert "### Merkmale" in markdown
    assert "- Klar" in markdown
    assert "### So schreiben wir" in markdown
    assert "- Kurze Sätze" in markdown
    assert "### Vermeiden" in markdown
    assert "- Keine Floskeln" in markdown
    assert "### Beispiele" in markdown
    assert "**Statt:** Wir freuen uns sehr!" in markdown
    assert "**Besser:** Gern." in markdown


def test_refresh_brand_profile_derives_tone_and_brand_fields_from_text_only(
    tmp_path: Path,
) -> None:
    add_document(
        tmp_path,
        "tonalitaet.txt",
        "Tonalität: Wir schreiben kurz und direkt.\nZielgruppe: Teams im Mittelstand.".encode(),
    )
    reply = json.dumps(
        {
            "colors": [],
            "fonts": [],
            "brand_name": "Nordlicht",
            "description": "Klare Kommunikation.",
            "brief": "Kurz und direkt formulieren. Farben sparsam einsetzen.",
            "audience": "Teams im Mittelstand.",
            "positioning": "Klar und freundlich.",
            "tone": {
                "summary": "Wir schreiben kurz und direkt.",
                "traits": ["Kurz", "Direkt"],
                "do": ["Aktiv formulieren"],
                "dont": ["Keine Floskeln"],
                "examples": [],
            },
            "notes": "",
        }
    )
    fake = scripted(reply)
    builder = BrandProfileBuilder(
        make_settings(tmp_path, api_key="test-key"), model_factory=lambda *_: fake
    )

    profile = refresh_brand_profile(tmp_path, builder)

    assert profile["colors"] == []
    assert profile["fonts"] == []
    assert profile["brand_name"] == "Nordlicht"
    assert profile["tone"]["summary"] == "Wir schreiben kurz und direkt."
    markdown = brand_markdown_path(tmp_path).read_text(encoding="utf-8")
    assert "## Über die Marke" in markdown
    assert "## Tonalität" in markdown
    assert "### Vermeiden" in markdown


# Wird ein Dokument gelöscht, während es noch ausgelesen wird, zählt der Stand nach dem Löschen.
def test_document_deleted_during_a_refresh_leaves_no_colours(tmp_path: Path) -> None:
    reading, go_on = threading.Event(), threading.Event()

    class SlowFirstRead(BrandProfileBuilder):
        def synthesize(self, colors: list, fonts: list, doc_texts: list) -> dict:
            if doc_texts:
                reading.set()
                go_on.wait(timeout=5)
            return super().synthesize(colors, fonts, doc_texts)

    builder = SlowFirstRead(make_settings(tmp_path, api_key=None))
    entry = add_document(tmp_path, "ci.txt", b"Markenfarbe #0327B5")
    older = threading.Thread(target=refresh_brand_profile, args=(tmp_path, builder))
    newer = threading.Thread(target=refresh_brand_profile, args=(tmp_path, builder))

    older.start()
    assert reading.wait(timeout=5)
    delete_document(tmp_path, str(entry["id"]))
    newer.start()
    newer.join(timeout=0.5)
    go_on.set()
    older.join(timeout=5)
    newer.join(timeout=5)

    assert load_brand_profile(tmp_path)["colors"] == []


def test_brand_prompt_prefers_tone_documents_and_caps_text(tmp_path: Path) -> None:
    fake = scripted(json.dumps({"colors": [], "fonts": [], "notes": "", "tone": None}))
    builder = BrandProfileBuilder(
        make_settings(tmp_path, api_key="test-key"), model_factory=lambda *_: fake
    )
    filler = "q" * 20_000
    tone_text = "Tonalität: Wir schreiben kurz und direkt."

    result = builder.synthesize(
        [], [], [("handbuch.txt", filler), ("voice.txt", tone_text)]
    )

    assert result["generated_by"] == "ki"
    assert result["tone"] is None
    prompt = str(fake.prompts[0][-1].content)
    assert prompt.index(tone_text) < prompt.index(filler[:100])
    assert prompt.count("q") <= MAX_PROMPT_TEXT
    assert prompt.count("q") > MAX_PROMPT_TEXT - 200


def test_validate_model_output_keeps_specified_colours_the_model_skipped() -> None:
    def candidate(hex_value: str, rgb: str | None) -> dict[str, object]:
        return {
            "hex": hex_value,
            "count": 1,
            "rgb": rgb,
            "cmyk": None,
            "context": "",
            "sources": ["ci.pdf"],
        }

    colors = [
        candidate("#0327B5", "3, 39, 181"),
        candidate("#1D68FF", "29, 104, 255"),
        candidate("#ABCDEF", None),
    ]
    raw = {
        "colors": [{"hex": "#0327B5", "name": "Tiefblau", "role": "Primärfarbe"}],
        "fonts": [],
    }

    result = validate_model_output(raw, colors, [], [("ci.txt", "")])

    assert [color["hex"] for color in result["colors"]] == ["#0327B5", "#1D68FF"]
    assert result["colors"][1]["name"] == "#1D68FF"
    assert result["colors"][1]["role"] is None
