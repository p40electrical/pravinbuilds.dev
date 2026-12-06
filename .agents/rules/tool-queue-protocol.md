---
trigger: always_on
description: "Task queue workflow for claiming, building, completing, and releasing tools across single or parallel worktree agents."
---
## Tool Queue Protocol
- NEVER read `ops/queue/tools.csv` or `ops/queue/blogs.csv` directly.
- To pick your next task, run:
  `python ops/queue/queue.py claim --agent <YOUR_AGENT_NAME>`
- Use the returned JSON (`tool_id`, `seed_idea`, `primary_long_tail_keyword`, `llm_geo_query_angle`, `suggested_url_slug`, and `blogs`) as your sole spec input.
- Create and work on the `branch_name` returned by the claim command.
- When all build, test, and UI checks pass, run:
  `python ops/queue/queue.py done <TOOL_ID> --agent <YOUR_AGENT_NAME> --with-blogs --url "<DEPLOYED_URL>"`
- If blocked or unrecoverable, run:
  `python ops/queue/queue.py release <TOOL_ID> --reason "<SHORT_REASON>"`
- When running multiple agents concurrently in separate `git worktree` directories, `ops/queue/queue.py` automatically resolves the shared main repo `ops/queue/queue.db` (or set `QUEUE_DB`), and each agent should set a unique `PLAYWRIGHT_PORT` (e.g. `4322`, `4323`, `4324`) when running `pnpm test:e2e`.
