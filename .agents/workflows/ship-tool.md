---
description: End-to-end pipeline to scaffold, build, test, design-audit, review, and draft launch copy for a new utility tool.
---
When the user runs `/ship-tool <slug or idea>`:
1. **Branch & Workspace Setup:** Create a new branch from `main` in an available clean workspace/worktree (or create a new git worktree if none is available) before making any changes. Never work or push directly on `main`.
2. **Plan & Differentiate:** Confirm the slug (2–4 kebab-case words), category, MCP/API exposure fit (`docs/mcp-and-api-plan.md`), and at least one concrete value-add feature so the tool is not thin content. Run `pnpm new-tool <slug> <category>` if the folder does not exist yet.
3. **Build & Test:** Activate `.agents/skills/build-tool/SKILL.md` to implement `meta.ts`, `logic.ts`, `logic.test.ts`, optional `worker.ts`, optional `mcp.ts` (when contract exists), and `Tool.tsx` wrapped in `<ToolWorkspace>`.
4. **Verify Automatically (max 3 retry loops):** Run in order:
   - `pnpm biome check --write .`
   - `pnpm typecheck`
   - `pnpm test`
   - `pnpm build`
   - `pnpm test:seo`
   - `pnpm seo:cadence`
   - `TOOLS_FILTER=<slug> pnpm test:e2e`
   Fix any failures without weakening assertions.
5. **Design & Anti-Slop Audit:** Check `Tool.tsx` and `dist/tools/<slug>/index.html` against `DESIGN.md` (and run Impeccable / `web-design-guidelines` / `@gessobuild/anti-slop` if installed). Fix any violations.
6. **Security & Privacy Review:** Activate `.agents/skills/review-pr/SKILL.md` on the diff and resolve every Critical finding.
7. **PR & Launch Package:** Push the task branch and raise a Pull Request targeting `main` via `gh pr create --base main --head <branch>` (using `.github/pull_request_template.md` with no agent attribution; never push directly to `main`), check `gh pr checks` (using the installed CLI, or its full path `C:\Program Files\GitHub CLI\gh.exe` when it is not on `PATH`), then output:
   - A concise PR summary (PR URL, tool slug, value-add feature, test results).
   - A suggested evergreen `/blog/<slug>` companion tutorial title.
   - Short, non-hype launch drafts for X/Twitter, LinkedIn, and Indie Hackers referencing the live `/tools/<slug>` URL.
8. **Post-Merge Cleanup:** Once the PR is merged, remove any dedicated worktree (`git worktree remove` + `git worktree prune`), switch the main workspace back to `main` and pull if used directly, and delete the merged local and remote task branch.
