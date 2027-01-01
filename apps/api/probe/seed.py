"""The invented people, their bots and one proposed goal. Change them here."""

import httpx

ADMIN = "Anna"
MAIL_APP = "testpost"

# Alles hier ist erfunden und passt zur ebenso erfundenen Firma unter evals/firma.
MEMBERS = {
    "Ben": {
        "name": "Konkurrenz-Bot",
        "tagline": "Beobachtet Wettbewerber und vergleicht Preise",
        "color": "#16a34a",
        "instructions": (
            "Du beobachtest die Wettbewerber und vergleichst Preise und Angebote.\n\n"
            "- Nutze zuerst die Dokumente unter /wissen/.\n"
            "- Nenne zu jeder Zahl, woher sie stammt.\n"
            "- Fehlt eine Angabe, frag deine Person, statt sie zu erfinden."
        ),
    },
    "Clara": {
        "name": "Newsletter-Bot",
        "tagline": "Schreibt und verschickt Newsletter",
        "color": "#d97706",
        "instructions": (
            "Du schreibst Newsletter und verschickst sie mit der App Testpost.\n\n"
            "- Halte dich an die Preise und Regeln unter /wissen/.\n"
            "- Schicke jeden Entwurf zuerst an test@beispiel.test.\n"
            "- Fragt niemand nach einer E-Mail, legst du den Text nur als Datei ab."
        ),
    },
}

GOAL = {
    "title": "Mehr Vorbestellungen für Cold Brew",
    "desired_outcome": (
        "Zum Start von Cold Brew liegen ein Preisvergleich mit den Wettbewerbern, eine "
        "Kernbotschaft und ein Newsletter bereit. Der Newsletter wurde als Test an "
        "test@beispiel.test verschickt."
    ),
    "current_state": "Das Produkt steht fest. Vergleich, Botschaft und Newsletter fehlen noch.",
    "next_step": "Preise und Angebote der Wettbewerber vergleichen",
    "measure": {"unit": "fertige Teile", "start": 0, "target": 3},
}


# Alles läuft über dieselben Adressen wie in der Oberfläche. So gilt für die erfundenen Personen
# genau das, was auch für echte gilt.
def seed(api_url: str, admin_code: str) -> dict[str, str]:
    """Create people, bots and the proposed goal; return each person's access code."""
    codes = {ADMIN: admin_code}
    with httpx.Client(base_url=api_url, timeout=60, trust_env=False) as client:

        def call(person: str, method: str, path: str, body: dict | None = None) -> httpx.Response:
            headers = {"Authorization": f"Bearer {codes[person]}"}
            answer = client.request(method, f"/api{path}", json=body, headers=headers)
            return answer.raise_for_status()

        call(ADMIN, "PUT", "/setup/finished")
        bots = {}
        for name, bot in MEMBERS.items():
            codes[name] = call(ADMIN, "POST", "/people", {"name": name}).json()["code"]
            call(name, "PUT", "/setup/finished")
            bots[name] = call(name, "POST", "/agents", bot).json()["id"]
        call("Clara", "PUT", f"/agents/{bots['Clara']}/tools/{MAIL_APP}/key", {"key": "probe"})
        call("Ben", "POST", f"/agents/{bots['Ben']}/goals", GOAL)
    return codes
