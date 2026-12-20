---
name: build-tool
description: Build a new self-contained browser utility tool in src/tools/<slug>/ with meta.ts (including truthful execution/privacyNote), pure logic.ts, Vitest tests, ToolWorkspace UI, URL-hash sharing, and tool chaining. Use when creating or scaffolding a utility tool. Do NOT use for blog posts or portfolio pages.
---

# Skill: Build a New Utility Tool

## Step 1: Plan, Deduplicate & Value-Add Gate
1. Confirm the slug is 2–4 lowercase kebab-case words matching search intent (e.g., `csv-to-json`, `jwt-decoder`).
2. Check existing folders in `src/tools/` to avoid duplicates.
3. Define at least ONE power-user differentiator (batch input, live diff, exact `Line X, Col Y` error reporting, line numbers, keyboard shortcut, file import/export, or URL-hash sharing) to avoid thin-content clones.
4. Determine if the tool handles files or large payloads (>1 MB); if so, plan a `worker.ts` Web Worker.
5. Classify the tool's MCP & API fit per `docs/mcp-and-api-plan.md`:
   - `remote-and-stdio`: deterministic, stateless, low-CPU text/JSON transform safe with a `128–256 KB` remote byte cap.
   - `stdio-only`: inputs commonly carry secrets/tokens or multi-MB files (`webhook-hmac-verifier`, `har-to-curl`).
   - `server-assisted`: requires server-side network I/O (live HTTP/CORS/DNS/TLS check); requires `execution: "server-assisted"` in `meta.ts`, SSRF protection, and rate limiting.
   - `ui-only`: interactive visual/Canvas/media tools with no useful LLM tool-call interface.

## Step 2: Implement Pure Logic First (`logic.ts` + `logic.test.ts` + optional `mcp.ts`)
1. Write pure, strictly typed TypeScript functions in `src/tools/<slug>/logic.ts` with zero React/DOM imports, JSON-serializable arguments/results, and explicit depth/size guards so the logic works identically in browsers, Node (`stdio` MCP), and Cloudflare Workers.
2. Return discriminated unions `{ ok: true, data, stats? } | { ok: false, error, line?, column? }` instead of throwing uncaught exceptions.
3. Write at least 5 Vitest cases in `logic.test.ts`: happy path, empty input, malformed input (with line/column if applicable), boundary/large payload, and Unicode/special characters.
4. Run `pnpm vitest run src/tools/<slug>/logic.test.ts` (or `corepack pnpm ...`) and ensure all pass before writing UI.
5. Once `src/lib/mcp-contract.ts` exists in the repo, add `src/tools/<slug>/mcp.ts` (and `mcp.test.ts`) for non-`ui-only` tools wrapping `logic.ts` with JSON Schema, `exposure`, and `maxInputBytes` — and never import `mcp.ts` from `Tool.tsx` or `ToolRunner.tsx`.

## Step 3: Build Accessible React Island (`Tool.tsx`)
1. Wrap the interface in `src/components/ToolWorkspace.tsx` and follow `DESIGN.md` strictly. (`ToolWorkspace` provides `"Load Example"`, `"Copy"`, `"Share"`, `"Clear"`, Favorites pinning, and the `Ctrl+↵` / `⌘↵` keyboard run shortcut automatically.)
2. Required UX hooks:
   - Pass `onLoadExample` pre-filled with realistic sample input (do not rename the `"Load Example"` button—`tests/tools.smoke.spec.ts` asserts it).
   - Output element MUST use `id="tool-output"` (or `#json-output`) so Playwright smoke tests can verify non-empty output.
   - Use `encodeStateToHash` / `decodeStateFromHash` from `src/lib/share-state.ts` (for text/config tools under 16 kB).
   - Use `sendToTool` / `consumeChainedInput` from `src/lib/share-state.ts` when `chainTargets` exist in `meta.ts`.
   - Use `bg-canvas` for editable input wells and `bg-subtle` for read-only output wells.
   - Add `ph-no-capture` + `data-ph-no-capture` on every input, textarea, file input, dropzone, and output element.
   - Use `lucide-react` icons only (`size={14}`–`16`, `strokeWidth={1.75}`), never emojis.

## Step 4: Author Decentralized Metadata (`meta.ts`)
1. No route or registry edits are needed: `tools-loader.ts` and `ToolRunner.tsx` auto-discover `meta.ts` and `Tool.tsx`, `scripts/generate-mcp-registry.mjs` generates the remote Worker registry from `src/tools/*/mcp.ts`, and `tests/pages.smoke.spec.ts` auto-discovers routes.
2. Export `meta: ToolMeta` in `src/tools/<slug>/meta.ts` containing:
   - `slug`, `name` (keep concise so `ToolLayout.astro` stays `<= 65` chars), `category`, `tagline`, `description` (`<= 155` chars).
   - `execution` (`"local"` or `"server-assisted"`) and a truthful one-sentence `privacyNote`. This is the only privacy claim the site makes; never rely on a sitewide “100% client-side” claim. Default to `"local"`; if the tool sends input to a server, declare `"server-assisted"` and say what leaves the device.
   - `keywords` (indexed by `CommandPalette.tsx`), `relatedSlugs` (2–4 tools), `chainTargets` (optional compatible downstream tools).
   - `howItWorks` (3 crisp action steps).
   - `faqs` (3–4 specific, high-signal questions addressing real edge cases for this exact tool + one privacy FAQ that matches the declared `execution`).
   - `datePublished` (ISO date) and `supportsEmbed` (boolean).

## Step 5: Companion Content & Verify Everything
Ship the companion guide and journey log in the same change. Both set `author` to the writing agent's profile from `src/lib/authors.ts`; tool pages never display an author.
- Include the new tool's `slug` in `relatedTools` on both the companion guide and journey log so `ToolLayout.astro` renders bidirectional links from `/tools/<slug>/` to its guides and build log.
- Name the journey log `src/content/journey/<slug>.mdx` (no `tool-NN-` prefix or hardcoded `toolNumber`; `src/lib/journey.ts` derives display numbers at build time) and keep trailing slashes on every internal page URL to match `trailingSlash: "always"` and Cloudflare Static Assets. Do not edit `tests/pages.smoke.spec.ts` or `workers/mcp-api/src/registry.ts`.
Run (with `corepack pnpm` if `pnpm` is not globally on `PATH`):
- `pnpm biome check --write .`
- `pnpm typecheck`
- `pnpm test`
- `pnpm build`
- `pnpm test:seo`
- `pnpm seo:cadence` (use `SEO_BASE_REF=origin/main` when your branch builds on main)
- `TOOLS_FILTER=<slug> pnpm test:e2e` (and run `pnpm test:e2e` without `TOOLS_FILTER` if shared UI/layouts changed)
Never weaken or skip tests to pass verification.
