"""Extract a brand profile (colours, fonts and tone of voice) from knowledge documents.

Colours are found deterministically in the extracted document text (hex codes, RGB
triples and `R=.. G=.. B=..` assignments, with nearby RGB/CMYK values and a short
context snippet). Fonts come from embedded PDF BaseFont names, DOCX run fonts and
optionally the document text. The builder model then names colours, assigns German
roles and derives a tone of voice strictly from the document texts; anything it
invents outside the candidates (or the document text for fonts) is dropped. Without
a model or key, the deterministic candidates are saved as-is and the tone is `None`.

The result lives under `<data_dir>/wissen/markenprofil.json` plus an agent-readable
`markenprofil.md` which the engine loads as memory. Changes made by hand are kept
apart from it (see `brand_edits`) and lie on top of what the documents say.
"""

import json
import logging
import re
import threading
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
from typing import Any

from docx import Document
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import HumanMessage, SystemMessage
from pypdf import PdfReader

from harness_api.agent_builder import parse_json
from harness_api.brand_edits import apply_edits, load_edits, save_edits
from harness_api.chat_models import chat_model, helper_model
from harness_api.config import Settings
from harness_api.i18n import tr
from harness_api.knowledge import document_file, document_text, list_documents
from harness_api.model_access import ModelAccess, ModelRef

logger = logging.getLogger(__name__)

BRAND_JSON_NAME = "markenprofil.json"
BRAND_MARKDOWN_NAME = "markenprofil.md"
MAX_PROMPT_TEXT = 16_000
MAX_CONTEXT = 120
MAX_TONE_STRING = 300
MAX_BRAND_NAME = 300
MAX_PROFILE_STRING = 600
MAX_TONE_TRAITS = 6
MAX_TONE_RULES = 6
MAX_TONE_EXAMPLES = 3
NEARBY_LINES = 3

ModelFactory = Callable[[str, str, str | None], BaseChatModel]

_HEX_RE = re.compile(r"(?<![0-9A-Fa-f])#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})(?![0-9A-Fa-f])")
_RGB_RE = re.compile(
    r"(?i)(?<![A-Za-z])RGB\s*[:=]?\s*\(?\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)?"
)
_RGB_EQ_RE = re.compile(
    r"(?i)\bR\s*=\s*(\d{1,3})\s*,?\s*G\s*=\s*(\d{1,3})\s*,?\s*B\s*=\s*(\d{1,3})\b"
)
_CMYK_RE = re.compile(
    r"(?i)(?<![A-Za-z])CMYK\s*[:=]?\s*\(?\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,"
    r"\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)?"
)
_SUBSET_PREFIX_RE = re.compile(r"^[A-Z]{6}\+")
_FONT_SPLIT_RE = re.compile(r"[-,]")
_STANDARD_FONT_PREFIXES = (
    "helvetica",
    "times",
    "courier",
    "symbol",
    "zapfdingbats",
    "arial",
)
BRAND_ROLES = (
    "Primärfarbe",
    "Sekundärfarbe",
    "Akzent",
    "Hintergrund",
    "Text",
    "Verlauf",
    "Headlines",
    "Fließtext",
)
_GENERATED_BY = ("ki", "automatisch")
_TONE_HINT_RE = re.compile(r"(?i)tone|tonalit|voice|stil|sprache")

