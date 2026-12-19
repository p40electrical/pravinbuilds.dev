# MCP & API Migration and Architecture Plan

Source of truth for exposing utility tools to LLMs and programmatic callers via the Model Context Protocol (MCP) and HTTP APIs without compromising per-tool privacy or exhausting the Cloudflare Free tier.

---

## 0. Architecture & Cloudflare Free-Tier Constraints

The main site (`pravinbuilds.dev`) is built with Astro static output (`output: "static"` in `astro.config.mjs`) and deployed via `wrangler.jsonc` as Cloudflare Workers Static Assets (`"directory": "./dist"`).

### Free-Tier Limits That Shape the Design
- **Static Assets:** Direct static file requests are free and unlimited (up to 20,000 files, 25 MiB per file) and do not count toward Worker invocations.
- **Worker Invocations:** 100,000 requests/day shared across all Workers on the Cloudflare account (resets at `00:00 UTC`); exceeding the limit returns `429`.
- **Worker CPU Time:** 10 ms active compute time per invocation (network `fetch()` wait time is excluded from CPU time).
- **Worker Memory & Subrequests:** 128 MB RAM per isolate, 50 subrequests per invocation (6 simultaneous).

### Non-Negotiable Architectural Rules
1. **Keep `pravinbuilds.dev` 100% Static Assets:** Do not attach a Worker `main` entrypoint or `run_worker_first` to the root site `wrangler.jsonc`. Static page views and bot 404 scans must never wake a Worker or consume the 100,000/day account quota.
2. **Isolate Remote Endpoints on a Dedicated Worker & Subdomain:** Host remote MCP and REST endpoints in a separate Worker (`workers/mcp-api` on `mcp.pravinbuilds.dev` / `api.pravinbuilds.dev`).
3. **Provide Dual Surfaces From Pure `logic.ts`:**
   - **Local `stdio` MCP Server (`packages/mcp-stdio`):** Runs locally via `npx` / CLI for Claude Desktop, Cursor, and other local MCP clients. Zero Cloudflare quota usage, no 10 ms CPU cap, and sensitive payloads never leave the user's machine.
   - **Remote Stateless Worker (`workers/mcp-api`):** Exposes Stateless Streamable HTTP MCP (`POST /mcp`), JSON REST endpoints (`/v1/<slug>`), and `/openapi.json` with strict payload caps (`128–256 KB` on the Free tier) and Cloudflare WAF Rate Limiting.
4. **Never Bundle MCP/Server Code Into Browser Islands:** `Tool.tsx`, `ToolRunner.tsx`, and Astro layouts must never import `mcp.ts`, MCP SDKs, or server runtime dependencies.

---

## 1. Per-Tool Exposure Classification

Every tool must be classified into one of four exposure modes based on data sensitivity, CPU cost, and network requirements:

| Mode | When to Use | Where It Runs | Examples |
| --- | --- | --- | --- |
| `remote-and-stdio` | Deterministic, stateless, text/JSON input, low CPU (`< 10 ms` at capped size), rarely contains secrets. | Local `stdio` MCP + Remote Worker (`/mcp`, `/v1/<slug>`) | `json-formatter`, `json-to-zod`, `json-to-openapi`, `cors-preflight-tester` |
| `stdio-only` | Inputs commonly contain secrets/credentials/cookies, or payloads are routinely multi-MB and would hit the 10 ms Worker CPU limit. | Local `stdio` MCP only (never hosted on Free-tier remote Worker) | `webhook-hmac-verifier`, `har-to-curl` |
| `server-assisted` | Tool requires server-side network I/O blocked in browsers by CORS/TCP (live HTTP probes, DNS, TLS inspection). | Remote Worker (`/mcp`, `/v1/<slug>`) + Web UI calls Worker (`execution: "server-assisted"` in `meta.ts`) + optional `stdio` | Live HTTP/CORS header prober, DNS/TLS checker |
| `ui-only` | Interactive visual builders, Canvas/DOM/PDF/media-heavy tools where an LLM tool call adds no meaningful value. | Browser UI only | Visual color/layout pickers, binary canvas editors |

### Privacy Consistency Rule
- Keeping `src/tools/<slug>/logic.ts` local in the browser UI means the web tool page retains `execution: "local"` in `meta.ts` and its truthful `privacyNote`.
- Any web tool whose UI calls `workers/mcp-api` must declare `execution: "server-assisted"` in `meta.ts` and state exactly what leaves the device.
- `/llms.txt` (`src/pages/llms.txt.ts`) and API/MCP documentation must clearly distinguish local `stdio` execution from remote stateless Cloudflare Worker execution.

---

## 2. Decentralized Tool Adapter Contract (`mcp.ts`)

