---
trigger: always_on
description: "Require creating a new branch in an available or new workspace/worktree for every assigned task and merging via PR to main, never pushing directly to main."
---
# Git Branch & Pull Request Workflow
- **Always work on a new branch:** Whenever a task is assigned (via the tool queue or directly by the user), create a new branch from `main` before making any edits.
- **Use an available workspace or create a new one:** Check if an existing workspace (`git worktree`) is clean and idle; if so, update from `main` and create the new branch there (e.g., `git checkout -b <branch> main`). If no clean workspace is available or multiple tasks are running concurrently, create a new git worktree for the branch (e.g., `git worktree add ../<worktree-name> -b <branch> main`, or `ops/queue/setup-worktrees.ps1` for multi-agent setups).
- **Branch naming:** Use the `branch_name` returned by `python ops/queue/queue.py claim` for queued tasks, or a descriptive prefixed name (`feat/<slug>`, `fix/<slug>`, `chore/<slug>`, `docs/<slug>`) for ad-hoc tasks.
- **Never commit or push directly to `main`:** Do not commit task changes to `main` and never run `git push origin main` or push directly to `main`.
- **Merge via Pull Request:** Once all required verification checks pass, commit your changes to the task branch, push the branch to `origin`, and raise a Pull Request targeting `main` via `gh pr create --base main --head <branch>` (filling out `.github/pull_request_template.md`, with no agent attribution in the PR title or body). If `gh auth status` shows you are not logged in, push the branch and report the GitHub PR creation URL to the user instead of failing.
- **Coordinate & Verify with `gh`:** Use `gh pr list` when running concurrent agents to inspect open PRs targeting `main`, and `gh pr checks` (or `gh pr view`) to monitor PR CI gates (`SEO_BASE_REF=origin/main` cadence, build, and Playwright E2E).
- **Installed CLI:** GitHub CLI is installed at `C:\Program Files\GitHub CLI\gh.exe` and authenticated on this workstation. When `gh` is not on `PATH`, invoke that full path for `pr create`, `pr list`, and `pr checks`. Report a manual `/pull/new/<branch>` URL only when `gh auth status` shows no authenticated account.
