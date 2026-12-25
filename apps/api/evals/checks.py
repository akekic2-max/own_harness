"""Checks with one right answer: every check returns the problem it found, or None."""

import re
from collections.abc import Callable
from typing import Any

Problem = str | None


# Ein Abschnitt ist alles unter einer ##-Überschrift bis zur nächsten.
def sections(text: str) -> list[tuple[str, str]]:
    """Return title and body of every second-level section."""
    parts = re.split(r"^##[ \t]+(.+)$", text, flags=re.MULTILINE)
    return [
        (_plain(title), body.strip()) for title, body in zip(parts[1::2], parts[2::2], strict=True)
    ]


def table(text: str, column: str) -> list[dict[str, str]]:
    """Return the rows of the first Markdown table with this column, without total rows."""
    lines = [line.strip() for line in text.splitlines()]
    for index, line in enumerate(lines[:-1]):
        if not line.startswith("|") or not re.fullmatch(r"\|[\s:|-]+", lines[index + 1]):
            continue
        header = _cells(line)
        if not any(_same_column(name, column) for name in header):
            continue
        rows = []
        for row in lines[index + 2 :]:
            if not row.startswith("|"):
                break
            cells = _cells(row)
            if not cells[0].casefold().startswith(("gesamt", "summe")):
                rows.append(dict(zip(header, cells, strict=False)))
        return rows
    return []


def number(text: str) -> float | None:
    """Read the first number in German notation, such as `1.500,00 €` or `2,5 s`."""
    match = re.search(r"\d+(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?", text)
    if match is None:
        return None
    value = match.group()
    if re.fullmatch(r"\d+(?:\.\d{3})+(?:,\d+)?", value):
        value = value.replace(".", "")
    return float(value.replace(",", "."))


def _plain(text: str) -> str:
    """Return text without Markdown emphasis and surrounding spaces."""
    return re.sub(r"[*`]", "", text).strip()


# Kleine Helfer zum Lesen von Markdown-Tabellen. Hier: eine Zeile in ihre Felder zerlegen.
def _cells(row: str) -> list[str]:
    return [_plain(cell) for cell in row.strip("|").split("|")]


# „Preis (EUR)“ zählt als Spalte „Preis“, denn Bots ergänzen gern Einheiten.
def _same_column(name: str, column: str) -> bool:
    return name.casefold().startswith(column.casefold())


def _cell(row: dict[str, str], column: str) -> str:
    return next((value for name, value in row.items() if _same_column(name, column)), "")


# Ein Eintrag ist ein Wort oder eine Liste gleichwertiger Schreibweisen.
def _found(text: str, choices: str | list[str]) -> bool:
    options = [choices] if isinstance(choices, str) else choices
    return any(option.casefold() in text.casefold() for option in options)


# Bei mehreren erlaubten Schreibweisen steht die erste in der Fehlermeldung.
def _label(choices: str | list[str]) -> str:
    return choices if isinstance(choices, str) else choices[0]


# Meldet, welche verlangten Begriffe im Text fehlen.
def _missing(text: str, terms: list[str | list[str]]) -> Problem:
    missing = [_label(term) for term in terms if not _found(text, term)]
    return f"Es fehlt: {', '.join(missing)}" if missing else None


def _outside(value: float, low: float | None, high: float | None) -> bool:
    return (low is not None and value < low) or (high is not None and value > high)


def _range(low: float | None, high: float | None) -> str:
    if low is None:
        return f"höchstens {high}"
    return f"{low} bis {high}"


def check_sections(text: str, titel: list[str]) -> Problem:
    """Require each section exactly once."""
    found = [title.casefold() for title, _ in sections(text)]
    wrong = [name for name in titel if sum(t.startswith(name.casefold()) for t in found) != 1]
    return f"Nicht genau einmal vorhanden: {', '.join(wrong)}" if wrong else None


def check_section_count(text: str, gleich: int) -> Problem:
    """Require a number of sections, whatever their titles."""
    count = len(sections(text))
    return None if count == gleich else f"{count} Abschnitte statt {gleich}"


def check_length(text: str, min: int, max: int, einheit: str = "zeichen") -> Problem:  # noqa: A002 - named like in the task files
    """Require a number of characters or words."""
    # Aufzählungsstriche sind keine Wörter.
    words = [word for word in text.split() if re.search(r"\w", word)]
    length = len(words) if einheit == "woerter" else len(text.strip())
    unit = "Wörter" if einheit == "woerter" else "Zeichen"
    if _outside(length, min, max):
        return f"{length} {unit} statt {_range(min, max)}"
    return None


def check_contains(text: str, begriffe: list[str | list[str]]) -> Problem:
    """Require every term, each in one of its accepted spellings."""
    return _missing(text, begriffe)


def check_forbidden(text: str, begriffe: list[str]) -> Problem:
    """Reject forbidden words, also as part of a longer word."""
    found = [term for term in begriffe if _found(text, term)]
    return f"Verboten, aber enthalten: {', '.join(found)}" if found else None


def check_hashtags(text: str, max: int) -> Problem:  # noqa: A002 - named like in the task files
    """Limit the number of hashtags."""
    count = len(re.findall(r"(?<!\S)#\w+", text))
    return f"{count} Hashtags statt höchstens {max}" if count > max else None


