import base64
import json
from collections.abc import Iterator
from datetime import datetime
from io import BytesIO
from pathlib import Path

import pytest
from docx import Document
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver

from harness_api.config import Settings
from harness_api.engine.deep_agents import DeepAgentsEngine
from harness_api.main import create_app
from tests.conftest import ScriptedModel, scripted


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


def tiny_pdf(text: str) -> bytes:
    stream = b"BT /F1 18 Tf 30 100 Td (" + text.encode("ascii") + b") Tj ET"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] "
        b"/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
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


def make_docx(text: str) -> bytes:
    buffer = BytesIO()
    document = Document()
    document.add_paragraph(text)
    document.save(buffer)
    return buffer.getvalue()


def test_knowledge_rules_round_trip(client: TestClient, tmp_path: Path) -> None:
    rules_file = tmp_path / "wissen" / "organization_memory.md"
    assert client.get("/api/knowledge/rules").json() == {"content": "# Unternehmensregeln\n"}
    assert rules_file.read_text(encoding="utf-8") == "# Unternehmensregeln\n"

    content = (
        "# Unternehmensregeln\n\n"
        "- Immer freundlich bleiben.\n"
        "- Keine Versprechen ohne Freigabe.\n"
    )
    saved = client.put("/api/knowledge/rules", json={"content": content})
    assert saved.status_code == 200
    assert saved.json() == {"content": content}
    assert client.get("/api/knowledge/rules").json() == {"content": content}
    assert rules_file.read_text(encoding="utf-8") == content

    too_long = client.put("/api/knowledge/rules", json={"content": "x" * 50_001})
    assert too_long.status_code == 422


def test_knowledge_documents_upload_extract_list_and_download(
    client: TestClient, tmp_path: Path
) -> None:
    folder = tmp_path / "wissen" / "dokumente"
    txt = b"Unsere Marke spricht klar und freundlich."
    first = upload(client, "Leitfaden.txt", txt)
    assert first.status_code == 201
    txt_entry = first.json()
    assert set(txt_entry) == {
        "id",
        "name",
        "original",
        "text",
        "size",
        "pages",
        "uploaded_at",
        "uploaded_by",
    }
    assert txt_entry["id"].startswith("leitfaden-")
    assert txt_entry["name"] == "Leitfaden.txt"
    assert txt_entry["original"] == f"{txt_entry['id']}.txt"
    assert txt_entry["text"] == f"{txt_entry['id']}.md"
    assert txt_entry["size"] == len(txt)
    assert txt_entry["pages"] is None
    assert txt_entry["uploaded_by"] is None
    assert datetime.fromisoformat(txt_entry["uploaded_at"])
    assert (folder / txt_entry["original"]).read_bytes() == txt
    extracted = (folder / txt_entry["text"]).read_text(encoding="utf-8")
    assert extracted.startswith("# Leitfaden.txt\n\n")
    assert "Unsere Marke spricht klar" in extracted

    text = client.get(f"/api/knowledge/documents/{txt_entry['id']}/text")
    assert text.status_code == 200
    assert text.json() == {"content": extracted}
    original = client.get(f"/api/knowledge/documents/{txt_entry['id']}/file")
    assert original.status_code == 200
    assert original.content == txt
    assert original.headers["content-type"].startswith("text/plain")
    assert "attachment" in original.headers["content-disposition"]
    assert original.headers["x-content-type-options"] == "nosniff"

    duplicate = upload(client, "Leitfaden.txt", txt).json()
    assert duplicate["id"] != txt_entry["id"]
    assert duplicate["original"] != txt_entry["original"]

    md_bytes = b"# Markdown\n\nInhalt aus einer Markdown-Datei."
    md_entry = upload(client, "notiz.md", md_bytes).json()
    assert md_entry["name"] == "notiz.md"
    assert md_entry["pages"] is None
    assert "Inhalt aus einer Markdown-Datei." in client.get(
        f"/api/knowledge/documents/{md_entry['id']}/text"
    ).json()["content"]

    pdf_bytes = tiny_pdf("Hallo Wissen")
    pdf = upload(client, "bericht.pdf", pdf_bytes)
    assert pdf.status_code == 201
    pdf_entry = pdf.json()
    assert pdf_entry["pages"] == 1
    assert (folder / pdf_entry["original"]).read_bytes() == pdf_bytes
    pdf_text = client.get(f"/api/knowledge/documents/{pdf_entry['id']}/text").json()["content"]
    assert "# bericht.pdf" in pdf_text
    assert "Hallo Wissen" in pdf_text

    docx_bytes = make_docx("Word Inhalt für das Team")
    docx_response = upload(client, "konzept.docx", docx_bytes)
    assert docx_response.status_code == 201
    docx_entry = docx_response.json()
    assert docx_entry["pages"] is None
    assert (folder / docx_entry["original"]).read_bytes() == docx_bytes
    assert "Word Inhalt für das Team" in client.get(
        f"/api/knowledge/documents/{docx_entry['id']}/text"
    ).json()["content"]

    documents = client.get("/api/knowledge/documents").json()
    assert [document["id"] for document in documents] == [
        docx_entry["id"],
        pdf_entry["id"],
        md_entry["id"],
        duplicate["id"],
        txt_entry["id"],
    ]
    index = json.loads((tmp_path / "wissen" / "index.json").read_text(encoding="utf-8"))
    assert [item["id"] for item in index] == [
        txt_entry["id"],
        duplicate["id"],
        md_entry["id"],
        pdf_entry["id"],
        docx_entry["id"],
    ]


