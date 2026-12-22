# Remote MCP & REST Worker

Stateless Cloudflare Worker that exposes the repository's MCP adapters over HTTP. It runs the same pure `logic.ts` functions as the browser tools and the local stdio server. The main site stays on Static Assets; this Worker is deployed separately on `api.pravinbuilds.dev` and `mcp.pravinbuilds.dev`.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/` | Service metadata and endpoint links |
| `GET` | `/health` | Liveness check with tool count |
| `GET` | `/openapi.json` | Generated OpenAPI 3.1 document |
| `POST` | `/mcp` | Stateless Streamable HTTP MCP (JSON-RPC 2.0) |
| `POST` | `/v1/<slug>` | One JSON endpoint per remote-capable tool |

Supported MCP methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, and `tools/call`. Notifications receive `202 Accepted`. Batch JSON-RPC is rejected.

Only tools with `exposure: "remote-and-stdio"` or `"server-assisted"` are registered. `scripts/generate-mcp-registry.mjs` writes the gitignored `workers/mcp-api/src/registry.generated.ts` file from `src/tools/*/mcp.ts`; `stdio-only` tools are excluded automatically.

## Limits and security

- **Transport cap:** 320 KB (`MAX_HTTP_BODY_BYTES`). `Content-Length` is checked before reading; streaming reads stop at the cap. Each adapter still enforces its own decoded-input cap (128–256 KB today).
- **Content type:** POST bodies must be `application/json`.
- **CORS:** exact-match allowlist from `ALLOWED_ORIGINS`, defaulting to `https://pravinbuilds.dev` and `https://www.pravinbuilds.dev`. No credentials.
- **Rate limiting:** the `MCP_RATE_LIMITER` binding allows 60 requests per minute per IP and route bucket. Add a zone-level WAF rate limit for `/mcp` and `/v1/*` as the primary guard.
- **No input logging:** the Worker does not log request bodies or headers.
- **No outbound fetches:** every remote adapter today is a pure parser or generator. A future `server-assisted` adapter that calls `fetch()` must add protocol and private-IP blocking plus a timeout before it is registered.
- **No secrets:** do not add tools that accept signing secrets, cookies, or multi-megabyte files; those belong in `packages/mcp-stdio`.

## Local development

```sh
corepack pnpm mcp:api:dev
```

Then call the Worker:

```sh
curl http://localhost:8787/health
curl http://localhost:8787/openapi.json
curl -X POST http://localhost:8787/v1/json-formatter \
  -H "content-type: application/json" \
  -d '{"json":"{\"b\":2,\"a\":1}","indent":0,"sortKeys":true}'
```

MCP smoke test:

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Run the tests with `corepack pnpm test` (worker files live in `workers/mcp-api/src/*.test.ts`). Bundle without deploying:

```sh
corepack pnpm mcp:api:dry-run
```

## Deployment

1. Confirm `pravinbuilds.dev` is in the target Cloudflare account and add `api` and `mcp` DNS records by deploying the custom domains in `wrangler.jsonc`.
2. Add repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
3. Deploy the Worker with `corepack pnpm mcp:api:deploy` or run the **Deploy MCP API Worker** workflow.
4. Add repository variables `PUBLIC_MCP_SERVER_URL=https://mcp.pravinbuilds.dev` and `PUBLIC_MCP_API_URL=https://api.pravinbuilds.dev`.
5. The next site build includes the remote endpoints in `/llms.txt`. Until those variables are set, `/llms.txt` documents only the local stdio server, so the site never advertises an endpoint that is not deployed.

### Zone-level WAF rule

The Worker binding is per-location and fails open if unavailable. Add a Cloudflare WAF rate limiting rule for the zone:

- Match: `http.host in {"api.pravinbuilds.dev" "mcp.pravinbuilds.dev"} and (http.request.uri.path eq "/mcp" or starts_with(http.request.uri.path, "/v1/"))`
- Rate: 60 requests per minute per IP
- Action: block with a short duration

Keep `/health` and `/openapi.json` out of the strict rule so health checks and schema fetches stay cheap.

## Adding a tool

1. Add `src/tools/<slug>/mcp.ts` with a remote exposure and a byte cap no larger than 256 KB.
2. Run `pnpm test`; `scripts/generate-mcp-registry.mjs` regenerates the gitignored `workers/mcp-api/src/registry.generated.ts` automatically and `registry.test.ts` cross-checks it against every discovered remote adapter.
3. Redeploy the Worker. The deploy workflow watches adapter and contract changes, and Wrangler's `build.command` regenerates `registry.generated.ts` before bundling.
