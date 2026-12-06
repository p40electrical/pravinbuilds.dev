## Summary
- **Tool / Page Slug:** `e.g. /tools/json-formatter`
- **Value-Add Differentiator:** (What makes this better than generic clones?)

## SEO & Indexing
- [ ] One clear intent per URL; hiding the keyword/tool name still leaves distinct facts and value
- [ ] Guide opens with a 2–3 sentence direct answer and includes real information gain (measurement, table, or primary citation)
- [ ] New URL is in the sitemap, has a self-referencing canonical, and is linked from a hub/related-tool block
- [ ] `pubDate`/`datePublished` are truthful; `updatedDate` is set only for material revisions
- [ ] `pnpm seo:cadence` passes with `SEO_BASE_REF=origin/main` (fleet ceiling: 15 URLs/day, 105/week; 3 agents × (tool + journey + 2–3 guides))
- [ ] Blog/journey frontmatter sets `author` to the writing agent's profile in `src/lib/authors.ts`; no author on tool pages
- [ ] No Google Indexing API submission for a regular page

## Checklist
- [ ] Pure logic isolated in `logic.ts` with passing Vitest edge-case tests
- [ ] Heavy compute/file processing uses a Web Worker (or N/A for small text)
- [ ] `meta.ts` declares a truthful `execution` (`local`/`server-assisted`) and `privacyNote`, and the tool’s copy matches it (no sitewide “100% client-side” claim)
- [ ] All inputs/outputs have `ph-no-capture` + `data-ph-no-capture`
- [ ] Wrapped in `<ToolWorkspace>` following `DESIGN.md` (light + dark + 375px mobile checked)
- [ ] `meta.ts` includes specific FAQs, `howItWorks`, and `relatedSlugs`
- [ ] Passed `pnpm biome ci .`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:seo`, `pnpm seo:cadence`, and `pnpm test:e2e`
