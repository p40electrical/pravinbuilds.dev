# Solo Utility Tools & Portfolio Starter Bundle

Zero-cost, scale-ready Astro + React + Tailwind v4 monorepo engineered for shipping 100+ browser utility tools with Antigravity, OpenCode, and Freebuff.

## Key Architecture Highlights
- **$0 Commercial Hosting:** Static build deployed to Cloudflare Workers (Static Assets) via `wrangler.jsonc`.
- **Decentralized Tool Registry:** Each tool lives in `src/tools/<slug>/` with its own `meta.ts` discovered automatically via Vite `import.meta.glob` (`src/lib/tools-loader.ts` & `src/components/ToolRunner.tsx`)—zero merge conflicts and low AI context token usage even at 100+ tools.
- **Per-Tool Privacy Declarations:** There is no sitewide “100% client-side” claim. Each `meta.ts` sets `execution` (`local` or `server-assisted`) and a truthful `privacyNote`, which `<ToolWorkspace>` renders on that tool’s page, so a future tool that needs a server can ship without breaking the site’s promise.
- **Anti-AI-Slop Design System:** Enforced via `DESIGN.md`, semantic CSS tokens + self-hosted fonts (`src/styles/tokens.css`, `public/fonts/`), light/dark `ThemeToggle`, reusable `<ToolWorkspace>`, and automated CI checks.
- **Full Site Routes Built-In:** `/` home, `/tools` directory, `/tools/[slug]`, `/tools/category/[category]`, `/embed/[slug]`, `/blog` & `/blog/[slug]`, `/journey` & `/journey/[slug]`, and `/llms.txt`.
- **Unified AI Coding Agent Bundle:** Shared `AGENTS.md` + `.agents/skills/*` + `.agents/rules/*` + Antigravity `/ship-tool` workflow + `opencode.json` + `.codebuffignore`.
- **SEO & Indexing Playbook:** `docs/seo-indexing-playbook.md` sets stage-based publish pacing, per-URL publish gates, Google Indexing API limits, and weekly/monthly/quarterly tasks. `pnpm seo:cadence` enforces the fleet's new-URL budget on an Asia/Kolkata publishing day and counts URLs already merged on `main`, `updatedDate` drives honest `dateModified` values, and the three author profiles in `src/lib/authors.ts` supply blog bylines.
- **Growth & Retention Built In:** Pagefind full-text static search + `Ctrl+K`/`⌘K` `CommandPalette` (with pinned/recent tools and keyword/guide matching), privacy-safe URL-hash state sharing (`#s=...`), `sessionStorage` tool chaining, `/embed/[slug]` backlink widgets, offline PWA, `/llms.txt`, and IndexNow auto-ping.

## Quick Start
If `pnpm` is not globally on `PATH`, prefix commands with `corepack pnpm`.

```bash
pnpm install
pnpm dev
```

## Install Recommended External Design Skills
```bash
npx impeccable install
npx skills add vercel-labs/agent-skills --skill web-design-guidelines
npx skills add Gesso-Build/skills
```

## Scaffold a New Tool
```bash
pnpm new-tool csv-to-json developer
```

## Run Full Local Verification
```bash
pnpm biome check --write .
pnpm typecheck
pnpm test
pnpm build
pnpm test:seo
pnpm seo:cadence
pnpm test:e2e
```