BRAND_SYSTEM = """Du analysierst Markenrichtlinien eines Marketing-Teams und antwortest auf Deutsch.
Du bekommst eine Kandidatenliste mit Farben (HEX, RGB, CMYK, Kontext) und Schriften sowie
einen Auszug aus den Dokumenttexten. Erstelle daraus ein Markenprofil und antworte
ausschließlich mit gültigem JSON in genau diesem Format:
{"colors": [{"hex": "#RRGGBB", "name": "...", "role": "..."}],
 "fonts": [{"family": "...", "role": "...", "weights": ["..."]}],
 "brand_name": "...", "description": "...", "brief": "...",
 "audience": "...", "positioning": "...",
 "notes": "...",
 "tone": {"summary": "...", "traits": ["..."], "do": ["..."], "dont": ["..."],
          "examples": [{"bad": "...", "good": "..."}]}}

Regeln:
- colors: nur HEX-Werte aus der Kandidatenliste verwenden, exakt in Großbuchstaben mit #.
  name ist ein kurzer deutscher Farbname (z. B. "Markenblau"); role ist eine dieser
  deutschen Rollen: Primärfarbe, Sekundärfarbe, Akzent, Hintergrund, Text, Verlauf.
  Nimm nur Farben auf, die laut Kontext zur Marke gehören; maximal 12 Farben.
- fonts: family muss aus der Kandidatenliste stammen oder wörtlich im Dokumenttext
  vorkommen. role ist "Headlines" oder "Fließtext". weights listet die genannten
  Schriftschnitte (z. B. "Regular", "Bold", "Book").
- brand_name, description, brief, audience, positioning: leite alles ausschließlich aus
  den Dokumenttexten ab und erfinde nichts. brand_name ist der kurze Markenname;
  description fasst die Marke in einem Satz auf Deutsch zusammen; brief erklärt in 2–4
  Sätzen, wie die Marke in Inhalten und visuell anzuwenden ist; audience beschreibt die
  Zielgruppe; positioning die Positionierung. brand_name höchstens 300 Zeichen;
  description, brief, audience und positioning jeweils höchstens 600 Zeichen und auf
  Deutsch. Wenn die Dokumente ein Feld nicht hergeben, setze es auf null.
- notes: nur weitere visuelle Regeln wie Logo-Nutzung, Abstände oder Bildsprache,
  höchstens 400 Zeichen; darf leer sein. Fasse dort keine Tonalität zusammen.
- tone: leite die Tonalität ausschließlich aus den Dokumenttexten ab und erfinde nichts.
  summary: 2–3 Sätze auf Deutsch zur Schreibstimme. traits: 3–6 kurze deutsche
  Adjektive oder Phrasen. do: höchstens 6 Gebote ("So schreiben wir"). dont: höchstens
  6 Verbote ("Vermeiden"). examples: höchstens 3 Beispiele als {"bad": "...", "good": "..."},
  nur wenn die Dokumente solche Beispiele oder klare Anleitungen enthalten, sonst [].
  Jeder einzelne Text höchstens 300 Zeichen. Wenn die Dokumente keine Tonalität
  hergeben, setze tone auf null.
- Erfinde keine Farben, Schriften, Schnitte oder Markenangaben, die nicht belegt sind."""


def brand_json_path(data_dir: Path) -> Path:
    """Return the stored brand profile JSON path."""
    return data_dir / "wissen" / BRAND_JSON_NAME


def brand_markdown_path(data_dir: Path) -> Path:
    """Return the agent-readable Markdown brand profile path."""
    return data_dir / "wissen" / BRAND_MARKDOWN_NAME


def empty_profile() -> dict[str, Any]:
    """Return the brand profile shape for a workspace without any profile yet."""
    return {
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
    }


def normalize_hex(digits: str) -> str | None:
    """Normalise 3 or 6 hex digits (without #) to an uppercase `#RRGGBB` string."""
    value = digits.strip().lstrip("#")
    if len(value) == 3:
        value = "".join(char * 2 for char in value)
    if len(value) != 6 or any(char not in "0123456789abcdefABCDEF" for char in value):
        return None
    return f"#{value.upper()}"


def _hex_text(value: object) -> str | None:
    """Normalise a model-provided hex string, returning None when it is not a colour."""
    if not isinstance(value, str):
        return None
    return normalize_hex(value)


def _hex_from_rgb(red: int, green: int, blue: int) -> str:
    """Convert an RGB triple to an uppercase `#RRGGBB` string."""
    return f"#{red:02X}{green:02X}{blue:02X}"


def _triples(line: str, pattern: re.Pattern[str], maximum: int) -> list[tuple[int, ...]]:
    """Return valid integer tuples matched by one RGB or CMYK pattern on a line."""
    triples: list[tuple[int, ...]] = []
    for match in pattern.finditer(line):
        values = tuple(int(group) for group in match.groups())
        if all(0 <= value <= maximum for value in values) and values not in triples:
            triples.append(values)
    return triples


def _nearest(values: list[list[tuple[int, ...]]], index: int) -> tuple[int, ...] | None:
    """Return the closest value within the configured line window around a line."""
    for distance in range(NEARBY_LINES + 1):
        indices = [index] if distance == 0 else [index - distance, index + distance]
        for neighbour in indices:
            if 0 <= neighbour < len(values) and values[neighbour]:
                return values[neighbour][0]
    return None


def _context(lines: list[str], index: int) -> str:
    """Return a collapsed snippet of the surrounding lines, bounded to 120 characters."""
    parts: list[str] = []
    for neighbour in range(max(0, index - 1), min(len(lines), index + 2)):
        piece = " ".join(lines[neighbour].split())
        if piece:
            parts.append(piece)
    return " ".join(parts)[:MAX_CONTEXT]


