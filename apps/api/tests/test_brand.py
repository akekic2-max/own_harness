import base64
import json
from collections.abc import Iterator
from io import BytesIO
from pathlib import Path

import pytest
from docx import Document
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.brand import (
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
    validate_model_output,
)
from harness_api.config import Settings
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.knowledge import add_document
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


def test_brand_endpoints_and_upload_regeneration(client: TestClient, tmp_path: Path) -> None:
    empty = client.get("/api/knowledge/brand")
    assert empty.status_code == 200
    assert empty.json() == {
        "colors": [],
        "fonts": [],
        "notes": "",
        "updated_at": None,
        "generated_by": None,
    }

    first = upload(client, "ci.txt", SAMPLE_TEXT.encode("utf-8"))
    assert first.status_code == 201
    assert brand_json_path(tmp_path).is_file()
    assert brand_markdown_path(tmp_path).is_file()

    profile = client.get("/api/knowledge/brand").json()
    assert profile["generated_by"] == "automatisch"
    assert profile["updated_at"] is not None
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

    overview = client.get("/api/knowledge/overview").json()
    assert overview["brand"] == {
        "color_count": 4,
        "font_count": 0,
        "updated_at": profile["updated_at"],
    }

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
            "notes": "Klar und freundlich.",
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
        assert profile["notes"] == "Klar und freundlich."
        assert [color["hex"] for color in profile["colors"]] == ["#0327B5"]
        assert profile["colors"][0]["name"] == "Markenblau"
        assert profile["colors"][0]["role"] == "Primärfarbe"
        assert [font["family"] for font in profile["fonts"]] == ["Oswald", "Inter"]
        assert profile["fonts"][0]["role"] == "Headlines"
        assert profile["fonts"][1]["weights"] == ["Regular", "Bold"]
        assert "Phantom" not in brand_markdown_path(tmp_path).read_text(encoding="utf-8")

        refreshed = api.post("/api/knowledge/brand/refresh")
        assert refreshed.status_code == 200
        assert refreshed.json()["generated_by"] == "ki"
        assert len(fake.prompts) == 2

    assert load_brand_profile(tmp_path)["colors"][0]["name"] == "Markenblau"
