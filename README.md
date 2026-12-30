<div align="center">
  <img src="apps/web/app/icon.png" alt="Logo der Marketing Harness" width="96">
  <h1>Marketing Harness</h1>
  <p><strong>Eigene KI-Agents fürs Marketing, auf deinem Gerät oder einem Server fürs Team.</strong></p>
</div>

![Oberfläche der Marketing Harness mit Kampagnen-, Konkurrenz- und Visuals-Agent](apps/docs/oberflaeche.png)

In der Marketing Harness arbeitet jede Person mit ihren eigenen Bots, zum Beispiel für Kampagnen,
Konkurrenzanalyse oder Bilder. Die Bots kennen Marke und Dokumente der Firma und arbeiten auf Ziele hin.
Bevor sie in einer verbundenen App etwas senden oder ändern, fragen sie nach.

## Was sie kann

- **Eigene Bots:** beschreiben, was ein Bot tun soll, Entwurf prüfen, fertig.
- **Wissen:** Marke, Regeln und Dokumente gelten für alle Bots gemeinsam.
- **Ziele:** Bots arbeiten täglich an ihren Zielen weiter und melden sich, wenn sie eine Antwort brauchen.
- **Freigaben:** Aktionen in verbundenen Apps erlaubst, änderst oder lehnst du vorher ab.
- **Apps:** weitere Werkzeuge über MCP anbinden.
- **Gruppenchats:** mehrere Bots in einem Gespräch.
- **Team:** auf einem Server hat jede Person ihren eigenen Zugang und ihre eigenen Chats.

## Installieren

Du brauchst nur einen API-Schlüssel von OpenCode, Anthropic oder Google (Gemini). Du trägst ihn beim
ersten Start ein.

**Windows** (PowerShell oder Eingabeaufforderung):

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps/install-device.ps1 | iex"
```

**Mac und Linux** (Terminal):

```bash
curl -fsSL https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps/install-device.sh | sh
```

Danach läuft sie unter http://localhost:3000. Server, Updates und alles Weitere stehen in der
[Anleitung](apps/README.md).

## Was wo liegt

| Ordner | Inhalt |
|---|---|
| [`apps/`](apps/README.md) | die Marketing Harness: Agent, Oberfläche, Windows-App und Installation |
| `libs/`, `examples/` | Deep Agents von LangChain, unverändert |

Stand und nächste Schritte: [Plan](apps/docs/plan.md).

## Grundlage und Lizenz

Die Marketing Harness ist ein Fork von [Deep Agents](https://github.com/langchain-ai/deepagents) von
LangChain und nutzt es als Motor für ihre Bots. Sie ist kein Produkt von LangChain. Deep Agents steht
unter der [MIT-Lizenz](LICENSE), Copyright (c) LangChain, Inc.
