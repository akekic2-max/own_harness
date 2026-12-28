"""Read values from the Windows registry."""


# Fehlt ein Eintrag, gibt es ihn auf diesem Gerät nicht, das ist kein Fehler. Pfade stehen dort oft
# mit Platzhaltern wie „%USERPROFILE%“, deshalb setzt Windows sie hier gleich ein.
def read_text(place: int, key: str, name: str) -> str | None:
    """Return a text value, or None when there is none."""
    import winreg

    try:
        with winreg.OpenKey(place, key) as opened:
            return winreg.ExpandEnvironmentStrings(winreg.QueryValueEx(opened, name)[0])
    except OSError:
        return None
