# Ready-to-Use Prompts (Antigravity, OpenCode & Freebuff)

## 1. Bootstrap Homepage, /tools Directory, /about & /journey
> Read `AGENTS.md` and `DESIGN.md`. Build the remaining core pages using our Precision Utility Workshop tokens (no purple gradients, no marketing fluff):
> 1. `src/pages/index.astro`: Compact personal intro, instant search trigger (`Cmd+K`), pinned Favorites & Recent Tools (stored locally), live progress counter (`X / 100 Tools Shipped`), Featured Tools grid, and latest 3 `/journey` entries.
> 2. `src/pages/tools/index.astro` and `src/pages/tools/category/[category].astro`: Filterable directory powered by `src/lib/tools-loader.ts`.
> 3. `src/pages/blog/index.astro` and `src/pages/blog/[slug].astro`: Clean 720px reading column with `<ToolCallout>` support.
> 4. `src/pages/journey/index.astro` and `src/pages/journey/[slug].astro`: Chronological build-in-public ship log.
> Run `pnpm biome check --write .`, `pnpm typecheck`, and `pnpm build` when finished.

## 2. Ship a New Tool (Antigravity / OpenCode / Freebuff)
- **Antigravity:** `/ship-tool csv-to-json`
- **OpenCode:** `Use @build-tool to build csv-to-json in category developer with delimiter auto-detection, UTF-8 BOM stripping, preview table, and tool chaining to json-formatter. Then run @review-pr.`
- **Freebuff:** `/build-tool csv-to-json (category: developer, add delimiter auto-detection, UTF-8 BOM handling, and chain output to json-formatter). Run all verification commands from AGENTS.md, then run /review-pr.`

## 3. Plan a Topic Cluster (Anti-Thin-Content Strategy)
> Propose a tight topic cluster of 8 utility tools in the `developer` category plus 3 companion `/blog/` tutorial titles. Default each tool to `execution: "local"`, and note in the proposal where any tool would need `execution: "server-assisted"`. For each tool, specify: exact kebab-case slug, primary search keyword, concrete value-add feature that beats generic clones, whether it needs a Web Worker, and downstream tool-chaining targets.

## 4. Run a Design & Anti-Slop Audit on Existing Tools
> Audit `src/tools/<slug>/Tool.tsx` and `src/components/ToolWorkspace.tsx` against `DESIGN.md` and `web-design-guidelines`. Flag any non-semantic colors, missing `ph-no-capture`, poor mobile wrapping at 375px, missing keyboard focus states, or AI filler copy, and apply fixes directly.

## 5. Draft a Companion SEO Blog + Build-in-Public Log
> Use `write-tool-blog` to create:
> 1. `src/content/blog/<evergreen-slug>.mdx` targeting practical developer edge cases and embedding `<ToolCallout slug="<tool-slug>" />`.
> 2. `src/content/journey/tool-XX-<tool-slug>.mdx` summarizing what shipped and one technical lesson learned.