def extract_color_candidates(text: str) -> dict[str, dict[str, Any]]:
    """Find colours in text: hex codes, RGB triples and `R= G= B=` forms, deduplicated.

    Each colour records how often it occurred, nearby RGB/CMYK values from the
    surrounding three lines and a short context snippet.
    """
    lines = text.splitlines()
    line_rgbs = [_triples(line, _RGB_RE, 255) + _triples(line, _RGB_EQ_RE, 255) for line in lines]
    line_cmyks = [_triples(line, _CMYK_RE, 100) for line in lines]
    found: dict[str, dict[str, Any]] = {}
    for index, line in enumerate(lines):
        occurrences: list[tuple[str, tuple[int, ...] | None]] = []
        for match in _HEX_RE.finditer(line):
            value = normalize_hex(match.group(1))
            if value is not None:
                occurrences.append((value, None))
        for triple in line_rgbs[index]:
            occurrences.append((_hex_from_rgb(*triple[:3]), triple))
        for hex_value, own_rgb in occurrences:
            item = found.setdefault(
                hex_value,
                {"hex": hex_value, "count": 0, "rgb": None, "cmyk": None, "context": ""},
            )
            item["count"] += 1
            rgb = own_rgb if own_rgb is not None else _nearest(line_rgbs, index)
            if item["rgb"] is None and rgb is not None:
                item["rgb"] = ", ".join(str(value) for value in rgb[:3])
            cmyk = _nearest(line_cmyks, index)
            if item["cmyk"] is None and cmyk is not None:
                item["cmyk"] = ", ".join(str(value) for value in cmyk[:4])
            if not item["context"]:
                item["context"] = _context(lines, index)
    return found


def parse_font_name(raw: str) -> tuple[str, str | None]:
    """Split a font name into family and optional style, dropping any subset prefix.

    Examples: `ABCDEF+Oswald-Regular` -> `("Oswald", "Regular")`, `Inter` -> `("Inter", None)`.
    """
    name = raw.strip().lstrip("/").strip()
    name = _SUBSET_PREFIX_RE.sub("", name).strip()
    if not name:
        return "", None
    parts = _FONT_SPLIT_RE.split(name, maxsplit=1)
    family = parts[0].strip()
    style = parts[1].strip() if len(parts) > 1 else ""
    if not family:
        return name, style or None
    return family, style or None


def _resolved(value: Any) -> Any:  # noqa: ANN401 - pypdf objects have varied types
    """Resolve a PDF indirect object when it offers `get_object`."""
    getter = getattr(value, "get_object", None)
    return getter() if callable(getter) else value


def extract_pdf_font_names(data: bytes) -> list[str]:
    """Return all `/BaseFont` names from the page resources of a PDF."""
    try:
        reader = PdfReader(BytesIO(data))
    except Exception:  # noqa: BLE001 - a broken PDF must not break brand extraction
        return []
    names: list[str] = []
    for page in reader.pages:
        try:
            resources = _resolved(page.get("/Resources"))
            if resources is None:
                continue
            fonts = _resolved(resources.get("/Font"))
            if fonts is None:
                continue
            entries = fonts.values() if hasattr(fonts, "values") else []
            for entry in entries:
                font = _resolved(entry)
                base = _resolved(font.get("/BaseFont")) if hasattr(font, "get") else None
                if base is None and hasattr(font, "get"):
                    descendants = _resolved(font.get("/DescendantFonts"))
                    if isinstance(descendants, list) and descendants:
                        child = _resolved(descendants[0])
                        base = _resolved(child.get("/BaseFont")) if hasattr(child, "get") else None
                if base is not None:
                    names.append(str(base))
        except Exception:  # noqa: BLE001 - skip unreadable page resources
            continue
    return names


def _docx_fonts_in(paragraphs: Any) -> list[str]:  # noqa: ANN401 - python-docx paragraph list
    """Collect explicit run font names from a python-docx paragraph collection."""
    names: list[str] = []
    for paragraph in paragraphs:
        for run in paragraph.runs:
            if run.font.name:
                names.append(run.font.name)
    return names


def extract_docx_font_names(data: bytes) -> list[str]:
    """Return explicit run font names from a DOCX document's paragraphs and tables."""
    try:
        document = Document(BytesIO(data))
    except Exception:  # noqa: BLE001 - a broken DOCX must not break brand extraction
        return []
    names = _docx_fonts_in(document.paragraphs)
    for table in document.tables:
        for row in table.rows:
            for cell in row.cells:
                names.extend(_docx_fonts_in(cell.paragraphs))
    return names


def extract_font_names(name: str, data: bytes | None) -> list[str]:
    """Return raw font names embedded in a PDF or DOCX, or an empty list for text files."""
    suffix = Path(name).suffix.lower()
    if data is None:
        return []
    if suffix == ".pdf":
        return extract_pdf_font_names(data)
    if suffix == ".docx":
        return extract_docx_font_names(data)
    return []


def is_standard_font(family: str) -> bool:
    """Whether a font family is one of the standard Base14 families to ignore if possible."""
    normalized = re.sub(r"[^a-z0-9]", "", family.lower())
    return any(normalized.startswith(prefix) for prefix in _STANDARD_FONT_PREFIXES)


