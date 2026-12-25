"""What the admin changed by hand in the brand profile.

The changes live in their own file next to the profile read from the documents. So reading the
documents again never overwrites them, and removing a change brings the document's value back.
"""

import json
from pathlib import Path
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

BRAND_EDITS_NAME = "markenprofil-aenderungen.json"

_TONE_FIELDS = {
    "tone_summary": "summary",
    "traits": "traits",
    "do": "do",
    "dont": "dont",
    "examples": "examples",
}

LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
Line = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
Label = Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)]


class ColorEdit(BaseModel):
    """One brand colour as entered by a person."""

    hex: Annotated[str, StringConstraints(pattern=r"^#[0-9A-Fa-f]{6}$", to_upper=True)]
    name: Label = ""
    role: Label | None = None


class FontEdit(BaseModel):
    """One brand font as entered by a person."""

    family: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    role: Label | None = None


class ExampleEdit(BaseModel):
    """A sentence to avoid and the better one."""

    bad: Line
    good: Line


class BrandChanges(BaseModel):
    """Only the sent fields change; `null` drops the own value again."""

    model_config = ConfigDict(extra="forbid")

    brand_name: Label | None = None
    description: LongText | None = None
    brief: LongText | None = None
    audience: LongText | None = None
    positioning: LongText | None = None
    notes: LongText | None = None
    colors: list[ColorEdit] | None = Field(default=None, max_length=40)
    fonts: list[FontEdit] | None = Field(default=None, max_length=20)
    tone_summary: LongText | None = None
    traits: list[Line] | None = Field(default=None, max_length=30)
    do: list[Line] | None = Field(default=None, max_length=30)
    dont: list[Line] | None = Field(default=None, max_length=30)
    examples: list[ExampleEdit] | None = Field(default=None, max_length=20)

    def sent(self) -> dict[str, Any]:
        """Return only the fields that were sent, each one complete."""
        return self.model_dump(include=self.model_fields_set)


def load_edits(data_dir: Path) -> dict[str, Any]:
    """Return the saved changes by field, or nothing when there are none."""
    path = data_dir / "wissen" / BRAND_EDITS_NAME
    if not path.is_file():
        return {}
    # Eine kaputte Datei darf die Seite nicht sperren. Dann gelten wieder die Dokumente.
    try:
        data = BrandChanges.model_validate_json(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data.model_dump(exclude_none=True)


def save_edits(data_dir: Path, changes: dict[str, Any]) -> None:
    """Merge changes into the saved ones; a value of `None` removes that field."""
    edits = {
        key: value
        for key, value in {**load_edits(data_dir), **changes}.items()
        if value is not None
    }
    path = data_dir / "wissen" / BRAND_EDITS_NAME
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(edits, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n"
    )


def apply_edits(profile: dict[str, Any], edits: dict[str, Any]) -> dict[str, Any]:
    """Return the profile with the changes on top and `edited`, the names of the changed fields."""
    result = {**profile, "edited": sorted(edits)}
    tone = {"summary": "", "traits": [], "do": [], "dont": [], "examples": []}
    tone.update(profile["tone"] or {})
    for field, value in edits.items():
        if field in _TONE_FIELDS:
            tone[_TONE_FIELDS[field]] = value
        elif field == "colors":
            result["colors"] = [_full_color(color, profile["colors"]) for color in value]
        elif field == "fonts":
            result["fonts"] = [_full_font(font, profile["fonts"]) for font in value]
        else:
            result[field] = value
    result["tone"] = tone if any(tone.values()) else None
    return result


# Druckwerte und Quelle kennt nur das Dokument. Bei einer eigenen Farbe wird RGB ausgerechnet.
def _full_color(color: dict[str, Any], known: list[dict[str, Any]]) -> dict[str, Any]:
    digits = color["hex"]
    rgb = ", ".join(str(int(digits[at : at + 2], 16)) for at in (1, 3, 5))
    source = next((item for item in known if item.get("hex") == digits), {})
    return {
        "hex": digits,
        "name": color["name"] or digits,
        "role": color.get("role") or None,
        "rgb": source.get("rgb") or rgb,
        "cmyk": source.get("cmyk"),
        "sources": source.get("sources", []),
    }


# Schriftschnitte stehen nur im Dokument und bleiben erhalten, solange der Name gleich ist.
def _full_font(font: dict[str, Any], known: list[dict[str, Any]]) -> dict[str, Any]:
    source = next((item for item in known if item.get("family") == font["family"]), {})
    return {
        "family": font["family"],
        "role": font.get("role") or None,
        "weights": source.get("weights", []),
        "sources": source.get("sources", []),
    }
