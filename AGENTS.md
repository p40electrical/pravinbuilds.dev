# Project Rules: Solo Utility Tools & Portfolio Monorepo

## Stack & Architecture
- Framework: Astro 5 (static SSG) + React 19 islands (Vite) + TypeScript (strict) + Tailwind CSS v4 + Lucide icons.
- Fonts: Self-hosted variable `.woff2` fonts in `public/fonts/` (`Plus Jakarta Sans`, `JetBrains Mono`) declared via `@font-face` in `src/styles/tokens.css` and preloaded in `src/layouts/BaseLayout.astro`. Never link external font CDNs (`public/_headers` enforces `font-src 'self' data:`).
- Package manager: `pnpm` only (or `corepack pnpm` if `pnpm` is not globally on `PATH`). Never use `npm` or `yarn`.
- Hosting: Cloudflare Workers (Static Assets) via `wrangler.jsonc`. Zero backend servers. Canonical origin: `https://pravinbuilds.dev` (default in `astro.config.mjs`; deploy passes `vars.SITE_URL`).
- Search & Navigation: Pagefind (indexed at build time via `data-pagefind-body` on `ToolLayout.astro` and `ArticleLayout.astro`) + Global `Ctrl+K` / `⌘K` `CommandPalette.tsx` (`cmdk`) searching tools, `keywords`, blog/journey articles, pinned/recent tools, and Pagefind full-text results.
- Offline & Retention: PWA Service Worker (`@vite-pwa/astro`) + local-only Favorites & Recent History (`localStorage` via `src/lib/local-prefs.ts`) + Light/Dark theme persistence (`ThemeToggle.tsx`).
- Analytics & Monetization: Cloudflare Web Analytics + PostHog (`src/lib/analytics.ts` dynamically imports `posthog-js` only when `PUBLIC_POSTHOG_KEY` is set, with strict input masking) + Buy Me a Coffee footer link.

## URL & Decentralized Folder Structure
- **Trailing-slash convention (`trailingSlash: "always"`):** `astro.config.mjs` builds directory pages, `@astrojs/sitemap` emits trailing-slash `<loc>` URLs, and Cloudflare Workers Static Assets (`wrangler.jsonc`) redirects non-trailing-slash paths to `/.../`. Every canonical URL, `<a href>`, MDX link, `CommandPalette` URL, `sendToTool` target, `llms.txt` entry, `ping-indexnow.mjs` URL, JSON-LD `url`, and Playwright route for page endpoints MUST end with `/` (except file endpoints such as `/llms.txt` and `/sitemap-index.xml`). `pnpm test:seo` enforces this across all built HTML and `dist/sitemap-0.xml`.
- `/` — Workshop home page (`src/pages/index.astro`).
- `/tools/` — Grouped tools directory (`src/pages/tools/index.astro`).
- `/tools/[slug]/` — Individual browser utility tools (`src/pages/tools/[slug].astro`, flat slugs, 2–4 lowercase kebab-case words).
- `/tools/category/[category]/` — Category hub pages auto-generated from decentralized tool metadata (`src/pages/tools/category/[category].astro`).
- `/embed/[slug]/` — Chrome-free iframe embed route with subtle attribution link (`src/pages/embed/[slug].astro`).
- `/blog/` & `/blog/[slug]/` — SEO how-to guides and comparisons (MDX in `src/content/blog/`, rendered via `src/layouts/ArticleLayout.astro`).
- `/journey/` & `/journey/[slug]/` — Build-in-public logs and milestones (MDX in `src/content/journey/`, rendered via `src/layouts/ArticleLayout.astro`).
- `/llms.txt` — Auto-generated tool directory for AI search engines (`src/pages/llms.txt.ts`).
- Every tool is completely self-contained in `src/tools/<slug>/` and auto-discovered via `import.meta.glob` in `src/lib/tools-loader.ts` and `src/components/ToolRunner.tsx`:
  - `meta.ts` — Decentralized tool metadata, SEO copy, per-tool `execution`/`privacyNote`, FAQs, related slugs, and chaining targets. NEVER maintain a monolithic tools registry file.
  - `logic.ts` — Pure TypeScript functions (ZERO React, DOM, or browser API imports where possible).
  - `logic.test.ts` — Vitest unit tests (`vitest.config.ts` scopes Vitest to `src/**/*.test.{ts,tsx}`) covering valid, empty, malformed, boundary, and Unicode inputs.
  - `Tool.tsx` — React island UI wrapped in `<ToolWorkspace>` (hydrated statically through `ToolRunner.tsx` to avoid Astro `[NoMatchingImport]` errors).
  - `worker.ts` (optional/required for heavy compute) — Web Worker for file processing, PDF/image/media transforms, or large payload parsing.