def _merge_color(
    target: dict[str, dict[str, Any]],
    hex_value: str,
    details: dict[str, Any],
    source: str,
) -> None:
    """Merge one document's colour details into the cross-document candidate map."""
    item: dict[str, Any] | None = target.get(hex_value)
    if item is None:
        new_color: dict[str, Any] = {
            "hex": hex_value,
            "count": 0,
            "rgb": None,
            "cmyk": None,
            "context": "",
            "sources": [],
        }
        item = new_color
        target[hex_value] = item
    item["count"] = int(item["count"]) + int(details.get("count", 0))
    if item["rgb"] is None and details.get("rgb"):
        item["rgb"] = details["rgb"]
    if item["cmyk"] is None and details.get("cmyk"):
        item["cmyk"] = details["cmyk"]
    if not item["context"] and details.get("context"):
        item["context"] = details["context"]
    sources: list[str] = item["sources"]
    if source and source not in sources:
        sources.append(source)


def _merge_font(
    target: dict[str, dict[str, Any]],
    family: str,
    style: str | None,
    source: str,
) -> None:
    """Merge one font occurrence into the cross-document candidate map."""
    key = family.casefold()
    item: dict[str, Any] | None = target.get(key)
    if item is None:
        new_font: dict[str, Any] = {
            "family": family,
            "styles": [],
            "count": 0,
            "sources": [],
        }
        item = new_font
        target[key] = item
    item["count"] = int(item["count"]) + 1
    styles: list[str] = item["styles"]
    if style:
        known = {existing.casefold() for existing in styles}
        if style.casefold() not in known:
            styles.append(style)
    sources: list[str] = item["sources"]
    if source and source not in sources:
        sources.append(source)


def collect_candidates(
    data_dir: Path,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[tuple[str, str]]]:
    """Extract colour, font and text candidates from every indexed document.

    Returns the sorted colour candidates, the sorted font candidates and the
    `(document name, extracted text)` pairs. Standard Base14 fonts are dropped when
    any other font is found.
    """
    color_map: dict[str, dict[str, Any]] = {}
    font_map: dict[str, dict[str, Any]] = {}
    doc_texts: list[tuple[str, str]] = []
    for entry in list_documents(data_dir):
        doc_id = str(entry.get("id", ""))
        name = str(entry.get("name", ""))
        if not doc_id:
            continue
        text = document_text(data_dir, doc_id) or ""
        doc_texts.append((name, text))
        for hex_value, details in extract_color_candidates(text).items():
            _merge_color(color_map, hex_value, details, name)
        found = document_file(data_dir, doc_id)
        data: bytes | None = None
        if found is not None:
            try:
                data = found[0].read_bytes()
            except OSError:
                data = None
        for raw_name in extract_font_names(name, data):
            family, style = parse_font_name(raw_name)
            if family:
                _merge_font(font_map, family, style, name)
    fonts = list(font_map.values())
    if any(not is_standard_font(str(item["family"])) for item in fonts):
        fonts = [item for item in fonts if not is_standard_font(str(item["family"]))]
    for item in color_map.values():
        item["sources"] = sorted(str(source) for source in item["sources"])
    for item in fonts:
        item["sources"] = sorted(str(source) for source in item["sources"])
    colors = sorted(color_map.values(), key=lambda item: (-int(item["count"]), str(item["hex"])))
    fonts.sort(key=lambda item: (-int(item["count"]), str(item["family"]).casefold()))
    return colors, fonts, doc_texts


def _text_sample(doc_texts: list[tuple[str, str]]) -> str:
    """Return up to 16k characters of document text, preferring tone-related documents.

    Documents whose name or text mentions tone, Tonalität, voice, Stil or Sprache come
    first so the tone-of-voice guidance is part of the bounded model excerpt.
    """
    preferred = [pair for pair in doc_texts if _mentions_tone(*pair)]
    others = [pair for pair in doc_texts if not _mentions_tone(*pair)]
    joined = "\n\n".join(text for _, text in preferred + others if text.strip())
    return joined[:MAX_PROMPT_TEXT]


def _mentions_tone(name: str, text: str) -> bool:
    """Whether a document's name or text mentions tone, voice, style or language."""
    return bool(_TONE_HINT_RE.search(name) or _TONE_HINT_RE.search(text))


def _brand_prompt(
    colors: list[dict[str, Any]], fonts: list[dict[str, Any]], text_sample: str
) -> str:
    """Render the candidate colours, fonts and text excerpt for the builder model."""
    lines = ["Kandidatenfarben:"]
    if colors:
        for item in colors:
            meta = [f"{item['count']}x"]
            if item.get("rgb"):
                meta.append(f"RGB {item['rgb']}")
            if item.get("cmyk"):
                meta.append(f"CMYK {item['cmyk']}")
            context = str(item.get("context", ""))
            lines.append(f"- {item['hex']} ({', '.join(meta)}): {context}")
    else:
        lines.append("- keine")
    lines.extend(["", "Kandidatenschriften:"])
    if fonts:
        for item in fonts:
            styles = ", ".join(str(style) for style in item.get("styles", [])) or "—"
            lines.append(f"- {item['family']} ({item['count']}x; Schnitte: {styles})")
    else:
        lines.append("- keine")
    lines.extend(["", "Dokumenttexte (Auszug):", text_sample or "(keine Texte)"])
    return "\n".join(lines)