def test_knowledge_upload_rejects_bad_files(client: TestClient, tmp_path: Path) -> None:
    assert upload(client, "schaedlich.exe", b"MZ").status_code == 422
    assert upload(client, "kaputt.pdf", b"kein pdf").status_code == 422
    assert upload(client, "kaputt.docx", b"kein zip").status_code == 422
    assert upload(client, "brief.docx", b"%PDF-1.4").status_code == 422

    scan = upload(client, "scan.pdf", tiny_pdf(""))
    assert scan.status_code == 422
    assert scan.json()["detail"] == (
        "Kein Text gefunden – gescannte PDFs werden noch nicht unterstützt."
    )
    assert upload(client, "leer.txt", b"   \n").status_code == 422

    too_big = upload(client, "gross.txt", b"a" * (20 * 1024 * 1024 + 1))
    assert too_big.status_code == 413
    assert client.get("/api/knowledge/documents").json() == []
    assert not (tmp_path / "wissen" / "index.json").exists()


def test_knowledge_delete_removes_files_and_index(client: TestClient, tmp_path: Path) -> None:
    entry = upload(client, "alt.txt", b"Alte Notiz").json()
    folder = tmp_path / "wissen" / "dokumente"
    original = folder / entry["original"]
    text = folder / entry["text"]
    assert original.is_file() and text.is_file()

    response = client.delete(f"/api/knowledge/documents/{entry['id']}")
    assert response.status_code == 204
    assert not original.exists()
    assert not text.exists()
    assert json.loads((tmp_path / "wissen" / "index.json").read_text(encoding="utf-8")) == []
    assert client.get("/api/knowledge/documents").json() == []
    assert client.get(f"/api/knowledge/documents/{entry['id']}/text").status_code == 404
    assert client.get(f"/api/knowledge/documents/{entry['id']}/file").status_code == 404
    assert client.delete(f"/api/knowledge/documents/{entry['id']}").status_code == 404


def test_knowledge_text_is_truncated_to_200k(client: TestClient) -> None:
    entry = upload(client, "lang.txt", b"A" * 200_500).json()
    content = client.get(f"/api/knowledge/documents/{entry['id']}/text").json()["content"]
    assert len(content) == 200_000
