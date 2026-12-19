# SEO, Indexing Pace & AI Search Playbook

This is the source of truth for how pages get published, indexed, refreshed, and pruned on
pravinbuilds.dev. `AGENTS.md` enforces the short version; this document holds the full rules and
the phase-by-phase task lists.

Scope: `/tools/*`, `/blog/*`, `/journey/*`, and the category hubs that link them. `/embed/*` is
deliberately excluded from indexing and from the sitemap.

---

## 0. What this repo already does

| Control | Where it lives | Notes |
| --- | --- | --- |
| XML sitemap | `@astrojs/sitemap` in `astro.config.mjs` | Emits `dist/sitemap-index.xml` and `dist/sitemap-0.xml`; `/embed/` filtered out; `lastmod` populated from real `updatedDate ?? pubDate` / `datePublished`. |
| robots.txt | `public/robots.txt` | Allows all crawling except `/embed/`; points at the sitemap index. |
| Canonicals & trailing slashes | `astro.config.mjs` (`trailingSlash: "always"`), `BaseLayout.astro`, `ToolLayout.astro`, `ArticleLayout.astro` | Every page emits a self-referencing trailing-slash canonical matching `dist/` directory output, `sitemap-0.xml`, and Cloudflare Static Assets `auto-trailing-slash`. |
| Embed noindex | `src/pages/embed/[slug].astro` + robots | Chrome-free embeds are `noindex, nofollow` and robot-blocked. |
| Tool schema & links | `src/layouts/ToolLayout.astro` | `SoftwareApplication` + `FAQPage` + `BreadcrumbList` from `meta.ts`, plus bidirectional links to companion guides and build logs (`relatedTools`). |
| Article schema | `src/layouts/ArticleLayout.astro` | `BlogPosting` + optional `HowTo`/`FAQPage` with `Person` author from `src/lib/authors.ts`. |
| Build-time SEO gate | `scripts/verify-seo.mjs` (`pnpm test:seo`) | Titles, descriptions, one `<h1>`, trailing-slash canonicals matching `dist/` and `sitemap-0.xml`, `<lastmod>` checks, zero non-trailing-slash internal links, JSON-LD types. |
| New URL pacing gate | `scripts/seo-cadence.mjs` (`pnpm seo:cadence`) + `ops/seo/cadence.json` | Checks new indexable URLs per day/week against the current stage; the day boundary is Asia/Kolkata and PR runs fold in `origin/main`. |
| Author bylines | `src/lib/authors.ts` + `ArticleLayout.astro` | Three named profiles (one per coding agent) render as bylines and `Person` JSON-LD on blog/journey pages; tools show no author. |
| Publish times | `src/lib/publish-time.ts` | Deterministic times spread across the IST day, so posts are never all stamped at the same minute. |
| Change notification | `scripts/ping-indexnow.mjs` in `.github/workflows/deploy.yml` | IndexNow reaches Bing/Yandex, **not Google**. Requires `INDEXNOW_KEY`. |
| AI directory | `src/pages/llms.txt.ts` | Generated tool directory for AI search engines. |

What is not automated and must happen in the phased tasks below: Google Search Console review,
indexation-rate measurement, AI referral/citation checks, refreshes, and pruning.

---

## 1. Classify the site stage and respect its pace

The active stage is stored in `ops/seo/cadence.json`. Move to the next stage only when the gate
is met, then update that file.

| Site stage | Practical publishing cadence | Gate before scaling up |
| --- | --- | --- |
| New domain (0–3 months) | Fleet ceiling of 15 new URLs/day (105/week): 3 coding agents × (1 tool + 1 journey + 2–3 guides) | Existing batches get crawled, indexed, and earn impressions without piling up in “Discovered – not indexed”. |
| Growing domain (3–12 months) | Ramp gradually in batches (e.g., 10–30% weekly increases) | Indexation rate stays above 80–90% and new pages surface for distinct queries. |
| Established domain | Governed by editorial review capacity (roughly 15–40 verified pages per full-time reviewer per month in enterprise workflows) | Every URL passes a uniqueness check: hiding the target keyword or product name still leaves distinct facts and user value. |

### This site's URL budget

One shipped tool creates **three indexable URLs** in the same change:

1. `/tools/<slug>` — tool page
2. `/blog/<evergreen-slug>` — companion guide
3. `/journey/<slug>` — build log (legacy logs retain `/journey/tool-NN-<slug>`)

The owner runs **three coding agents in parallel**, each shipping one tool, its journey log, and
two to three guides per day. That is **12–15 new URLs/day**, and `ops/seo/cadence.json` encodes a
ceiling of **15/day and 105/week** (three agents × five URLs × seven days). Category hubs,
`/tools`, `/blog`, and `/journey` are not new URLs; they do not consume the budget. Never count
the same URL twice because it also appears in the sitemap and `llms.txt`.