## Non-Negotiable Guardrails
1. **Per-Tool Privacy Declaration (no sitewide “100% client-side” claim):** Default every tool to processing input locally in the browser, but state that per tool, never for the whole site. Each `meta.ts` sets `execution: "local" | "server-assisted"` and a truthful one-sentence `privacyNote`; `ToolWorkspace` renders both on that tool’s page. A tool that sends any user input to a server must use `execution: "server-assisted"`, name exactly what leaves the device in `privacyNote`, and must not be described as local in its tagline, description, FAQs, blog post, or `/llms.txt`. Never add a sitewide “100% client-side”, “zero-upload”, or “all processing stays on your device” badge, footer line, or meta description. `pnpm test:seo` enforces this: it fails when a hub page (home, `/tools`, category, `/blog`, `/journey`) carries one of those claims or when a built tool page is missing its privacy badge, so fix the copy in `meta.ts` rather than the check.
2. **PostHog Privacy & Lazy Loading:** Add `ph-no-capture` class and `data-ph-no-capture` attribute to every textarea, file dropzone, and tool input/output container so user data is never recorded in Session Replay. Never statically import `posthog-js` into layouts or shared components.
3. **Security:** Never use `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`, or unsanitized HTML injection. Guard against catastrophic regex backtracking (ReDoS).
4. **Performance & Web Workers:** Prefer native Web APIs (`Web Crypto`, `Intl`, `Canvas`, `CompressionStream`) over adding npm packages. Never add a dependency larger than 50 kB gzipped without explicit approval. Offload file processing or heavy transformations to a Web Worker so the main thread never freezes.
5. **Design System & Anti-AI-Slop:** Follow `DESIGN.md` strictly. Use semantic tokens from `src/styles/tokens.css`, wrap every tool in `<ToolWorkspace>`, preserve the `"Load Example"` button label and `#tool-output` (or `#json-output`) output element ID for smoke tests, and never introduce purple/indigo gradients, glassmorphism, emojis as icons, or arbitrary hex colors.
6. **Content Ships With The Tool:** A tool is not finished until it has BOTH `src/content/blog/<evergreen-slug>.mdx` (SEO guide with a 2–3 sentence Direct Answer Block, `<ToolCallout slug="..." />`, edge cases, comparison table, real information gain, FAQs) AND `src/content/journey/tool-NN-<tool-slug>.mdx` (build-in-public log with `toolNumber`, what shipped, one honest technical lesson, progress toward 100). Set `author:` to the writing agent's profile from `src/lib/authors.ts`, and `updatedDate` only for material revisions. Add the new `/journey/...` route to `tests/pages.smoke.spec.ts` in the same change.
7. **Prose Cannot Break Components:** `ArticleLayout` applies `[&_a]:text-accent` and `[&_a]:underline` to every descendant, which outranks normal utilities. Any accent-background CTA or link rendered inside article prose MUST override foreground and decoration with important utilities (`text-white! no-underline!`) and must be checked with its label visible against the button fill in light and dark mode (inspect the computed colour, not the component in isolation). Never assume a component that looks correct in isolation survives inside MDX prose.
8. **Anti-Thin-Content Value Gate:** Never build bare clone utilities. Every tool must beat generic sites on at least one axis (batch processing, live diff, deterministic error line/column reporting, keyboard shortcuts, custom exports, URL-hash state sharing, or tool chaining) and include tool-specific FAQs addressing real format edge cases.
9. **Secrets:** Never read, print, or commit `.env*` files or API keys.
10. **No Agent Attribution:** Never add your own agent, model, vendor, or CLI name to commit messages, commit trailers, code comments, JSDoc, file headers, test names, UI copy, metadata, or docs. Write commit messages as the owner would: a plain imperative subject plus a factual body, with no AI byline, no `Co-Authored-By: <agent>` trailer, and no `🤖 Generated with …` footer. Add attribution only when the owner explicitly asks for it in that specific request. The required `author:` field in blog/journey MDX (guardrail 6) and `--agent` flags in queue commands are metadata, not attribution.
11. **Branch & PR Workflow (Never Push to `main`):** Whenever a task is assigned (from the queue or directly), create a new branch from `main` in an available clean workspace/worktree—or create a new git worktree if none is available—before editing files. Commit only to that branch, push the branch, and raise a Pull Request targeting `main` via `gh pr create --base main --head <branch>` (using `.github/pull_request_template.md`, with no agent attribution). Use `gh pr list` / `gh pr checks` to coordinate parallel PRs and check CI. The GitHub CLI is installed on this workstation at `C:\Program Files\GitHub CLI\gh.exe` and authenticated; if `gh` is not on `PATH`, invoke it by full path. Report a GitHub `/pull/new/<branch>` URL only when `gh auth status` shows no authenticated account. Never commit directly to `main` or push directly to `main`.