Each MCP/API-enabled tool adds a self-contained `src/tools/<slug>/mcp.ts` alongside `meta.ts` and `logic.ts`.

### Required Design Principles
1. **Zero Duplicated Business Logic:** `mcp.ts` validates/normalizes arguments and delegates directly to exported pure functions in `./logic`.
2. **LLM-Friendly Return Shape:** Return structured `{ ok: true, data, stats? } | { ok: false, error, line?, column? }` payloads (serializable JSON, concise error messages so LLMs can self-correct).
3. **Explicit Metadata & Guardrails:** Each `mcp.ts` descriptor declares:
   - `name`: `snake_case` tool name matching the slug (e.g. `json_to_zod`).
   - `slug`: matching `meta.ts` slug.
   - `description`: crisp one-to-two sentence LLM tool description stating inputs, outputs, and limits.
   - `exposure`: `"remote-and-stdio" | "stdio-only" | "server-assisted"`.
   - `maxInputBytes`: explicit byte cap enforced before parsing (default `131072`–`262144` bytes for `remote-and-stdio` on the Free tier; higher or configurable for `stdio-only`).
   - `inputSchema`: JSON Schema object (draft 2020-12 compatible) for MCP `tools/list` and OpenAPI generation.
   - `annotations`: MCP hints (`readOnlyHint: true`, `idempotentHint: true`, `openWorldHint: false` for deterministic tools; `openWorldHint: true` for network probers).
   - `execute(input)`: async or sync handler calling `./logic`.

---

## 3. Tool Inventory & Target Exposure (20 Tools)

All 20 tools in `src/tools/` have pure TypeScript `logic.ts` modules with zero React/DOM imports (`webhook-hmac-verifier` uses standard Web Crypto `crypto.subtle`, which works in browsers, Node.js, and Cloudflare Workers). The first 7 now ship `mcp.ts` adapters; the remaining 13 are classified for later batches.

### Existing Tool Inventory & Target Exposure

| # | Slug | Primary `logic.ts` Entrypoint | Target `exposure` | Remote Cap (`maxInputBytes`) | Migration Rationale | Phase |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `json-formatter` | `formatJson` | `remote-and-stdio` | `262144` (256 KB) | Pure deterministic parse/format/repair diagnostics; fast on small-to-medium payloads. | Phase 1 |
| 2 | `json-to-zod` | `generateZodSchema` | `remote-and-stdio` | `131072` (128 KB) | High-value LLM codegen tool (multi-sample inference, Zod v3/v4 output). | Phase 1 |
| 3 | `json-schema-to-ts` | `convertJsonSchemaToTs` | `remote-and-stdio` | `131072` (128 KB) | Deterministic TypeScript interface generation from JSON Schema. | Phase 1 |
| 4 | `json-to-openapi` | `buildSpecText` / `generateOpenApiSpec` | `remote-and-stdio` | `131072` (128 KB) | Multi-sample NDJSON to OpenAPI 3.1 YAML/JSON spec generation. | Phase 1 |
| 5 | `json-api-diff-ignore-keys` | `diffJson` | `remote-and-stdio` | `131072` (128 KB) | Structural JSON diff with glob key ignoring; ideal for agent API contract checks. | Phase 1 |
| 6 | `cache-control-parser` | `analyzeCacheControl` | `remote-and-stdio` | `32768` (32 KB) | Tiny header string input, RFC-compliant freshness/CDN diagnostics. | Phase 1 |
| 7 | `rfc9457-error-builder` | `buildProblem` | `remote-and-stdio` | `65536` (64 KB) | Tiny JSON input, RFC 9457 Problem Details validation and generation. | Phase 1 |
| 8 | `curl-to-javascript-fetch` | `convertCurl` | `remote-and-stdio` | `65536` (64 KB) | Deterministic command parser; warn in schema description not to pass live production tokens to remote endpoint. | Phase 2 |
| 9 | `cors-preflight-tester` | `simulateCors` | `remote-and-stdio` | `65536` (64 KB) | Offline WHATWG Fetch Standard rules engine; candidate for optional future `server-assisted` live OPTIONS mode. | Phase 2 |
| 10 | `graphql-query-inspector` | `inspectGraphQL` | `remote-and-stdio` | `131072` (128 KB) | Pure parser/printer/metrics/variable checker; enforce depth & node limits against 10 ms CPU cap. | Phase 2 |
| 11 | `postman-to-http` | `convertCollection` | `remote-and-stdio` | `262144` (256 KB) | Collection JSON to `.http` converter; cap collection size to stay under 10 ms CPU. | Phase 2 |
| 12 | `webhook-hmac-verifier` | `verifySignature` | `stdio-only` | N/A (`stdio`) | Inputs contain webhook signing secrets (`whsec_*`); keep execution on the user's machine via local `stdio` MCP. | Phase 3 |
| 13 | `har-to-curl` | `parseHar` + `filterEntries` + `entriesToCurlScript` | `stdio-only` | N/A (`stdio`) | HAR exports routinely contain `Authorization` headers/cookies and multi-MB bodies that exceed 10 ms Worker CPU. | Phase 3 |
| 14 | `csv-to-sql-insert` | `convertCsv` | `remote-and-stdio` | `131072` (128 KB) | CSV to batched INSERT statements; cap rows so parsing and escaping stay under 10 ms CPU. | Phase 2 |
| 15 | `ndjson-to-json` | `convertNdjsonToJson` | `remote-and-stdio` | `262144` (256 KB) | Line-oriented parser with per-line errors; the remote cap keeps record counts bounded. | Phase 2 |
| 16 | `nested-json-to-csv` | `flattenJsonToCsv` | `remote-and-stdio` | `131072` (128 KB) | Flattens nested JSON to CSV; output guards already cap rows, columns, cells, and bytes. | Phase 2 |
| 17 | `proto-to-json-sample` | `generateProtoSampleJson` | `remote-and-stdio` | `131072` (128 KB) | Deterministic `.proto` parser to sample JSON; enforce depth and message caps before remote exposure. | Phase 2 |
| 18 | `yaml-frontmatter-to-json` | `convertFrontmatter` | `remote-and-stdio` | `131072` (128 KB) | Frontmatter conversion; reject oversized documents before YAML parsing. | Phase 2 |
| 19 | `excel-column-index` | `convertColumns` | `remote-and-stdio` | `16384` (16 KB) | Tiny reference text; useful to LLMs that miscount column labels. Pending T018 merge. | Phase 2 |
| 20 | `xml-sitemap-to-csv` | `parseSitemapToCsv` | `remote-and-stdio` | `262144` (256 KB) | XML sitemap extraction; the remote cap is far below the 25 MB UI limit. Pending T019 merge. | Phase 2 |