Caps are a **ceiling, not a quota**. This velocity is an owner decision that outruns the generic
1–3 pages/day advice for a new domain, so the safety valve is Search Console: if “Discovered –
not indexed” grows or the indexation rate drops below the stage minimum, publishing pauses for
every agent until the backlog shrinks.

`pnpm seo:cadence` reads `pubDate` from blog/journey frontmatter and `datePublished` from each
tool's `meta.ts`, counts the URLs published today and in the trailing 7 days, and fails when a cap
is exceeded. It also fails on future, missing, or invalid dates and on an `updatedDate` earlier
than `pubDate`.

Three details keep a fleet honest:

- **The publishing day is Asia/Kolkata.** `timezone` in `ops/seo/cadence.json` defines “today”, so
a page dated for the local IST day is not rejected as future by a UTC CI runner.
- **Merged URLs count.** PR CI runs the gate with `SEO_BASE_REF=origin/main`; the script unions the
URLs already committed on main with the PR's own, so three PRs that each pass alone cannot merge
into an over-cap day.
- **The deploy gate is the final authority.** It re-counts the integrated tree on `main`. If that
fails, revert the extra batch or wait for the rolling window to free capacity — never backdate a
date or raise the cap.

**Do not raise a cap to make a batch fit.** Raise it only after the stage gate in the table above
has been verified with Search Console data.

---

## 2. Never use the Google Indexing API for tools, guides, or journey logs

- The Indexing API's default quota is **200 publish requests per day per project**, and Google
  strictly limits eligibility to **JobPosting** and **livestream BroadcastEvent** pages.
- Regular blog posts, tool pages, and build logs do not qualify. Submitting them does not force
  indexing.
- Discovery for standard sites comes from clean XML sitemaps, internal links, and normal crawling.
- IndexNow is useful for faster Bing/Yandex pickup. It is not a Google shortcut, and it must not
  be described as one.

---

## 3. How high-volume sites publish daily without penalties — and what applies here

Large products stay safe because infrastructure and trust signals separate editorial scale from
spam. This repo mirrors the parts a small site can control:

| What large sites do | This repo's rule |
| --- | --- |
| **Earn crawl capacity and crawl demand.** Crawl budget is capacity (fast, error-free responses) plus demand (popularity, backlinks, update frequency). | Static pages on Cloudflare Workers must stay fast and return true 200s. Keep islands small, avoid redirect chains, and check GSC Crawl Stats weekly. |
| **Strict crawl hygiene.** Consolidate duplicates with canonicals, block low-value parameters, return true 404/410, fix soft 404s. | One canonical URL per intent. No query-parameter or duplicate tool variants. Embeds stay `noindex` and out of the sitemap. Removed pages must 404, not render an empty 200. |
| **Verified human authorship and review queues.** Real author profiles, credentials, Person JSON-LD, human sign-off before publishing. | Every page has a human-reviewed factual claim set. Use a real author identity and Person JSON-LD (gap: currently `Organization` in `ArticleLayout.astro`). Velocity is an output of review bandwidth, never a quota to hit. |
| **Topic architecture over orphan pages.** Every page lives in a hub and links contextually. | Every tool is linked from `/tools`, its category hub, and `relatedSlugs`. Every guide links a tool via `<ToolCallout>` and sits under `/blog`. New URLs must be reachable within two clicks of `/`. |
| **Distinct intent per URL.** No near-identical pages for keyword variations or AI follow-up prompts (scaled content abuse). | Apply the uniqueness test in §1 before writing. One authoritative page answers the related sub-questions (pricing, trade-offs, edge cases, FAQs) instead of splitting them into thin variants. |

---

## 4. Per-URL first-publish checklist (Google Search and AI/LLM results)

Google's AI Overviews and AI Mode draw from the core Search index and ranking systems. External
LLMs add their own live-search fetchers. Use the same page quality for both.

### A. Clean crawling and AI access

- [ ] Page returns HTTP 200, has no `noindex`, and declares a self-referencing trailing-slash canonical matching `sitemap-0.xml` (all internal links to page routes also end with `/` so Googlebot never crawls redirecting non-trailing-slash duplicates).
- [ ] Page is in the XML sitemap and linked from at least one hub or related-tool block.
- [ ] Content that matters is in the server-rendered HTML (Astro static output), not injected
      only by client JavaScript.
- [ ] `robots.txt` does not block Googlebot or AI **search** fetchers. OpenAI, Anthropic, and
      Perplexity separate live search fetchers from training crawlers; Google separates
      `Googlebot` from `Google-Extended`. Blocking training crawlers is a separate decision and
      must never remove the search fetchers.
