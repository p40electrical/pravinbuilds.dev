---
trigger: always_on
description: "Publishing pace, per-URL indexing gates, and recurring SEO tasks for every new tool, guide, or journey page."
---
# SEO & Indexing Cadence
- Read `docs/seo-indexing-playbook.md` before publishing a new URL. Its phase checklists are mandatory, not advisory.
- A tool bundle is **3 URLs** (`/tools/<slug>`, `/blog/<slug>`, `/journey/tool-NN-<slug>`). The fleet is 3 coding agents × (1 tool + 1 journey + 2–3 guides) per day, so the new-domain ceiling is **15 URLs/day and 105/week**; never treat it as a quota. Growing: raise caps 10–30% per week only while indexation stays ≥80–90%. Established: pace by editorial review capacity with the uniqueness test.
- The publishing day is **Asia/Kolkata**, not UTC: a page dated for the local IST day is valid. PR CI counts URLs already on `origin/main` plus the PR's own (`SEO_BASE_REF`), and the deploy gate re-counts the integrated tree; several PRs that pass alone must not combine into an over-cap day.
- Every blog and journey entry sets `author` to one of the three profiles in `src/lib/authors.ts` (one per coding agent). Blogs show the byline; tool pages never show an author. Blog timestamps come from `src/lib/publish-time.ts`, which distributes times across the IST day.
- Run `pnpm seo:cadence` before finishing. Never raise a cap, edit `ops/seo/cadence.json`, or backdate a `pubDate` just to land a batch.
- Never use the Google Indexing API for tools, guides, or journey logs. Eligibility is JobPosting and livestream BroadcastEvent only (200 publish requests/day/project default quota). Discovery relies on the XML sitemap, internal links, and IndexNow for Bing/Yandex — not Google.
- Every new page: one intent, a 2–3 sentence direct answer at the top, at least one information-gain element (original measurement, concrete example, comparison table, or primary citation), a hub/related link, and truthful `datePublished`/`dateModified`.
- Only material revisions set `updatedDate` (which drives `dateModified`). Never fake freshness.
- Keep `robots.txt` open to Googlebot and AI search fetchers; blocking training crawlers is a separate, deliberate decision. Keep `/llms.txt` current.
- Complete the weekly Search Console crawl/indexing audit, monthly AI-referral and prompt checks, monthly/quarterly near-miss refreshes, and quarterly prune/merge/`noindex` review.