def _clean_role(value: object) -> str | None:
    """Clean a model-provided role label, returning None when empty."""
    if not isinstance(value, str):
        return None
    cleaned = " ".join(value.split())
    return cleaned[:40] or None


def _clean_tone_string(value: object) -> str:
    """Collapse whitespace in a model-provided tone string and clamp it to 300 chars."""
    if not isinstance(value, str):
        return ""
    return " ".join(value.split())[:MAX_TONE_STRING].strip()


def _clean_profile_text(value: object, maximum: int = MAX_PROFILE_STRING) -> str | None:
    """Normalise a model-provided brand text field to at most `maximum` chars, else None."""
    if not isinstance(value, str):
        return None
    cleaned = " ".join(value.split())[:maximum].strip()
    return cleaned or None


def _clean_tone_list(value: object, maximum: int) -> list[str]:
    """Return up to `maximum` unique non-empty tone strings from a model list."""
    if not isinstance(value, list):
        return []
    items: list[str] = []
    seen: set[str] = set()
    for entry in value:
        text = _clean_tone_string(entry)
        key = text.casefold()
        if text and key not in seen:
            seen.add(key)
            items.append(text)
        if len(items) >= maximum:
            break
    return items


def _clean_tone_examples(value: object) -> list[dict[str, str]]:
    """Return up to three complete `bad`/`good` example pairs from model output."""
    if not isinstance(value, list):
        return []
    examples: list[dict[str, str]] = []
    for entry in value:
        if not isinstance(entry, dict):
            continue
        bad = _clean_tone_string(entry.get("bad"))
        good = _clean_tone_string(entry.get("good"))
        if bad and good:
            examples.append({"bad": bad, "good": good})
        if len(examples) >= MAX_TONE_EXAMPLES:
            break
    return examples


def clean_tone(raw: object) -> dict[str, Any] | None:
    """Validate and clamp a model-provided tone-of-voice block, else return None.

    Strings are clamped to 300 characters, lists are capped (traits 6, do 6, dont 6,
    examples 3) and empty or malformed values are dropped. A block without any
    usable content yields None.
    """
    if not isinstance(raw, dict):
        return None
    tone: dict[str, Any] = {
        "summary": _clean_tone_string(raw.get("summary")),
        "traits": _clean_tone_list(raw.get("traits"), MAX_TONE_TRAITS),
        "do": _clean_tone_list(raw.get("do"), MAX_TONE_RULES),
        "dont": _clean_tone_list(raw.get("dont"), MAX_TONE_RULES),
        "examples": _clean_tone_examples(raw.get("examples")),
    }
    if not any(tone.values()):
        return None
    return tone


def _fallback_parts(colors: list[dict[str, Any]], fonts: list[dict[str, Any]]) -> dict[str, Any]:
    """Build the deterministic profile without a model: candidates sorted by count."""
    ordered_colors = sorted(colors, key=lambda item: (-int(item["count"]), str(item["hex"])))
    ordered_fonts = sorted(
        fonts, key=lambda item: (-int(item["count"]), str(item["family"]).casefold())
    )
    return {
        "colors": [
            {
                "hex": item["hex"],
                "name": item["hex"],
                "role": None,
                "rgb": item.get("rgb"),
                "cmyk": item.get("cmyk"),
                "sources": list(item.get("sources", [])),
            }
            for item in ordered_colors
        ],
        "fonts": [
            {
                "family": item["family"],
                "role": None,
                "weights": list(item.get("styles", [])),
                "sources": list(item.get("sources", [])),
            }
            for item in ordered_fonts
        ],
        "notes": "",
        "tone": None,
        "brand_name": None,
        "description": None,
        "brief": None,
        "audience": None,
        "positioning": None,
        "generated_by": "automatisch",
    }


