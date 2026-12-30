<div align="center">
  <img src="apps/web/app/icon.png" alt="Marketing Harness logo" width="96">
  <h1>Marketing Harness</h1>
  <p>English · <a href="README.de.md">Deutsch</a></p>
  <p><strong>Your own AI agents for marketing, on your device or on a server for your team.</strong></p>
</div>

![The Marketing Harness interface with a campaign, a competitor and a visuals agent](apps/docs/oberflaeche-en.png)

In the Marketing Harness, everyone works with their own bots, for example for campaigns, competitor
analysis or images. The bots know your company's brand and documents and work towards goals. Before they
send or change anything in a connected app, they ask you first, unless you have allowed that action
permanently.

## What it can do

- **Your own bots:** describe what a bot should do, check the draft, done.
- **Knowledge:** brand, rules and documents are shared by all bots.
- **Goals:** bots keep working on their goals every day and get in touch when they need an answer.
- **Approvals:** you allow, edit or reject actions in connected apps before they happen.
- **Apps:** connect more tools through MCP.
- **Group chats:** several bots in one conversation.
- **Team:** on a server, everyone has their own access and their own chats.

The interface is available in English and German.

## Install

All you need is an API key from OpenCode, Anthropic or Google (Gemini). You enter it when you start the
app for the first time.

**Windows** (PowerShell or Command Prompt):

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps/install-device.ps1 | iex"
```

**Mac and Linux** (terminal):

```bash
curl -fsSL https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps/install-device.sh | sh
```

It then runs at http://localhost:3000. Servers, updates and everything else are covered in the
[guide](apps/README.md) (in German).

## What is where

| Folder | Contents |
|---|---|
| [`apps/`](apps/README.md) | the Marketing Harness: agent, interface, Windows app and installation |
| `libs/`, `examples/` | Deep Agents by LangChain, unchanged |

Status and next steps: [plan](apps/docs/plan.md) (in German).

<sub>Built on [Deep Agents](https://github.com/langchain-ai/deepagents) by LangChain ([MIT license](LICENSE)).</sub>