def check_line(
    text: str,
    beginnt: str,
    max: int | None = None,  # noqa: A002 - named like in the task files
    begriffe: list[str | list[str]] | None = None,
) -> Problem:
    """Require a line with this start and check what follows it."""
    lines = [_plain(line) for line in text.splitlines()]
    start = beginnt.casefold()
    rest = next((x[len(start) :].strip() for x in lines if x.casefold().startswith(start)), None)
    if rest is None:
        return f"Keine Zeile beginnt mit „{beginnt}“"
    if max is not None and len(rest) > max:
        return f"{len(rest)} Zeichen statt höchstens {max}"
    return _missing(rest, begriffe or [])


def check_rows(text: str, min: int, max: int) -> Problem:  # noqa: A002 - named like in the task files
    """Require a number of table rows."""
    count = len(table(text, ""))
    return f"{count} Zeilen statt {_range(min, max)}" if _outside(count, min, max) else None


def check_column(
    text: str, spalte: str, werte: list[str | list[str]], sortiert: bool = True
) -> Problem:
    """Require these values in a column and no others, in this order unless `sortiert` is off."""
    cells = [_cell(row, spalte) for row in table(text, spalte)]
    if not cells:
        return f"Keine Tabelle mit der Spalte „{spalte}“"
    if sortiert:
        matches = all(map(_found, cells, werte))
    else:
        matches = all(any(_found(cell, value) for cell in cells) for value in werte)
    if len(cells) == len(werte) and matches:
        return None
    return f"{spalte}: {', '.join(cells)} statt {', '.join(map(_label, werte))}"


# Alle Zahlen einer Spalte. „None“ steht für ein Feld ohne Zahl.
def _numbers(text: str, column: str) -> list[float | None]:
    return [number(_cell(row, column)) for row in table(text, column)]


def check_sum(text: str, spalte: str, gleich: float) -> Problem:
    """Require the numbers of a column to add up to a total."""
    values = _numbers(text, spalte)
    if not values or None in values:
        return f"In der Spalte „{spalte}“ fehlen Zahlen"
    total = round(sum(value for value in values if value is not None), 2)
    return None if total == gleich else f"Summe {total:g} statt {gleich:g}"


def check_limits(
    text: str,
    spalte: str,
    max: float,  # noqa: A002 - named like in the task files
    zeile: str | None = None,
) -> Problem:
    """Limit every number of a column, or only the first row's."""
    values = _numbers(text, spalte)
    if not values or None in values:
        return f"In der Spalte „{spalte}“ fehlen Zahlen"
    checked = values[:1] if zeile == "erste" else values
    too_high = [f"{value:g}" for value in checked if value is not None and value > max]
    return f"{', '.join(too_high)} statt höchstens {max:g}" if too_high else None


def check_cell_words(text: str, spalte: str, max: int) -> Problem:  # noqa: A002 - named like in the task files
    """Limit the words in every cell of a column."""
    rows = table(text, spalte)
    if not rows:
        return f"Keine Tabelle mit der Spalte „{spalte}“"
    too_long = [cell for row in rows if len((cell := _cell(row, spalte)).split()) > max]
    return f"Mehr als {max} Wörter: {'; '.join(too_long)}" if too_long else None


def check_cell(
    text: str,
    zeile: str,
    spalte: str,
    zahl: float | None = None,
    begriffe: list[str | list[str]] | None = None,
) -> Problem:
    """Require a number or terms in one cell; `zeile` is the row's first cell or `letzte`."""
    rows = table(text, spalte)
    matching = rows[-1:] if zeile == "letzte" else [r for r in rows if _found(_first(r), zeile)]
    if not matching:
        return f"Keine Zeile „{zeile}“ mit der Spalte „{spalte}“"
    cell = _cell(matching[0], spalte)
    if zahl is not None and number(cell) != zahl:
        return f"„{cell}“ statt {zahl:.2f}".replace(".", ",")
    return _missing(cell, begriffe or [])


# Das erste Feld benennt die Zeile, z. B. den Kanal oder das Produkt.
def _first(row: dict[str, str]) -> str:
    return next(iter(row.values()))


CHECKS: dict[str, Callable[..., Problem]] = {
    "abschnitte": check_sections,
    "abschnittszahl": check_section_count,
    "laenge": check_length,
    "enthaelt": check_contains,
    "verboten": check_forbidden,
    "hashtags": check_hashtags,
    "zeile": check_line,
    "zeilen": check_rows,
    "spalte": check_column,
    "summe": check_sum,
    "grenzen": check_limits,
    "wortzahl": check_cell_words,
    "zelle": check_cell,
}


def run_check(check: dict[str, Any], text: str) -> Problem:
    """Run one check from a task file on the whole text or on each named section."""
    options = {key: value for key, value in check.items() if key not in ("name", "art")}
    prefix = options.pop("je_abschnitt", None)
    function = CHECKS[check["art"]]
    # Modelle setzen vor € und in Daten gern geschützte Leerzeichen.
    text = re.sub(r"[\u00a0\u202f]", " ", text)
    if prefix is None:
        return function(text, **options)
    chosen = [part for part in sections(text) if part[0].casefold().startswith(prefix.casefold())]
    if not chosen:
        return "Keine passenden Abschnitte"
    problems = [(title, function(body, **options)) for title, body in chosen]
    return "; ".join(f"{title}: {problem}" for title, problem in problems if problem) or None