def validate_model_output(
    raw: object,
    colors: list[dict[str, Any]],
    fonts: list[dict[str, Any]],
    doc_texts: list[tuple[str, str]],
) -> dict[str, Any]:
    """Validate the builder model's JSON, dropping invented colours and fonts.

    A colour survives only when its hex value is in the candidate set. A font
    survives when its family is in the candidates or appears literally in the
    document text (case-insensitive). RGB/CMYK always come from the candidates.
    """
    if not isinstance(raw, dict):
        msg = "Markenprofil muss ein JSON-Objekt sein"
        raise ValueError(msg)
    raw_colors = raw.get("colors")
    raw_fonts = raw.get("fonts")
    if not isinstance(raw_colors, list) or not isinstance(raw_fonts, list):
        msg = "colors und fonts müssen Listen sein"
        raise ValueError(msg)
    color_map = {str(item["hex"]): item for item in colors}
    font_map = {str(item["family"]).casefold(): item for item in fonts}
    combined_text = "\n".join(text for _, text in doc_texts).casefold()
    result_colors: list[dict[str, Any]] = []
    seen_colors: set[str] = set()
    for item in raw_colors:
        if not isinstance(item, dict):
            continue
        hex_value = _hex_text(item.get("hex"))
        if hex_value is None or hex_value not in color_map or hex_value in seen_colors:
            continue
        candidate = color_map[hex_value]
        seen_colors.add(hex_value)
        name = str(item.get("name") or "").strip()[:80] or hex_value
        result_colors.append(
            {
                "hex": hex_value,
                "name": name,
                "role": _clean_role(item.get("role")),
                "rgb": candidate.get("rgb"),
                "cmyk": candidate.get("cmyk"),
                "sources": list(candidate.get("sources", [])),
            }
        )
    # Colours the documents specify with RGB or CMYK values are official brand
    # colours; keep them even when the model leaves them out.
    for candidate in colors:
        hex_value = str(candidate["hex"])
        if hex_value in seen_colors or not (candidate.get("rgb") or candidate.get("cmyk")):
            continue
        seen_colors.add(hex_value)
        result_colors.append(
            {
                "hex": hex_value,
                "name": hex_value,
                "role": None,
                "rgb": candidate.get("rgb"),
                "cmyk": candidate.get("cmyk"),
                "sources": list(candidate.get("sources", [])),
            }
        )
    result_fonts: list[dict[str, Any]] = []
    seen_fonts: set[str] = set()
    for item in raw_fonts:
        if not isinstance(item, dict):
            continue
        raw_family = item.get("family")
        if not isinstance(raw_family, str):
            continue
        family = " ".join(raw_family.split())[:100]
        key = family.casefold()
        if not family or key in seen_fonts:
            continue
        candidate = font_map.get(key)
        if candidate is None and key not in combined_text:
            continue
        seen_fonts.add(key)
        weights: list[str] = []
        raw_weights = item.get("weights")
        if isinstance(raw_weights, list):
            for weight in raw_weights:
                if not isinstance(weight, str):
                    continue
                cleaned = " ".join(weight.split())[:40]
                if cleaned and cleaned.casefold() not in {w.casefold() for w in weights}:
                    weights.append(cleaned)
        if not weights and candidate is not None:
            weights = list(candidate.get("styles", []))
        if candidate is not None:
            output_family = str(candidate["family"])
            sources = list(candidate.get("sources", []))
        else:
            output_family = family
            sources = [name for name, text in doc_texts if key in text.casefold()]
        result_fonts.append(
            {
                "family": output_family,
                "role": _clean_role(item.get("role")),
                "weights": weights,
                "sources": sources,
            }
        )
    notes = raw.get("notes")
    return {
        "colors": result_colors,
        "fonts": result_fonts,
        "tone": clean_tone(raw.get("tone")),
        "brand_name": _clean_profile_text(raw.get("brand_name"), MAX_BRAND_NAME),
        "description": _clean_profile_text(raw.get("description")),
        "brief": _clean_profile_text(raw.get("brief")),
        "audience": _clean_profile_text(raw.get("audience")),
        "positioning": _clean_profile_text(raw.get("positioning")),
        "notes": notes.strip()[:2000] if isinstance(notes, str) else "",
        "generated_by": "ki",
    }


class BrandProfileBuilder:
    """Synthesize a brand profile from extracted candidates with the builder model."""

    def __init__(self, settings: Settings, model_factory: ModelFactory | None = None) -> None:
        """Create the builder.

        Args:
            settings: Supplies `builder_model` and the saved provider keys; without an
                API key the deterministic fallback is used.
            model_factory: Builds a chat model for a model id, thread id and effort;
                tests inject a fake model here.

        """
        self.settings = settings
        self.model_factory = model_factory
        self._injected = model_factory is not None

    def _model(self) -> BaseChatModel:
        """Build a builder chat model with its own brand-profile thread id."""
        helper = helper_model(self.settings)
        factory = self.model_factory or (
            lambda model_id, thread_id, effort: chat_model(
                self.settings, ModelRef(helper.provider, model_id), thread_id, effort
            )
        )
        thread_id = f"brand-profile-{uuid.uuid4().hex}"
        return factory(helper.model, thread_id, None)

    # Ohne Schlüssel kann keine KI die Dokumente auslesen.
    def _has_key(self) -> bool:
        return bool(ModelAccess(self.settings).key(helper_model(self.settings).provider))

    def synthesize(
        self,
        colors: list[dict[str, Any]],
        fonts: list[dict[str, Any]],
        doc_texts: list[tuple[str, str]],
    ) -> dict[str, Any]:
        """Return profile parts from candidates and text, or the automatic fallback."""
        if not colors and not fonts and not any(text.strip() for _, text in doc_texts):
            return {
                "colors": [],
                "fonts": [],
                "tone": None,
                "brand_name": None,
                "description": None,
                "brief": None,
                "audience": None,
                "positioning": None,
                "notes": "",
                "generated_by": "automatisch",
            }
        if not self._injected and not self._has_key():
            return _fallback_parts(colors, fonts)
        prompt = _brand_prompt(colors, fonts, _text_sample(doc_texts))
        try:
            reply = self._model().invoke(
                [
                    SystemMessage(content=BRAND_SYSTEM),
                    HumanMessage(content=prompt),
                ]
            )
            raw = parse_json(str(reply.text))
            return validate_model_output(raw, colors, fonts, doc_texts)
        except Exception as failure:  # noqa: BLE001 - any model/JSON error uses the fallback
            logger.warning("Brand profile model failed: %s", type(failure).__name__)
            return _fallback_parts(colors, fonts)


