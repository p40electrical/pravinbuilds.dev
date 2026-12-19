---
name: write-tool-blog
description: Draft an SEO-focused /blog/ tutorial or a /journey/ build-in-public ship log linked to existing utility tools. Use when writing technical guides, format comparisons, or indie journey updates.
---

# Skill: Write Linked Tool Blog or Journey Post

## Mode A: SEO Guide (`src/content/blog/<slug>.mdx`)
1. Use an evergreen slug with NO year numbers (e.g., `convert-csv-to-json-safely`).
2. Required frontmatter: `title`, `description` (<= 155 chars), `pubDate`, `author`, `relatedTools` (array of valid slugs from `src/tools/`), `tags`. Set `author` to the writing agent's profile id from `src/lib/authors.ts` (`aarav-mehta` = agent 1, `ananya-iyer` = agent 2, `kabir-nair` = agent 3); never invent a name. Displayed times come from `src/lib/publish-time.ts` and are spread across the IST day, so do not hardcode a clock time.
3. Open with a 2–3 sentence direct answer, then import and render `<ToolCallout slug="..." />` so readers can launch the tool immediately. Answer each question-shaped `H2`/`H3` in its first sentence and keep key answer blocks around 50–60 words.
4. Include real information gain: a reproducible measurement/benchmark, a concrete real-world example, a comparison table, or a primary-source citation. Never invent statistics.
5. Write direct, concrete technical prose: real edge cases (e.g., UTF-8 BOM, escaping, precision loss), short code snippets, and a comparison table where helpful. Avoid AI filler ("In today's fast-paced digital landscape...").
6. Keep wording in the rendered page aligned with the JSON-LD: set `pubDate` to the real first-publish date, add `updatedDate` only when the content materially changes, and never fake a freshness bump.
7. Close by linking to 1–2 complementary tools or guides in the same topic cluster so the URL is not an orphan. Always end internal page links with a trailing slash (e.g., `/tools/<slug>/`, `/blog/<slug>/`) to match `trailingSlash: "always"` and avoid Cloudflare trailing-slash redirects.

## Mode B: Build-in-Public Log (`src/content/journey/<tool-slug>.mdx`)

MANDATORY: every new `src/tools/<slug>/` folder ships with its Mode B log in the same change, plus its Mode A guide. Do not report a tool as finished without them. Do not edit `tests/pages.smoke.spec.ts`—routes are auto-discovered.

1. Required frontmatter: `title`, `description`, `pubDate`, `author` (the writing agent's profile id from `src/lib/authors.ts`), `relatedTools` (include the new tool's slug so `ToolLayout.astro` links back to the log). Omit `toolNumber` and hardcoded `"Tool #NN"` labels on new logs—`src/lib/journey.ts` preserves legacy `tool-NN-*` numbers and assigns sequential display numbers at build time.
2. Cover: what shipped, the exact problem it solves, and 1–2 honest technical/prompting lessons (avoid hardcoded progress counts that collide across parallel branches).
3. Link directly to the live `/tools/<slug>/` page (with trailing slash).
4. Keep the tone plain and specific: real numbers, real bugs, real trade-offs. No motivational filler and no restating the tool description.

## Both modes
- Verify the rendered page before finishing: `<ToolCallout>` buttons must show a visible label in light and dark themes (prose styles target every `a` inside `ArticleLayout`).
