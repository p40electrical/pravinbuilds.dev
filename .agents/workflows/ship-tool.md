---
description: End-to-end pipeline to scaffold, build, test, design-audit, review, and draft launch copy for a new utility tool.
---
When the user runs `/ship-tool <slug or idea>`:
1. **Plan & Differentiate:** Confirm the slug (2–4 kebab-case words), category, and at least one concrete value-add feature so the tool is not thin content. Run `pnpm new-tool <slug> <category>` if the folder does not exist yet.
2. **Build & Test:** Activate `.agents/skills/build-tool/SKILL.md` to implement `meta.ts`, `logic.ts`, `logic.test.ts`, optional `worker.ts`, and `Tool.tsx` wrapped in `<ToolWorkspace>`.
3. **Verify Automatically (max 3 retry loops):** Run in order:
   - `pnpm biome check --write .`
   - `pnpm typecheck`
   - `pnpm test`
   - `pnpm build`
   - `pnpm test:seo`
   - `pnpm seo:cadence`
   - `TOOLS_FILTER=<slug> pnpm test:e2e`
   Fix any failures without weakening assertions.
4. **Design & Anti-Slop Audit:** Check `Tool.tsx` and `dist/tools/<slug>/index.html` against `DESIGN.md` (and run Impeccable / `web-design-guidelines` / `@gessobuild/anti-slop` if installed). Fix any violations.
5. **Security & Privacy Review:** Activate `.agents/skills/review-pr/SKILL.md` on the diff and resolve every Critical finding.
6. **Launch Package:** Output:
   - A concise PR summary (tool slug, value-add feature, test results).
   - A suggested evergreen `/blog/<slug>` companion tutorial title.
   - Short, non-hype launch drafts for X/Twitter, LinkedIn, and Indie Hackers referencing the live `/tools/<slug>` URL.
