#!/usr/bin/env python3
"""Verification suite for ops/queue/queue.py (stdlib only)."""

from __future__ import annotations

import csv
import datetime as dt
import http.server
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

QUEUE_DIR = Path(__file__).resolve().parent
QUEUE_PY = QUEUE_DIR / "queue.py"
TOOLS_CSV = QUEUE_DIR / "tools.csv"
BLOGS_CSV = QUEUE_DIR / "blogs.csv"

sys.path.insert(0, str(QUEUE_DIR))
import queue as qmod  # noqa: E402


def run_cli(db_path: Path, *args: str) -> subprocess.CompletedProcess[str]:
    """Run queue.py CLI as a subprocess against db_path."""
    cmd = [sys.executable, str(QUEUE_PY), "--db", str(db_path), *args]
    return subprocess.run(cmd, capture_output=True, text=True, check=False)


class TestQueueCLI(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp_dir.name) / "test_queue.db"

    def tearDown(self) -> None:
        self.tmp_dir.cleanup()

    def test_01_init_loads_100_tools_300_blogs_and_is_idempotent(self) -> None:
        res = run_cli(self.db_path, "init")
        self.assertEqual(res.returncode, 0, res.stderr)

        conn = sqlite3.connect(str(self.db_path))
        try:
            mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]
            self.assertEqual(mode.lower(), "wal")
            tools_count = conn.execute("SELECT COUNT(*) FROM tools;").fetchone()[0]
            blogs_count = conn.execute("SELECT COUNT(*) FROM blogs;").fetchone()[0]
            self.assertEqual(tools_count, 100)
            self.assertEqual(blogs_count, 300)
        finally:
            conn.close()

        # Claim one tool, re-run init, verify claim status is preserved.
        claim_res = run_cli(self.db_path, "claim", "--agent", "agent-keep")
        self.assertEqual(claim_res.returncode, 0, claim_res.stderr)
        claimed = json.loads(claim_res.stdout)
        self.assertEqual(claimed["tool_id"], "T001")

        reinit = run_cli(self.db_path, "init")
        self.assertEqual(reinit.returncode, 0, reinit.stderr)

        conn = sqlite3.connect(str(self.db_path))
        try:
            row = conn.execute(
                "SELECT status, agent_name FROM tools WHERE tool_id = 'T001';"
            ).fetchone()
            self.assertEqual(row[0], "in_progress")
            self.assertEqual(row[1], "agent-keep")
        finally:
            conn.close()

    def test_02_concurrent_5_claims_produce_5_distinct_tools(self) -> None:
        init_res = run_cli(self.db_path, "init")
        self.assertEqual(init_res.returncode, 0, init_res.stderr)

        barrier = threading.Barrier(5)
        results: list[tuple[int, str, str]] = []
        lock = threading.Lock()

        def worker(idx: int) -> None:
            barrier.wait()
            res = run_cli(self.db_path, "claim", "--agent", f"agent-{idx}")
            with lock:
                results.append((res.returncode, res.stdout, res.stderr))

        threads = [threading.Thread(target=worker, args=(i,)) for i in range(1, 6)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=20)

        self.assertEqual(len(results), 5)
        claimed_ids: list[str] = []
        for rc, out, err in results:
            self.assertEqual(rc, 0, f"Concurrent claim failed: {err}")
            payload = json.loads(out)
            self.assertIn("tool_id", payload)
            self.assertEqual(payload["status"], "in_progress")
            self.assertEqual(
                payload["branch_name"],
                f"feat/{payload['tool_id']}-{payload['suggested_url_slug']}",
            )
            self.assertEqual(len(payload["blogs"]), 3)
            claimed_ids.append(payload["tool_id"])

        self.assertEqual(len(set(claimed_ids)), 5, f"Duplicate claims: {claimed_ids}")
        self.assertEqual(sorted(claimed_ids), ["T001", "T002", "T003", "T004", "T005"])

    def test_03_done_ownership_release_fail_and_stale_recovery(self) -> None:
        run_cli(self.db_path, "init")

        # Claim T001 by agent-a
        c1 = json.loads(run_cli(self.db_path, "claim", "--agent", "agent-a").stdout)
        self.assertEqual(c1["tool_id"], "T001")

        # Reject done from wrong agent
        bad_done = run_cli(self.db_path, "done", "T001", "--agent", "agent-b")
        self.assertNotEqual(bad_done.returncode, 0)

        # Allow done from owning agent with --with-blogs
        ok_done = run_cli(
            self.db_path,
            "done",
            "T001",
            "--agent",
            "agent-a",
            "--url",
            "https://example.com/tools/curl-to-fetch",
            "--notes",
            "Shipped cleanly",
            "--with-blogs",
        )
        self.assertEqual(ok_done.returncode, 0, ok_done.stderr)

        conn = sqlite3.connect(str(self.db_path))
        try:
            t_row = conn.execute(
                "SELECT status, live_url, notes, completed_at FROM tools WHERE tool_id = 'T001';"
            ).fetchone()
            self.assertEqual(t_row[0], "done")
            self.assertEqual(t_row[1], "https://example.com/tools/curl-to-fetch")
            self.assertEqual(t_row[2], "Shipped cleanly")
            self.assertTrue(bool(t_row[3]))

            blog_statuses = [
                r[0]
                for r in conn.execute(
                    "SELECT status FROM blogs WHERE tool_id = 'T001';"
                ).fetchall()
            ]
            self.assertEqual(blog_statuses, ["done", "done", "done"])
        finally:
            conn.close()

        # Claim T002, fail it, then release it back to todo
        c2 = json.loads(run_cli(self.db_path, "claim", "--agent", "agent-a").stdout)
        self.assertEqual(c2["tool_id"], "T002")

        fail_res = run_cli(
            self.db_path,
            "fail",
            "T002",
            "--agent",
            "agent-a",
            "--reason",
            "Build failed",
        )
        self.assertEqual(fail_res.returncode, 0, fail_res.stderr)

        rel_res = run_cli(
            self.db_path, "release", "T002", "--reason", "Retrying after fix"
        )
        self.assertEqual(rel_res.returncode, 0, rel_res.stderr)

        # Claim again: should pick T002 first
        c2_again = json.loads(
            run_cli(self.db_path, "claim", "--agent", "agent-b").stdout
        )
        self.assertEqual(c2_again["tool_id"], "T002")

        # Stale lock auto-recovery: backdate T002 claimed_at by 3 hours
        three_hours_ago = (
            dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=3)
        ).strftime("%Y-%m-%dT%H:%M:%SZ")
        conn = sqlite3.connect(str(self.db_path))
        try:
            conn.execute(
                "UPDATE tools SET claimed_at = ? WHERE tool_id = 'T002';",
                (three_hours_ago,),
            )
            conn.commit()
        finally:
            conn.close()

        recovered = json.loads(
            run_cli(
                self.db_path, "claim", "--agent", "agent-c", "--stale-hours", "2"
            ).stdout
        )
        self.assertEqual(recovered["tool_id"], "T002")
        self.assertEqual(recovered["agent_name"], "agent-c")

    def test_04_filters_empty_status_export_and_ui_endpoints(self) -> None:
        run_cli(self.db_path, "init")

        # Filter by category and complexity
        filtered = json.loads(
            run_cli(
                self.db_path,
                "claim",
                "--agent",
                "agent-filter",
                "--complexity",
                "Medium",
                "--category",
                "API & HTTP Debugging",
            ).stdout
        )
        self.assertEqual(filtered["tool_id"], "T002")

        # Status output
        st_res = run_cli(self.db_path, "status")
        self.assertEqual(st_res.returncode, 0, st_res.stderr)
        self.assertIn("in_progress: 1", st_res.stdout)
        self.assertIn("T002", st_res.stdout)

        # Export CSV
        export_path = Path(self.tmp_dir.name) / "export.csv"
        exp_res = run_cli(self.db_path, "export", "--output", str(export_path))
        self.assertEqual(exp_res.returncode, 0, exp_res.stderr)
        with export_path.open("r", encoding="utf-8", newline="") as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(len(rows), 100)
        t002 = next(r for r in rows if r["tool_id"] == "T002")
        self.assertEqual(t002["status"], "in_progress")
        self.assertEqual(t002["agent_name"], "agent-filter")

        # UI HTTP endpoints
        server = http.server.ThreadingHTTPServer(
            ("127.0.0.1", 0), qmod.make_http_handler(self.db_path)
        )
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/") as resp:
                self.assertEqual(resp.status, 200)
                html = resp.read().decode("utf-8")
                self.assertIn("Solo Tools Queue Monitor", html)

            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/state") as resp:
                self.assertEqual(resp.status, 200)
                state = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(state["summary"]["total"], 100)
                self.assertEqual(state["summary"]["in_progress"], 1)
                self.assertEqual(len(state["tools"]), 100)
                self.assertEqual(len(state["tools"][0]["blogs"]), 3)

            req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/release/T002",
                method="POST",
                data=b'{"reason":"test release"}',
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req) as resp:
                self.assertEqual(resp.status, 200)
                rel_payload = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(rel_payload["tool"]["status"], "todo")
        finally:
            server.shutdown()
            server.server_close()

        # Non-existent category returns empty
        empty_res = run_cli(
            self.db_path,
            "claim",
            "--agent",
            "agent-x",
            "--category",
            "No Such Category",
        )
        self.assertEqual(empty_res.returncode, 0, empty_res.stderr)
        self.assertEqual(json.loads(empty_res.stdout), {"status": "empty"})

    def test_05_shared_db_path_resolution(self) -> None:
        expected_repo_db = QUEUE_DIR.parent.parent / "ops" / "queue" / "queue.db"
        orig = os.environ.pop("QUEUE_DB", None)
        try:
            self.assertEqual(qmod.resolve_default_db_path(), expected_repo_db)
            os.environ["QUEUE_DB"] = str(self.db_path)
            self.assertEqual(qmod.resolve_default_db_path(), self.db_path)
        finally:
            if orig is not None:
                os.environ["QUEUE_DB"] = orig
            else:
                os.environ.pop("QUEUE_DB", None)

    def test_06_manual_tasks_cli_and_http_api(self) -> None:
        run_cli(self.db_path, "init")

        # Add via CLI
        add_res = run_cli(
            self.db_path,
            "task-add",
            "--title",
            "Check dark mode contrast",
            "--type",
            "verification",
            "--priority",
            "high",
            "--tool",
            "T001",
            "--details",
            "Button label contrast on mobile",
        )
        self.assertEqual(add_res.returncode, 0, add_res.stderr)
        created = json.loads(add_res.stdout)
        self.assertEqual(created["task_id"], "M001")
        self.assertEqual(created["status"], "todo")

        # Update status via CLI
        st_res = run_cli(
            self.db_path,
            "task-status",
            "M001",
            "--status",
            "done",
            "--agent",
            "agent-1",
        )
        self.assertEqual(st_res.returncode, 0, st_res.stderr)
        updated = json.loads(st_res.stdout)
        self.assertEqual(updated["status"], "done")
        self.assertTrue(bool(updated["completed_at"]))

        # Verify HTTP endpoints for manual tasks
        server = http.server.ThreadingHTTPServer(
            ("127.0.0.1", 0), qmod.make_http_handler(self.db_path)
        )
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            create_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/tasks",
                method="POST",
                data=json.dumps(
                    {
                        "title": "Add keyboard shortcut hint",
                        "task_type": "change",
                        "priority": "medium",
                        "related_tool_id": "json-formatter",
                        "details": "Show Cmd+Enter hint",
                    }
                ).encode("utf-8"),
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(create_req) as resp:
                self.assertEqual(resp.status, 201)
                m2 = json.loads(resp.read().decode("utf-8"))["task"]
                self.assertEqual(m2["task_id"], "M002")

            status_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/tasks/M002/status",
                method="POST",
                data=b'{"status":"in_progress"}',
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(status_req) as resp:
                self.assertEqual(resp.status, 200)
                self.assertEqual(
                    json.loads(resp.read().decode("utf-8"))["task"]["status"],
                    "in_progress",
                )

            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/state") as resp:
                state = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(state["summary"]["manual_tasks"]["total"], 2)
                self.assertEqual(state["summary"]["manual_tasks"]["in_progress"], 1)
                self.assertEqual(state["summary"]["manual_tasks"]["done"], 1)

            del_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/tasks/M001", method="DELETE"
            )
            with urllib.request.urlopen(del_req) as resp:
                self.assertEqual(resp.status, 200)
        finally:
            server.shutdown()
            server.server_close()

        list_res = run_cli(self.db_path, "task-list")
        self.assertEqual(list_res.returncode, 0, list_res.stderr)
        remaining = json.loads(list_res.stdout)
        self.assertEqual([t["task_id"] for t in remaining], ["M002"])

    def test_07_prompt_and_agent_launcher_api(self) -> None:
        run_cli(self.db_path, "init")
        server = http.server.ThreadingHTTPServer(
            ("127.0.0.1", 0), qmod.make_http_handler(self.db_path)
        )
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/") as resp:
                html = resp.read().decode("utf-8")
                self.assertIn("Reusable Prompt Studio", html)
                self.assertIn("EXACT_ORIGINAL_PROMPT", html)

            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/agents") as resp:
                self.assertEqual(resp.status, 200)
                agents_info = json.loads(resp.read().decode("utf-8"))
                cli_ids = {c["id"] for c in agents_info["clis"]}
                self.assertEqual(cli_ids, {"agy", "opencode", "codex", "claude", "gemini"})
                self.assertGreaterEqual(len(agents_info["worktrees"]), 1)

            bad_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/agents/run",
                method="POST",
                data=json.dumps({"agent_cli": "rm-rf", "prompt": "hi"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(bad_req)
            self.assertEqual(ctx.exception.code, 400)
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
