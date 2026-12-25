"""Skills a person saves from a chat: `skills/<name>/SKILL.md` in the bot's folder."""

import re
import shutil
from pathlib import Path

import yaml
from pydantic import BaseModel, Field, field_validator

from harness_api.goals import slugify
from harness_api.workspace import OWN_SKILL, list_skills


class SkillDraft(BaseModel):
    """A workflow in the person's words: what it is called, when it applies and its steps."""

    title: str = Field(max_length=80)
    description: str = Field(max_length=1000)
    steps: str = Field(max_length=20_000)

    # Drei Striche beenden in einer SKILL.md den Kopf, im Text würden sie die Datei zerreißen.
    @field_validator("title", "description")
    @classmethod
    def _one_line(cls, value: str) -> str:
        return " ".join(re.sub(r"-{3,}", "–", value).split())

    # Ein Skill braucht alle drei Teile, sonst weiß der Bot nicht, wann und wie er ihn nutzt.
    @field_validator("title", "description", "steps")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        if not value.strip():
            msg = "value must not be empty"
            raise ValueError(msg)
        return value.strip()


def save_skill(workspace: Path, skill: SkillDraft) -> str | None:
    """Write a new skill and return its name, or None when the name is taken."""
    name = slugify(skill.title, "skill")
    folder = workspace / "skills" / name
    if folder.exists():
        return None
    head = {"name": name, "description": skill.description, "metadata": OWN_SKILL}
    front = yaml.safe_dump(head, allow_unicode=True, sort_keys=False)
    folder.mkdir(parents=True)
    (folder / "SKILL.md").write_text(
        f"---\n{front}---\n\n# {skill.title}\n\n{skill.steps}\n", encoding="utf-8", newline="\n"
    )
    return name


def delete_skill(workspace: Path, name: str) -> bool:
    """Delete a skill the person saved; return False for any other name."""
    if not any(skill.own and skill.name == name for skill in list_skills(workspace)):
        return False
    shutil.rmtree(workspace / "skills" / name)
    return True