## SEO, Indexing Pace & AI Search (Non-Negotiable)
Source of truth: `docs/seo-indexing-playbook.md`. Read it before publishing new URLs and complete the phase tasks that apply.

- **Per-URL publish gate:** one intent per URL; a 2–3 sentence direct answer at the top of every guide; at least one information-gain element (original measurement, benchmark, concrete example, comparison table, or primary citation); self-referencing trailing-slash canonical matching the `dist/` directory path and `sitemap-0.xml` `<loc>`, an internal link from a category hub or related-tool/guide block (no orphans), and zero internal links lacking a trailing `/` (non-trailing-slash links cause Cloudflare edge redirects, duplicate crawls, and canonical mismatches); truthful `datePublished`/`dateModified`; never fake freshness. `ToolLayout.astro` automatically links back to companion guides and build logs via `relatedTools`.
- **Indexing cadence:** the stage lives in `ops/seo/cadence.json`. The owner runs 3 coding agents, each shipping 1 tool + 1 journey log + 2–3 guides per day, so the new-domain cap is 15 new URLs/day and 105/week (3 agents × up to 5 URLs). Caps are a ceiling, not a quota: pause every agent if Search Console shows a growing “Discovered – not indexed” backlog. Growing (3–12 months): raise caps 10–30% per week only while indexation stays ≥80–90% and new pages surface for distinct queries. Established: pace by editorial review capacity (≈15–40 verified pages/reviewer/month) with the uniqueness test (hiding the keyword or product name still leaves distinct facts and value). A tool bundle is 3 URLs (tool + blog + journey).
- **Publish day & merged URLs:** the daily boundary is `timezone` in `ops/seo/cadence.json` (Asia/Kolkata), so a page dated for the local IST day is never rejected as future by UTC CI. PR CI runs the gate with `SEO_BASE_REF=origin/main`, which counts URLs already merged today plus the PR's own, so several separately-passing PRs cannot combine into an over-cap day. The deploy gate re-counts the integrated tree on `main` as the final authority.
- **Authors:** three fixed profiles live in `src/lib/authors.ts`, one per coding agent. Every blog and journey entry sets `author:` to the profile of the agent that wrote it; the byline and `Person` JSON-LD render from that field. Tool pages never display an author. Never invent an author name or reuse one profile for two agents.
- **Gate command:** `pnpm seo:cadence` must pass before finishing and in PR CI. Never bypass it, raise a cap, or backdate a date to fit a batch; change stages only with Search Console evidence.
- **Google Indexing API:** never use it for tools, guides, or journey logs. Eligibility is limited to JobPosting and livestream BroadcastEvent pages, with a default quota of 200 publish requests/day/project. Discovery comes from the XML sitemap, internal links, and IndexNow for Bing/Yandex — IndexNow is not a Google shortcut.
- **AI/LLM access:** never block Googlebot or the AI *search* fetchers (OAI-SearchBot, Claude-SearchBot, PerplexityBot) in `robots.txt`; Google-Extended and training-only crawlers are a separate policy decision. Keep `/llms.txt` current.
- **Recurring tasks:** weekly (Search Console Crawl Stats + Page Indexing, watch “Discovered – not indexed”), monthly (AI referral channel in GA4 + prompt checks), monthly/quarterly (refresh positions 4–20, high-impression/low-CTR, and 18+ month-old pages), quarterly (prune/merge/noindex zero-impression thin pages). Only material edits bump `updatedDate`/`dateModified`/sitemap `lastmod`.