- [ ] `public/robots.txt` still points at `/sitemap-index.xml`, and `/llms.txt` lists the tool.

### B. Lead with a direct answer

- [ ] The guide opens with a concise **2–3 sentence answer** (or a key-points block) before any
      nuance. No throat-clearing.
- [ ] Question-shaped `H2`/`H3` headings are answered in their first sentence.
- [ ] Direct answer blocks stay roughly **50–60 words** so they are easy to quote.
- [ ] AI Overviews trigger heavily on question queries and long queries (7+ words); write the
      page around the real question the user typed, not a keyword fragment.

### C. Build quotable information gain

- [ ] At least one of: original benchmark or measurement, concrete real-world example,
      comparison table, or primary-source citation.
- [ ] Numbers are real and reproducible from the repo or the cited source.
- [ ] No invented statistics, no fake customer quotes, no generic AI filler.
- [ ] GEO research indicates credible citations, quotations, and statistics can raise visibility
      in AI answers substantially; treat that as a content-quality rule, not a guarantee.

### D. Clean entity markup and honest dates

- [ ] `Article`/`BlogPosting` (articles) or `SoftwareApplication` (tools) JSON-LD is valid and
      matches the visible page.
- [ ] `datePublished` is the real first-publish date; `dateModified` is the real last material
      edit date.
- [ ] `updatedDate` is set only for material revisions, never for typos or minor formatting.
- [ ] The byline comes from `src/lib/authors.ts` and the `Person` JSON-LD matches the visible
      author; tool pages never show an author.
- [ ] A displayed time comes from `src/lib/publish-time.ts`, which spreads publish times across
      the IST day instead of stamping every post at the same minute.
- [ ] FAQ/HowTo schema is emitted only for questions and steps that are actually on the page.

### E. Match intent completely on one URL

- [ ] Hiding the target keyword or tool name still leaves distinct facts and user value.
- [ ] Related sub-questions (format edge cases, trade-offs, alternatives, pricing) are answered
      on the same authoritative page rather than split across thin pages.
- [ ] Internal links point to the tool, a category hub, and 1–2 genuinely related pages.
- [ ] The page beats generic clones on at least one axis (`AGENTS.md` guardrail 8).

### Where each item lives

| Item | File |
| --- | --- |
| Title, description, FAQs, how-it-works, keywords | `src/tools/<slug>/meta.ts` |
| Tool schema and breadcrumbs | `src/layouts/ToolLayout.astro` |
| Article schema, dates, author | `src/layouts/ArticleLayout.astro` |
| Direct answer, tables, citations, `<ToolCallout>` | `src/content/blog/<slug>.mdx` |
| Build log narrative | `src/content/journey/<slug>.mdx` (legacy logs keep `tool-NN-<slug>.mdx`) |
| Sitemap and embed exclusion | `astro.config.mjs` |
| Crawler access | `public/robots.txt` |

---

## 5. Recurring updates and ongoing optimization

| Cadence | Action | Why it moves rankings and LLM citations |
| --- | --- | --- |
| Weekly / bi-weekly | Audit Search Console **Crawl Stats** and **Page Indexing**. | Catches latency spikes, crawl errors, and rising “Discovered – not indexed” before more pages are published. |
| Monthly | Track AI referral traffic in GA4 with a custom channel matching ChatGPT, Perplexity, Gemini, Claude, and Copilot; test core target prompts across LLMs. | Shows whether pages are cited and clicked in AI interfaces, not just Search Console. |
| Monthly / quarterly | Refresh pages ranking in positions 4–20, pages with high impressions but low CTR, and posts untouched for 18+ months. | Near-miss pages have the highest ROI; focused updates often lift rankings within 2–4 weeks. |
| During every refresh | Re-check live SERPs for format shifts (essay → table/tool), tighten buried prose into 50–60 word direct answer blocks, add fresh citations or FAQs. | Swapping a year without matching intent fails; modular answer blocks and FAQs lift AI Overview inclusion. |
| Only after major edits | Update the visible modified date, `dateModified` schema, and sitemap `lastmod`. | Google trusts `lastmod` only while it is consistently accurate; faked dates degrade trust. |
| Quarterly | Prune, merge, or `noindex` zero-impression thin pages. | Consolidating weak URLs raises overall site quality and helps the remaining pages index faster. |

---

## 6. Phase tasks

Use these as the working checklist. A phase is complete only when every applicable box is ticked
and the evidence is recorded (Search Console screenshot/notes, GA4 report, or PR link).

### Phase 0 — Every new URL, before merge