---

## 4. Phased Implementation Roadmap

### Phase 0: Shared Contract & Scaffolding
Status: complete. `src/lib/mcp-contract.ts` defines the exposure types, tool definition, byte-budget helpers, typed argument readers, validation, and REST/JSON-RPC error envelopes. `src/lib/mcp-boundary.test.ts` enforces the adapter shape and the client-import ban, and `scripts/new-tool.mjs` scaffolds `mcp.ts` unless `--ui-only` is passed.
1. Create `src/lib/mcp-contract.ts` defining `McpExposure`, `McpToolDefinition`, byte-length check helpers, and standard JSON-RPC / REST error envelopes.
2. Add a build/lint verification check (unit test or script) confirming:
   - Every `src/tools/<slug>/mcp.ts` validates against `McpToolDefinition`.
   - No client file (`src/components/**`, `src/layouts/**`, `src/pages/**`, `src/tools/*/Tool.tsx`) imports any `mcp.ts` or `@modelcontextprotocol/*` dependency.
3. Update `scripts/new-tool.mjs` to scaffold `mcp.ts` (for non-`ui-only` tools) or explicit exposure metadata once `src/lib/mcp-contract.ts` is merged.

### Phase 1: Migrate Batch 1 (7 JSON/API/HTTP Tools)
Status: complete. Each tool below has `mcp.ts`, `mcp.test.ts`, a JSON Schema input, an explicit byte cap, and execution tests.
- Add `mcp.ts` and `mcp.test.ts` (validating schema conformance, valid execution, invalid inputs, and `maxInputBytes` rejection) for:
  `json-formatter`, `json-to-zod`, `json-schema-to-ts`, `json-to-openapi`, `json-api-diff-ignore-keys`, `cache-control-parser`, `rfc9457-error-builder`.

### Phase 2: Migrate Batch 2 (11 Request/Query/Data Tools)
- Add `mcp.ts` and `mcp.test.ts` for:
  `curl-to-javascript-fetch`, `cors-preflight-tester`, `graphql-query-inspector`, `postman-to-http`, `csv-to-sql-insert`, `ndjson-to-json`, `nested-json-to-csv`, `proto-to-json-sample`, `yaml-frontmatter-to-json`, `excel-column-index`, `xml-sitemap-to-csv`.
- Benchmark worst-case `maxInputBytes` payloads to confirm execution completes well below 10 ms CPU.

### Phase 3: Migrate Batch 3 (2 Sensitive/Heavy Tools as `stdio-only`)
- Add `mcp.ts` with `exposure: "stdio-only"` for `webhook-hmac-verifier` and `har-to-curl`.
- Verify they appear in the local `stdio` MCP server and are excluded from the remote Worker tool registry and `/openapi.json`.