## Required Verification Before Finishing Any Task
Run these commands in order (using `corepack pnpm` if `pnpm` is not on `PATH`) and fix all failures before reporting done:
1. `pnpm biome check --write .`
2. `pnpm typecheck`
3. `pnpm test`
4. `pnpm build`
5. `pnpm test:seo`
6. `pnpm seo:cadence` (set `SEO_BASE_REF=origin/main` when your branch builds on main so merged URLs are counted)
7. `TOOLS_FILTER=<tool-slug> pnpm test:e2e` (omit `TOOLS_FILTER` when changing shared layouts, search, footer, or styles so `tests/pages.smoke.spec.ts` also verifies routes, sticky footer, search centering, theme toggle, and `375px` mobile overflow)

## Tool Queue Protocol
- NEVER read `ops/queue/tools.csv` or `ops/queue/blogs.csv` directly.
- To pick your next task, run:
  `python ops/queue/queue.py claim --agent <YOUR_AGENT_NAME>`
- Use the returned JSON (`tool_id`, `seed_idea`, `primary_long_tail_keyword`, `llm_geo_query_angle`, `suggested_url_slug`, and `blogs`) as your sole spec input.
- Create and work on the `branch_name` returned by the claim command in an available clean workspace/worktree (or create a new git worktree from `main` if none is available). Never commit or push directly to `main`; when verification passes, push the branch and raise a Pull Request targeting `main` with `gh pr create --base main --head <branch>`.
- Run `pnpm seo:cadence` before `done`. At the new-domain stage each agent ships at most 1 tool + 1 journey + 3 guides (5 URLs) per day, and the fleet stays within 15 URLs/day and 105/week; a cadence failure blocks `done`.
- When all build, test, and UI checks pass, run:
  `python ops/queue/queue.py done <TOOL_ID> --agent <YOUR_AGENT_NAME> --with-blogs --url "<DEPLOYED_URL>"`
- If blocked or unrecoverable, run:
  `python ops/queue/queue.py release <TOOL_ID> --reason "<SHORT_REASON>"`
- When running multiple agents concurrently in separate `git worktree` directories, `ops/queue/queue.py` automatically resolves the shared main repo `ops/queue/queue.db` (or set `QUEUE_DB`), and each agent should set a unique `PLAYWRIGHT_PORT` (e.g. `4322`, `4323`, `4324`) when running `pnpm test:e2e`.
- Backlink targets live in the same database (table `backlinks`, seed file `ops/queue/backlinks.csv`). Open `python ops/queue/queue.py ui` and go to `/backlinks`, or use the `backlink-*` subcommands. See `docs/backlink-tracker.md`.