- [ ] Apply the uniqueness test; the page has one clear intent.
- [ ] Add the 2–3 sentence direct answer and at least one information-gain element.
- [ ] Run `pnpm test:seo` and `pnpm seo:cadence`.
- [ ] Confirm canonical, sitemap inclusion, single `<h1>`, and internal links from a hub.
- [ ] Confirm `robots.txt` allows the page and does not block Googlebot or AI search fetchers.
- [ ] Set real `pubDate`/`datePublished`; leave `updatedDate` unset on first publish.
- [ ] Ship tool + companion guide + journey log together (3 URLs), or none.

**Gate:** all verification commands pass and the cadence gate reports the batch inside the stage
cap.

### Phase 1 — Publish day / batch

- [ ] Merge only after the deploy workflow succeeds and the URLs resolve with HTTP 200.
- [ ] Confirm the new URLs appear in `/sitemap-index.xml`.
- [ ] Confirm IndexNow reported success (Bing/Yandex only; no Google claim).
- [ ] Add the URLs to `ops/seo/indexation-log.csv` with their real publish date.
- [ ] Do **not** submit regular pages to the Google Indexing API.

**Gate:** deployed and discoverable from the sitemap plus at least one internal link.

### Phase 2 — Weekly (Monday)

- [ ] Open Search Console → Crawl Stats; check response times, 5xx/4xx spikes, and host errors.
- [ ] Open Search Console → Page Indexing; update each URL’s `gsc_status`/`indexed_on` in `ops/seo/indexation-log.csv` and record the dated indexed vs. not-indexed totals.
- [ ] Investigate new “Discovered – not indexed” and “Crawled – currently not indexed” URLs.
- [ ] If “Discovered – not indexed” is growing, **pause new publishing** until the backlog clears.
- [ ] Check soft 404s, redirect chains, and canonical conflicts.
- [ ] Record the indexation rate for the trailing 28 days.

**Gate:** indexation rate for published URLs at or above the stage minimum (new domain: no fixed
number yet, but the backlog must be stable or shrinking; growing: 80–90%+).

### Phase 3 — Monthly

- [ ] In GA4, review the AI referral channel (ChatGPT, Perplexity, Gemini, Claude, Copilot).
- [ ] Re-run 5–10 target prompts across LLMs and note whether the site is cited.
- [ ] Refresh the highest-opportunity pages: positions 4–20, high impressions/low CTR, 18+ months
      untouched.
- [ ] Add fresh citations, FAQs, or a comparison table where the SERP format has shifted.
- [ ] Only for material edits: set `updatedDate` in frontmatter; confirm `dateModified` follows.
- [ ] Re-run `pnpm build && pnpm test:seo` after content edits.

**Gate:** each refreshed page has a recorded before/after position or impression note.

### Phase 4 — Quarterly

- [ ] Prune, merge, or `noindex` zero-impression thin pages; keep the URL inventory lean.
- [ ] Re-run the uniqueness audit across the current tool set.
- [ ] Review the site stage in `ops/seo/cadence.json`; move stage only if its gate is met.
- [ ] Verify sitemap `lastmod` values (once implemented) match real material edits.
- [ ] Review `robots.txt` and AI crawler policy (search fetchers allowed, training policy
      deliberate).
- [ ] Audit internal links: no orphan tool, blog, or journey page.

**Gate:** every remaining URL has a purpose and an internal link path.

---

## 7. Current gaps and backlog (in priority order)

These are known deviations between the rules above and the current implementation. Fix them as
phase tasks; do not fake the missing data in the meantime.

1. **Author profiles:** three named authors in `src/lib/authors.ts` now drive the byline and
   `Person` JSON-LD, but they still lack bio pages, so `url`/`sameAs` on the author entity is
   missing.
2. **Sitemap `lastmod` (implemented):** `astro.config.mjs` populates `lastmod` in `sitemap-0.xml` from each page's real `updatedDate ?? pubDate` or `datePublished` (and hub pages from their newest entry), never build time. Keep dates truthful on edits.
3. **Search Console + GA4:** verify the property, submit the sitemap, and create the AI referral
   channel so Phase 2/3 tasks have data.
4. **Indexation-rate record:** keep `ops/seo/indexation-log.csv` current (status per URL plus dated
   indexed vs. submitted totals); the stage gate depends on it.
5. **`updatedDate`:** now supported in the content schema and `ArticleLayout`; use it only for
   material revisions.
6. **Tool `datePublished` in schema:** already present in `meta.ts`; keep it truthful when a tool
   is materially rebuilt.

---

## 8. Non-goals and hard stops

- No guarantee of indexing, rankings, rich results, or AI citations.
- No fake publish/modified dates, no backdated batches, no “freshness” edits.
- No mass-generated near-duplicate pages or keyword-variant URLs.
- No Google Indexing API use for normal pages.
- No `robots.txt` rule that blocks Googlebot or AI search fetchers.
- No cap increase or stage change without the documented gate evidence.