### Phase 4: Local `stdio` MCP Package (`packages/mcp-stdio`)
Status: complete for every adapter shipped so far. `packages/mcp-stdio/server.mjs` discovers each `src/tools/*/mcp.ts`, filters to `remote-and-stdio` and `stdio-only`, and serves newline-delimited JSON-RPC 2.0 on stdin/stdout with zero dependencies. `protocol.test.mjs` covers framing, negotiation, and error envelopes; `discovery.test.mjs` loads every real adapter and invokes each one through the full envelope. `pnpm mcp:stdio` starts the server. Node 22.18+ strips the TypeScript types at import time, so there is no build step. `server-assisted` and `ui-only` tools stay excluded.
- Create a standalone workspace package discovering all `src/tools/*/mcp.ts` files (`remote-and-stdio`, `stdio-only`).
- Implement MCP `initialize`, `tools/list`, and `tools/call` over `stdio`.
- Add end-to-end tests that discover every adapter and invoke each one through MCP messages; document client setup (Claude Desktop, Cursor, Antigravity). npm publishing still needs a compiled JS build.

### Phase 5: Remote Stateless MCP & REST Worker (`workers/mcp-api`)
Status: implemented for the seven Phase 1 adapters; deployment is pending the first merge that runs the workflow. The Worker is independent of the static site and is deployed by `.github/workflows/deploy-mcp-api.yml`.
- `workers/mcp-api/src/index.ts` serves the routes below; `scripts/generate-mcp-registry.mjs` generates the gitignored `workers/mcp-api/src/registry.generated.ts` module from every remote-capable `src/tools/*/mcp.ts` adapter (re-exported by `registry.ts`) because Workers cannot discover files at runtime.
  - `POST /mcp` — Stateless Streamable HTTP MCP (`initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`) for `remote-and-stdio` and `server-assisted` tools only. Batch requests are rejected, notifications return `202`, and tool results use the same text-content envelope as the stdio server.
  - `POST /v1/<slug>` — JSON arguments in, `{ ok, data, stats? }` or `{ ok: false, error }` out.
  - `GET /openapi.json` — OpenAPI 3.1 with one POST operation per remote tool, reused adapter schemas, and `x-max-input-bytes`.
  - `GET /health` and `GET /` — liveness and service metadata.
- Transport controls: 320 KB body cap checked against `Content-Length` and while streaming, JSON content-type enforcement, exact-match CORS allowlist, `no-store` responses, and no request-body logging.
- Rate limiting: the `MCP_RATE_LIMITER` Workers binding (60 requests/minute/IP) fails open if unavailable; zone-level WAF rules for `/mcp` and `/v1/*` are documented in the Worker README as the primary guard.
- Deployment: `pnpm mcp:api:dry-run` bundles without credentials; `pnpm mcp:api:deploy` or the dedicated workflow deploys. Add repository variables `PUBLIC_MCP_SERVER_URL` and `PUBLIC_MCP_API_URL` after the Worker is live. `/llms.txt` only advertises remote endpoints when those variables are set, so the site never points at an undeployed Worker.
- Tests: `index.test.ts`, `protocol.test.ts`, `registry.test.ts`, and `openapi.test.ts` cover routing, CORS, byte caps, rate limiting, MCP negotiation, real adapter execution, registry completeness, and schema generation.

### Phase 6: New `server-assisted` Capabilities
- Build genuinely server-dependent network tools (live CORS preflight/header probe, TLS/SSL certificate inspector, DNS/redirect tracer) using `workers/mcp-api`.
- For any corresponding web tool UI:
  - Set `execution: "server-assisted"` in `meta.ts` and state exactly what leaves the device in `privacyNote`.
  - Enforce SSRF protections before any outbound `fetch()`: allow only `http:`/`https:`, resolve/block loopback (`127.0.0.0/8`, `::1`), RFC1918 private ranges, link-local (`169.254.0.0/16`, `fe80::/10`), and carrier-grade NAT/ULA ranges, disable or re-validate redirects, and cap response sizes and timeouts.

---

## 5. Security, Performance & Verification Checklist
- **No ReDoS:** Audit all regexes for catastrophic backtracking before exposing any parser to untrusted HTTP callers.
- **Byte & Depth Bounds:** Reject oversized payloads before parsing; cap recursion/AST depth in `logic.ts`.
- **No Secret Leakage:** Never log user inputs or headers in `workers/mcp-api`; strip/redact diagnostics where appropriate.
- **Upgrade Trigger:** Re-evaluate moving `workers/mcp-api` from the Cloudflare Free plan to Workers Paid ($5/mo) if daily remote calls approach 100k/day, heavy transforms consistently exceed 10 ms CPU, or stateful MCP sessions (Durable Objects) become necessary.
