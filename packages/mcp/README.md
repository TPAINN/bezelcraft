# bezelcraft-mcp

A local MCP server for [bezelcraft](https://www.npmjs.com/package/bezelcraft). An agent can find a device, render a mockup from screenshots in your project, look at a small preview and list the credits. It uses standard input and output, opens no port and makes no network requests.

```json
{
  "mcpServers": {
    "bezelcraft": { "command": "npx", "args": ["-y", "bezelcraft-mcp", "--root", "C:/path/to/your/project"] }
  }
}
```

`--root` is the only folder it can read or write. Tools: `search_assets`, `inspect_asset`, `list_presets`, `render_mockup`, `render_recipe`, `fetch_asset`, `validate_asset`, `get_credits`. MIT licence.