def _table_cell(value: object) -> str:
    """Make a value safe for a Markdown table cell."""
    if value is None:
        return "—"
    text = " ".join(str(value).split()).replace("|", "\\|")
    return text or "—"


def _tone_markdown(tone: dict[str, Any]) -> list[str]:
    """Render the tone-of-voice block as German Markdown subsections."""
    lines = ["## Tonalität", ""]
    summary = str(tone.get("summary", "")).strip()
    if summary:
        lines.extend([summary, ""])
    traits = [str(item) for item in tone.get("traits", [])]
    if traits:
        lines.extend(["### Merkmale", ""])
        lines.extend(f"- {item}" for item in traits)
        lines.append("")
    rules_do = [str(item) for item in tone.get("do", [])]
    if rules_do:
        lines.extend(["### So schreiben wir", ""])
        lines.extend(f"- {item}" for item in rules_do)
        lines.append("")
    rules_dont = [str(item) for item in tone.get("dont", [])]
    if rules_dont:
        lines.extend(["### Vermeiden", ""])
        lines.extend(f"- {item}" for item in rules_dont)
        lines.append("")
    examples = [item for item in tone.get("examples", []) if isinstance(item, dict)]
    if examples:
        lines.extend(["### Beispiele", ""])
        for example in examples:
            lines.extend(
                [
                    f"- **Statt:** {example.get('bad', '')}",
                    f"  **Besser:** {example.get('good', '')}",
                ]
            )
        lines.append("")
    return lines


def _brand_details_markdown(profile: dict[str, Any]) -> list[str]:
    """Render brand name, description, briefing, audience and positioning as bullets."""
    fields = (
        ("Name", "brand_name"),
        ("Beschreibung", "description"),
        ("Briefing", "brief"),
        ("Zielgruppe", "audience"),
        ("Positionierung", "positioning"),
    )
    lines: list[str] = []
    for label, key in fields:
        text = " ".join((profile.get(key) or "").split())
        if text:
            lines.append(f"- **{label}:** {text}")
    return lines


def render_brand_markdown(profile: dict[str, Any]) -> str:
    """Render the brand profile as German Markdown for people and agents."""
    colors = profile.get("colors", [])
    fonts = profile.get("fonts", [])
    tone = profile.get("tone")
    details = _brand_details_markdown(profile)
    notes = str(profile.get("notes", "")).strip()
    if not colors and not fonts and tone is None and not details and not notes:
        return "# Markenprofil\n\nNoch keine Markendaten.\n"
    lines = ["# Markenprofil", ""]
    if details:
        lines.extend(["## Über die Marke", "", *details, ""])
    lines.extend(["## Farben", ""])
    if colors:
        lines.extend(["| Name | Rolle | HEX | RGB | CMYK |", "| --- | --- | --- | --- | --- |"])
        for color in colors:
            lines.append(
                f"| {_table_cell(color.get('name'))} | {_table_cell(color.get('role'))} "
                f"| {_table_cell(color.get('hex'))} | {_table_cell(color.get('rgb'))} "
                f"| {_table_cell(color.get('cmyk'))} |"
            )
    else:
        lines.append("Noch keine Farben erkannt.")
    lines.extend(["", "## Schriften", ""])
    if fonts:
        for font in fonts:
            weights = ", ".join(str(item) for item in font.get("weights", [])) or "—"
            role = font.get("role") or "—"
            lines.append(f"- **{font.get('family', '')}** – {role} – Schnitte: {weights}")
    else:
        lines.append("Noch keine Schriften erkannt.")
    if tone is not None:
        lines.append("")
        lines.extend(_tone_markdown(tone))
    if notes:
        lines.extend(["", "## Hinweise", "", notes])
    return "\n".join(lines).rstrip() + "\n"


