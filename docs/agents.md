---
title: Use with agents
description: Give Claude Code, Codex and other agents the Bezelcraft skill or MCP server.
order: 2
---

# Use with agents

There are two ways, and they do the same work. Use the skill if your agent can run commands. Use the MCP server if it cannot, or if you want its file access limited to one folder.

Bezelcraft never edits your agent's settings. You add these yourself.

## The skill

[`skills/bezelcraft`](../skills/bezelcraft/SKILL.md) follows the open [Agent Skills](https://agentskills.io) format. Run this in your own project, and adjust the path if the clone is not next to it. Claude Code reads `.claude/skills`:

```powershell
Copy-Item -Recurse ../bezelcraft/skills/bezelcraft .claude/skills/bezelcraft
```

Codex reads `.agents/skills`:

```powershell
Copy-Item -Recurse ../bezelcraft/skills/bezelcraft .agents/skills/bezelcraft
```

Then ask for what you want, for example: "Capture the home page on a phone and a laptop and make a hero image for the README."

On Windows, keep the project in an ordinary folder. Codex's sandbox does not let Node.js read projects under `AppData`.

The skill tells the agent to look at the picture before reporting, to keep private data out of screenshots, and to ask before capturing a site that is not on your computer.

## The MCP server

The server speaks MCP over standard input and output. It opens no port. Until the packages are published, point your client at a clone:

```json
{
  "mcpServers": {
    "bezelcraft": {
      "command": "node",
      "args": ["C:/path/to/bezelcraft/packages/mcp/dist/main.js", "--root", "C:/path/to/your/project"]
    }
  }
}
```

Run `npm run build` in the clone first. `--root` is the only folder the tools can read or write. The server refuses to use your home folder or a drive root. A tool call that runs longer than two minutes stops with `E_TIMEOUT`; add `"--timeout", "300"` to allow five.

| Tool | What it does |
|---|---|
| `search_assets` | Find devices by word, category, licence, format or size |
| `inspect_asset` | Screens, capture size, files and licence of one device |
| `list_presets` | Scenes and the screens each one takes |
| `render_mockup` | Render from screenshots, with an optional small preview for the agent to look at |
| `render_recipe` | Render a saved recipe |
| `fetch_asset` | Save a frame, mask or model into the project |
| `validate_asset` | Check a model, recipe, device or preset file |
| `get_credits` | Licence and credit lines |

Page capture is deliberately not a tool: an MCP server that opens addresses chosen by a model is a risk. Agents that can run commands can use `bezelcraft capture`, which reaches only this computer unless a person allows a site by name.

## Commands without a conversation

Every command accepts `--json` and prints exactly one object:

```json
{ "ok": false, "error": { "code": "E_NOT_FOUND", "message": "No device \"phone-slm\"", "hint": "Did you mean phone-slim?" } }
```

There are no prompts. Each error code has its own exit status, listed in [Commands](commands.md).

Static copies for tools that only read the web are at `llms.txt`, `catalog/registry.json` and `catalog/pages/1.json` on the gallery site.
