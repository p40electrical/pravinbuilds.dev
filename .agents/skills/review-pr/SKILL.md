---
name: review-pr
description: Audit git diffs or pull requests for security vulnerabilities, client-side privacy leaks, ReDoS, Web Worker usage, bundle bloat, anti-AI-slop design compliance, accessibility, and SEO regressions. Use before committing or opening a PR.
---

# Skill: Security, Privacy, Design & SEO Code Review

Inspect `git diff main...HEAD` (or staged changes) and evaluate every section below. Group findings into **Critical (Must Fix)**, **Warning**, and **Passed**.

## 1. Security & Client-Side Privacy (Critical)
- [ ] Every `meta.ts` declares a truthful `execution` (`local`/`server-assisted`) and `privacyNote`; no sitewide “100% client-side” claim survives in layouts or page copy.
- [ ] A `local` tool makes zero network calls with user payloads. A `server-assisted` tool names its endpoint and what leaves the device, and its copy does not claim local-only processing.
- [ ] Zero `fetch()`, `XMLHttpRequest`, `sendBeacon`, or WebSocket calls sending user payloads externally.
- [ ] No `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`, or unvalidated `javascript:` URLs.
- [ ] Every textarea, file input/dropzone, and output container has `ph-no-capture` and `data-ph-no-capture`.
- [ ] No hardcoded secrets, API keys, or `.env` references.
- [ ] Regex patterns audited for nested quantifiers / catastrophic backtracking (ReDoS).
- [ ] MCP/API safety (if adding `mcp.ts` or server endpoints): exposure mode matches `docs/mcp-and-api-plan.md` (no secrets/multi-MB tools exposed on Free-tier remote Worker), `maxInputBytes` enforced before parsing, SSRF IP/scheme blocks on any outbound `fetch()`, and `wrangler.jsonc` keeps `pravinbuilds.dev` purely static (no global `run_worker_first`).

## 2. Architecture & Performance
- [ ] Tool uses decentralized `src/tools/<slug>/meta.ts` (no monolithic registry edits) and hydrates via `ToolRunner.tsx`.
- [ ] Any `mcp.ts` adapter is strictly isolated from browser bundles (`Tool.tsx`, `ToolRunner.tsx`, layouts).
- [ ] Heavy file or large-payload processing runs in a Web Worker rather than blocking the main thread.
- [ ] No heavy third-party packages (>50 kB gzipped) where native browser APIs suffice; `posthog-js` remains dynamically imported in `src/lib/analytics.ts`.
- [ ] Heavy libraries (PDF/image) and external fonts are avoided or dynamically imported on user interaction (`public/fonts/` holds local `.woff2` fonts).

## 3. Design System & Anti-AI-Slop (`DESIGN.md`)
- [ ] Wrapped in `<ToolWorkspace>` using semantic tokens (`bg-canvas`, `bg-surface`, `bg-subtle`, `text-ink`, `bg-accent`).
- [ ] Zero arbitrary hex classes (`bg-[#...]`), zero purple/indigo gradients, zero glassmorphism, zero emoji UI icons.
- [ ] Plain, concrete button/heading copy (no "Supercharge" or "Unleash" filler).
- [ ] Works cleanly in light mode, dark mode (`ThemeToggle.tsx`), sticky bottom footer, centered `CommandPalette`, mobile (`375px`, zero horizontal overflow), and keyboard-only navigation.

## 4. SEO & Tests
- [ ] Unique `<title>` (`<= 65` chars), `<meta name="description">` (`<= 160` chars, `<= 155` target), single `<h1>`.
- [ ] Valid `SoftwareApplication`, `FAQPage`, and `BreadcrumbList` JSON-LD in built tool HTML (`pnpm test:seo`).
- [ ] Trailing-slash consistency: every canonical URL, JSON-LD `url`/`mainEntityOfPage`, internal `<a href>`, MDX link, `llms.txt` link, and `sitemap-0.xml` `<loc>` ends with `/` (verified by `pnpm test:seo`), and `sitemap-0.xml` includes truthful `<lastmod>` dates.
- [ ] FAQs address real tool-specific edge cases (not copy-pasted boilerplate).
- [ ] New URL passes the indexing gate: one intent, direct answer block, information gain, hub link, truthful dates; `pnpm seo:cadence` passes and nothing was submitted to the Google Indexing API.
- [ ] `logic.ts` is pure and covered by passing Vitest tests; Playwright smoke tests (`pnpm test:e2e`) pass with zero console errors.
