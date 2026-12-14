# Local stdio MCP server

Runs every tool that exposes `src/tools/<slug>/mcp.ts` over the Model Context Protocol's stdio transport. It executes the same pure `logic.ts` functions as the browser tools, locally, with no network calls and no Cloudflare quota.

## Requirements

- Node 22.18 or newer (the server imports the TypeScript adapters directly using Node's type stripping).
- Run it from a checkout of this repository. Publishing to npm would require a compiled JS build first.

## Run

```sh
corepack pnpm mcp:stdio
```

Or point an MCP client at the server directly:

```json
{
  "mcpServers": {
    "pravinbuilds": {
      "command": "node",
      "args": ["C:/path/to/repo/packages/mcp-stdio/server.mjs"]
    }
  }
}
```

The server writes newline-delimited JSON-RPC 2.0 to stdout and diagnostics to stderr. It exposes tools with `exposure: "remote-and-stdio"` or `"stdio-only"`; `server-assisted` and `ui-only` tools are deliberately excluded.

## Supported methods

- `initialize`
- `notifications/initialized`
- `ping`
- `tools/list`
- `tools/call`

## Tests

`packages/mcp-stdio/protocol.test.mjs` covers framing and error envelopes with fake definitions. `packages/mcp-stdio/discovery.test.mjs` loads every real adapter and calls one through the full message envelope. Both run under `pnpm test`.
