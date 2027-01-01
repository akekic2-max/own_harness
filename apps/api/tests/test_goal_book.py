"""Goals belong to the company: where they are kept, who sees them and how old ones move there."""

import os
from datetime import datetime
from pathlib import Path

import pytest

import harness_api.goals as goals_module
from harness_api.buffers import projects_dir
from harness_api.goal_book import GoalBook
from harness_api.goals import GoalCreate, GoalUpdate, render_goal
from harness_api.store import Store

LEGACY_GOAL = (
    "# Newsletter-Rhythmus\n\n"
    "Status: active\n\n"
    "## Abschlusskriterium\nJeden Monat erscheint ein fertiger Newsletter.\n\n"
    "## Aktueller Stand\nErste Ausgabe geplant.\n\n"
    "## Nächster Schritt\nRedaktionsplan mit der Person abstimmen.\n"
)
NEWSLETTER_GOAL = (
    "---\n"
    "status: active\n"
    "created: 2026-11-18\n"
    "updated: 2026-11-18\n"
    "---\n\n"
    "# Newsletter-Rhythmus\n\n"
    "## Desired outcome\nJeden Monat erscheint ein fertiger Newsletter.\n\n"
    "## Current state\nErste Ausgabe geplant.\n\n"
    "## Next step\nRedaktionsplan mit der Person abstimmen.\n"
)
WANTED = GoalCreate(title="Übersicht stärken!", desired_outcome="Fertig.", next_step="Anfangen.")


class Company:
    """A data folder with two bots; `working` holds the bots in the middle of a turn."""

    def __init__(self, folder: Path) -> None:
        self.folder = folder
        self.working: set[str] = set()
        self.store = Store(folder / "harness.sqlite")
        self.goals = GoalBook(folder, self.store, self.working.__contains__)

    def workspace(self, bot: str) -> Path:
        return self.folder / "agents" / bot

    def put(self, bot: str, path: str, text: str) -> Path:
        """Write a file into a bot's own folder, the way the bot or an old version does."""
        file = self.workspace(bot) / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text, encoding="utf-8")
        stamp = datetime.fromisoformat("2026-11-18T12:00:00+00:00").timestamp()
        os.utime(file, (stamp, stamp))
        return file

    def stored(self, slug: str) -> str:
        return (self.folder / "ziele" / slug / "ziel.md").read_text(encoding="utf-8")

    def reports(self, bot: str, slug: str) -> list[str]:
        return [item.done for item in self.store.reports_on_goal(slug) if item.agent_id == bot]

    def report(self, bot: str, slug: str) -> None:
        self.store.create_goal_update(bot, slug=slug, title="T", done="Getan", state="Stand")