def save_brand_profile(data_dir: Path, profile: dict[str, Any]) -> None:
    """Persist what the documents say about the brand and update the Markdown for the agents."""
    json_path = brand_json_path(data_dir)
    json_path.parent.mkdir(parents=True, exist_ok=True)
    json_path.write_text(
        json.dumps(profile, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    _write_markdown(data_dir)


# Die Bots lesen das Profil samt eigenen Änderungen, genau wie es auf der Seite steht.
def _write_markdown(data_dir: Path) -> None:
    brand_markdown_path(data_dir).write_text(
        render_brand_markdown(load_brand_profile(data_dir)), encoding="utf-8", newline="\n"
    )


def edit_brand_profile(data_dir: Path, changes: dict[str, Any]) -> dict[str, Any]:
    """Save changes made by hand and return the resulting profile."""
    for key in ("colors", "fonts"):
        for item in changes.get(key) or []:
            item["role"] = _german_role(item["role"])
    save_edits(data_dir, changes)
    _write_markdown(data_dir)
    return load_brand_profile(data_dir)


# Die englische Oberfläche schickt feste Rollen übersetzt zurück. Gespeichert werden sie deutsch.
def _german_role(role: str | None) -> str | None:
    return next((known for known in BRAND_ROLES if tr(known, "en") == role), role)


def load_brand_profile(data_dir: Path) -> dict[str, Any]:
    """Return the brand profile from the documents with the changes made by hand on top."""
    return apply_edits(_load_from_documents(data_dir), load_edits(data_dir))


def _load_from_documents(data_dir: Path) -> dict[str, Any]:
    """Read the stored brand profile, returning an empty profile when absent or broken."""
    path = brand_json_path(data_dir)
    if not path.is_file():
        return empty_profile()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return empty_profile()
    if not isinstance(data, dict):
        return empty_profile()
    colors = data.get("colors")
    fonts = data.get("fonts")
    notes = data.get("notes")
    updated_at = data.get("updated_at")
    generated_by = data.get("generated_by")
    return {
        "colors": [item for item in colors if isinstance(item, dict)]
        if isinstance(colors, list)
        else [],
        "fonts": [item for item in fonts if isinstance(item, dict)]
        if isinstance(fonts, list)
        else [],
        "tone": clean_tone(data.get("tone")),
        "brand_name": _clean_profile_text(data.get("brand_name"), MAX_BRAND_NAME),
        "description": _clean_profile_text(data.get("description")),
        "brief": _clean_profile_text(data.get("brief")),
        "audience": _clean_profile_text(data.get("audience")),
        "positioning": _clean_profile_text(data.get("positioning")),
        "notes": notes if isinstance(notes, str) else "",
        "updated_at": updated_at if isinstance(updated_at, str) else None,
        "generated_by": generated_by if generated_by in _GENERATED_BY else None,
    }


def localize_brand_profile(profile: dict[str, Any], language: str = "de") -> dict[str, Any]:
    """Return the profile for the API with known German role labels translated for the UI."""
    if language != "en":
        return profile

    # Übersetzt nur die Rolle einer Farbe oder Schrift. Namen und Werte bleiben, wie sie im
    # Dokument stehen.
    def roles(items: object) -> list[dict[str, Any]]:
        localized: list[dict[str, Any]] = []
        for item in items if isinstance(items, list) else []:
            if not isinstance(item, dict):
                continue
            entry = dict(item)
            role = entry.get("role")
            if isinstance(role, str):
                entry["role"] = tr(role, language)
            localized.append(entry)
        return localized

    return {
        **profile,
        "colors": roles(profile.get("colors")),
        "fonts": roles(profile.get("fonts")),
    }


# Das Auslesen dauert. Liefen zwei gleichzeitig, könnte das ältere zuletzt speichern, und im
# Markenprofil stünde wieder, was in einem inzwischen gelöschten Dokument stand. Deshalb wartet
# das spätere und liest die Dokumente erst, wenn es dran ist.
_one_refresh_at_a_time = threading.Lock()


def refresh_brand_profile(data_dir: Path, builder: BrandProfileBuilder) -> dict[str, Any]:
    """Re-extract all documents, synthesize and persist the brand profile."""
    with _one_refresh_at_a_time:
        return _read_documents_again(data_dir, builder)


def _read_documents_again(data_dir: Path, builder: BrandProfileBuilder) -> dict[str, Any]:
    colors, fonts, doc_texts = collect_candidates(data_dir)
    parts = builder.synthesize(colors, fonts, doc_texts)
    profile: dict[str, Any] = {
        "colors": parts["colors"],
        "fonts": parts["fonts"],
        "tone": parts.get("tone"),
        "brand_name": parts.get("brand_name"),
        "description": parts.get("description"),
        "brief": parts.get("brief"),
        "audience": parts.get("audience"),
        "positioning": parts.get("positioning"),
        "notes": parts["notes"],
        "updated_at": datetime.now(UTC).isoformat(),
        "generated_by": parts["generated_by"],
    }
    save_brand_profile(data_dir, profile)
    return load_brand_profile(data_dir)
