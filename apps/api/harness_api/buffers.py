"""The bot's running notes: one general buffer and one buffer per project.

Dreaming empties them at night: general notes go into the bot's memory, project notes into the goal.
"""

from pathlib import Path

from harness_api.workspace import buffer_path

DATE_PREFIX = "Zuletzt verdichtet:"


def projects_dir(workspace: Path) -> Path:
    """Return the folder with one buffer file per project, named like the goal file."""
    return workspace / "memories" / "user" / "projects"


def project_buffers(workspace: Path) -> list[Path]:
    """Return all project buffer files, sorted by name."""
    return sorted(projects_dir(workspace).glob("*.md"))


def project_buffer_paths(workspace: Path) -> list[str]:
    """Return the virtual memory paths of all project buffers."""
    return [f"/memories/user/projects/{path.name}" for path in project_buffers(workspace)]


def delete_project_buffer(workspace: Path, slug: str) -> None:
    """Delete the notes of a project whose goal is gone."""
    (projects_dir(workspace) / f"{slug}.md").unlink(missing_ok=True)


def rename_project_buffer(workspace: Path, slug: str, new_slug: str) -> None:
    """Keep the notes with their project when its goal gets another name."""
    path = projects_dir(workspace) / f"{slug}.md"
    if path.is_file():
        path.replace(path.with_name(f"{new_slug}.md"))


def has_notes(workspace: Path) -> bool:
    """Return whether any buffer holds a note that dreaming has not worked in yet."""
    return any(_notes(path) for path in [buffer_path(workspace), *project_buffers(workspace)])


# Datum, Quelle und Art braucht nur der Bot. In der App reicht die Notiz selbst.
def open_project_notes(workspace: Path, slug: str) -> str:
    """Return the notes waiting to be worked into a goal, as a Markdown list."""
    notes = _notes(projects_dir(workspace) / f"{slug}.md")
    texts = [note.removeprefix("- ").split(" | ", 4)[-1] for note in notes]
    return "\n".join(f"- {text}" for text in texts)


def project_notes(path: Path) -> list[str]:
    """Return the notes of a project buffer without their list markers."""
    return [note.removeprefix("- ") for note in _notes(path)]


def reset_project_buffer(path: Path, left: list[str], day: str) -> None:
    """Rewrite a project buffer with its heading, the date and the notes still to work in."""
    lines = path.read_text(encoding="utf-8").splitlines()
    title = next((line for line in lines if line.startswith("# ")), f"# Projekt {path.stem}")
    notes = [f"- {note}" for note in left]
    text = "\n".join([title, "", f"{DATE_PREFIX} {day}", "", *notes]).rstrip()
    path.write_text(f"{text}\n", encoding="utf-8", newline="\n")


def _notes(path: Path) -> list[str]:
    """Return the lines of a buffer without heading, date line and blank lines."""
    if not path.is_file():
        return []
    lines = [line.strip() for line in path.read_text(encoding="utf-8").splitlines()]
    return [line for line in lines if line and not line.startswith(("#", DATE_PREFIX))]
