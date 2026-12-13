---
trigger: glob
globs: "src/tools/**, src/lib/tools-loader.ts"
description: "Privacy, pure-logic separation, Web Workers, decentralized meta.ts, and SEO guardrails for utility tools."
---
# Utility Tool Guardrails
- Keep pure transformation logic in `src/tools/<slug>/logic.ts` with zero React/DOM imports, JSON-serializable options/outputs, bounded input/recursion limits, and `{ ok: true, ... } | { ok: false, error, line?, column? }` results so tools are MCP/API-ready from day one.
- Classify every tool's MCP/API fit per `docs/mcp-and-api-plan.md` (`remote-and-stdio`, `stdio-only`, `server-assisted`, or `ui-only`). Tools handling secrets/credentials or multi-MB inputs default to `stdio-only` (never hosted on the Free-tier remote Worker).
- Keep any `mcp.ts` adapter strictly isolated from `Tool.tsx`, `ToolRunner.tsx`, and Astro layouts so server/MCP schemas never bloat browser bundles.
- Keep `pravinbuilds.dev` (`wrangler.jsonc`) purely Static Assets; place remote MCP/REST endpoints in a dedicated subdomain Worker with strict `maxInputBytes` caps, rate limiting, and SSRF IP/protocol blocks for any `server-assisted` outbound `fetch()`.
- Offload heavy parsing, file processing, PDF, or image transforms to a Web Worker (`worker.ts`) so the UI never freezes.
- Store all tool metadata, SEO descriptions, specific FAQs, and chaining targets inside `src/tools/<slug>/meta.ts`. Never add a monolithic registry file.
- Wrap every input, textarea, dropzone, and output well with `ph-no-capture` and `data-ph-no-capture`.
- Never introduce external network calls for user payloads unless the tool declares `execution: "server-assisted"` and its `privacyNote` states what leaves the device.
- Declare privacy per tool in `meta.ts` (`execution` + `privacyNote`). Do not add sitewide “100% client-side” or “zero-upload” claims to layouts, footers, or page descriptions.
- Beat generic clones: add at least one concrete power-user feature (e.g., live diff, batch mode, keyboard shortcuts, URL-hash state sharing, or tool chaining).