@pytest.fixture
def company(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Company:
    monkeypatch.setattr(goals_module, "today", lambda: "2026-11-23")
    return Company(tmp_path)


def test_new_goal_is_stored_for_the_company_and_known_to_its_bot(company: Company) -> None:
    goal = company.goals.create("anna", WANTED)

    assert goal.slug == "ubersicht-starken"
    assert (goal.status, goal.created, goal.updated) == ("active", "2026-11-23", "2026-11-23")
    assert goal.current_state == "Noch nicht begonnen."
    assert company.stored(goal.slug) == render_goal(goal)
    assert company.goals.of("anna") == [goal]
    assert company.goals.folders("anna") == {goal.slug: company.folder / "ziele" / goal.slug}


def test_a_bot_does_not_see_goals_of_others(company: Company) -> None:
    slug = company.goals.create("anna", WANTED).slug

    assert company.goals.of("ben") == []
    assert company.goals.folders("ben") == {}
    assert company.goals.get("ben", slug) is None
    assert company.goals.change("nope", GoalUpdate(status="paused")) is None
    assert company.goals.of("anna")[0].status == "active"


def test_goals_with_the_same_title_get_numbers_across_all_bots(company: Company) -> None:
    slugs = [company.goals.create(bot, WANTED).slug for bot in ("anna", "ben", *["anna"] * 9)]

    assert slugs[:3] == ["ubersicht-starken", "ubersicht-starken-2", "ubersicht-starken-3"]
    assert [goal.slug for goal in company.goals.of("anna")][-2:] == slugs[-2:]


def test_change_touches_only_the_given_fields(
    company: Company, monkeypatch: pytest.MonkeyPatch
) -> None:
    before = company.goals.create("anna", WANTED)
    monkeypatch.setattr(goals_module, "today", lambda: "2026-11-24")

    after = company.goals.change(before.slug, GoalUpdate(status="paused"))

    assert after is not None
    assert (after.status, after.created, after.updated) == ("paused", "2026-11-23", "2026-11-24")
    assert (after.title, after.desired_outcome) == (before.title, before.desired_outcome)
    assert company.goals.of("anna") == [after]


# --- Ziele aus der Zeit, als jedes einem Bot gehörte ---


def test_old_goal_moves_with_reports_and_notes(company: Company) -> None:
    old = company.put("anna", "memories/user/goals/newsletter-rhythmus.md", LEGACY_GOAL)
    company.put("anna", "memories/user/projects/newsletter-rhythmus.md", "# Projekt\n\n- Notiz\n")
    company.report("anna", "newsletter-rhythmus")

    (goal,) = company.goals.of("anna")

    assert goal.slug == "newsletter-rhythmus"
    assert company.stored(goal.slug) == NEWSLETTER_GOAL
    assert len(company.reports("anna", goal.slug)) == 1
    assert (projects_dir(company.workspace("anna")) / f"{goal.slug}.md").is_file()
    assert not old.exists()
    kept = company.folder / "ziele-vorher" / "anna" / "newsletter-rhythmus.md"
    assert kept.read_text(encoding="utf-8") == LEGACY_GOAL
    assert company.goals.of("anna") == [goal]


def test_old_goals_with_the_same_name_stay_apart(company: Company) -> None:
    for bot in ("anna", "ben"):
        company.put(
            bot,
            "memories/user/goals/messe.md",
            NEWSLETTER_GOAL.replace("Erste Ausgabe", f"Stand {bot}"),
        )
        company.put(bot, "memories/user/projects/messe.md", f"# Projekt\n\n- Notiz {bot}\n")
        company.report(bot, "messe")

    (first,), (second,) = company.goals.of("anna"), company.goals.of("ben")

    assert (first.slug, second.slug) == ("messe", "messe-2")
    assert (first.current_state, second.current_state) == (
        "Stand anna geplant.",
        "Stand ben geplant.",
    )
    assert len(company.reports("anna", "messe")) == 1
    assert company.reports("ben", "messe") == []
    assert len(company.reports("ben", "messe-2")) == 1
    notes = projects_dir(company.workspace("ben")) / "messe-2.md"
    assert "Notiz ben" in notes.read_text(encoding="utf-8")


def test_notes_of_a_project_without_goal_survive_the_move(company: Company) -> None:
    company.goals.create("anna", WANTED.model_copy(update={"title": "Messe"}))
    company.put("ben", "memories/user/goals/messe.md", NEWSLETTER_GOAL)
    company.put("ben", "memories/user/projects/messe.md", "- zum Ziel\n")
    other = company.put("ben", "memories/user/projects/messe-2.md", "- anderes Projekt\n")

    assert [goal.slug for goal in company.goals.of("ben")] == ["messe-3"]
    assert other.read_text(encoding="utf-8") == "- anderes Projekt\n"
    assert (other.parent / "messe-3.md").read_text(encoding="utf-8") == "- zum Ziel\n"


def test_old_files_never_replace_a_goal(company: Company) -> None:
    for name in ("Messe", "messe"):
        company.put(
            "anna", f"memories/user/goals/{name}.md", NEWSLETTER_GOAL.replace("geplant", name)
        )
    first, second = company.goals.of("anna")
    assert (first.slug, second.slug) == ("messe", "messe-2")
    assert (first.current_state, second.current_state) == (
        "Erste Ausgabe messe.",
        "Erste Ausgabe Messe.",
    )

    company.put("anna", "memories/user/goals/messe.md", NEWSLETTER_GOAL)
    assert company.goals.get("anna", "messe") == first
    assert len(company.goals.of("anna")) == 3


def test_moving_keeps_what_the_format_does_not_know(company: Company) -> None:
    text = NEWSLETTER_GOAL.replace("Rhythmus\n\n", "Rhythmus\n\nBudget 5000 Euro\n\n")
    company.put("anna", "ziele/messe/ziel.md", text)

    company.goals.of("anna")

    assert company.stored("messe") == text


def test_old_goal_with_gaps_is_still_readable(company: Company) -> None:
    company.put("anna", "memories/user/goals/altes_ziel.md", "# Altes Ziel\n\nStatus: irgendwann\n")

    (goal,) = company.goals.of("anna")

    assert (goal.slug, goal.title, goal.status) == ("altes_ziel", "Altes Ziel", "active")
    assert (goal.created, goal.updated) == ("2026-11-18", "2026-11-18")
    assert (goal.current_state, goal.desired_outcome) == ("Noch nicht begonnen.", "")


def test_a_file_that_is_just_being_saved_is_left_alone(company: Company) -> None:
    old = company.put("anna", "memories/user/goals/messe.md", "")

    assert company.goals.of("anna") == []
    assert old.is_file()


# --- Ziele, die ein Bot im Chat anlegt oder ändert ---


def test_goal_written_by_a_bot_is_taken_over_after_its_turn(company: Company) -> None:
    written = company.put("anna", "ziele/messe/ziel.md", NEWSLETTER_GOAL)

    company.working.add("anna")
    assert company.goals.of("anna") == []
    assert written.is_file()

    company.working.clear()
    assert [goal.slug for goal in company.goals.of("anna")] == ["messe"]
    assert not written.exists()


def test_goal_written_without_its_folder_is_found(company: Company) -> None:
    company.put("anna", "ziele/messe.md", NEWSLETTER_GOAL)

    assert [goal.slug for goal in company.goals.of("anna")] == ["messe"]


def test_writing_a_known_goal_again_changes_it_instead_of_adding_one(company: Company) -> None:
    company.put("anna", "ziele/messe/ziel.md", NEWSLETTER_GOAL)
    company.goals.of("anna")

    company.put("anna", "ziele/messe/ziel.md", NEWSLETTER_GOAL.replace("active", "paused"))

    assert [(goal.slug, goal.status) for goal in company.goals.of("anna")] == [("messe", "paused")]


def test_broken_format_is_repaired_once_the_bot_is_done(company: Company) -> None:
    slug = company.goals.create("anna", WANTED).slug
    path = company.goals.folders("anna")[slug] / "ziel.md"
    broken = company.stored(slug).replace("updated: 2026-11-23", "updated: 2026-11-24 (Entwurf)")
    path.write_text(broken, encoding="utf-8")

    company.working.add("anna")
    assert company.goals.of("anna")[0].updated == "2026-11-24"
    assert company.stored(slug) == broken

    company.working.clear()
    company.goals.of("anna")
    assert "updated: 2026-11-24\n" in company.stored(slug)


# --- Löschen ---


def test_deleted_goal_leaves_nothing_behind(company: Company) -> None:
    slug = company.goals.create("anna", WANTED).slug
    company.put("anna", f"memories/user/projects/{slug}.md", "# Projekt\n\n- Notiz\n")
    company.report("anna", slug)

    company.goals.delete(slug)

    assert company.goals.of("anna") == []
    assert company.reports("anna", slug) == []
    assert not (projects_dir(company.workspace("anna")) / f"{slug}.md").exists()
    assert company.goals.create("ben", WANTED).slug == slug


def test_goals_of_a_deleted_bot_are_deleted(company: Company) -> None:
    slug = company.goals.create("anna", WANTED).slug
    other = company.goals.create("ben", WANTED)

    company.goals.forget_bot("anna")

    assert company.goals.of("anna") == []
    assert not (company.folder / "ziele" / slug).exists()
    assert company.goals.of("ben") == [other]
