#!/usr/bin/env python3
"""Lightweight, race-condition-safe local SQLite task queue CLI and live UI."""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import http.server
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import threading
import urllib.parse
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent


def resolve_default_db_path() -> Path:
    """Resolve shared queue.db path via QUEUE_DB env var or git common repo root."""
    env_db = os.environ.get("QUEUE_DB", "").strip()
    if env_db:
        return Path(env_db)

    try:
        proc = subprocess.run(
            ["git", "rev-parse", "--git-common-dir"],
            cwd=str(BASE_DIR),
            capture_output=True,
            text=True,
            timeout=2,
            check=False,
        )
        if proc.returncode == 0:
            raw = proc.stdout.strip()
            if raw:
                common_dir = Path(raw)
                if not common_dir.is_absolute():
                    common_dir = (BASE_DIR / common_dir).resolve()
                else:
                    common_dir = common_dir.resolve()
                if common_dir.name == ".git":
                    return common_dir.parent / "ops" / "queue" / "queue.db"
    except Exception:
        pass

    return BASE_DIR / "queue.db"


DEFAULT_DB_PATH = resolve_default_db_path()
DEFAULT_TOOLS_CSV = BASE_DIR / "tools.csv"
DEFAULT_BLOGS_CSV = BASE_DIR / "blogs.csv"
DEFAULT_BACKLINKS_CSV = BASE_DIR / "backlinks.csv"
DEFAULT_EXPORT_CSV = BASE_DIR / "status_export.csv"

VALID_STATUSES = ("todo", "in_progress", "done", "failed")
VALID_TASK_TYPES = ("verification", "change", "bug", "chore")
VALID_TASK_PRIORITIES = ("high", "medium", "low")
VALID_TASK_STATUSES = ("todo", "in_progress", "done")
VALID_BACKLINK_STATUSES = ("todo", "in_progress", "done", "skipped")
VALID_BACKLINK_LINK_TYPES = ("dofollow", "nofollow", "mixed")

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS tools (
    tool_id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    seed_idea TEXT NOT NULL,
    target_audience TEXT NOT NULL,
    primary_long_tail_keyword TEXT NOT NULL,
    llm_geo_query_angle TEXT NOT NULL,
    suggested_url_slug TEXT NOT NULL,
    build_complexity TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done', 'failed')),
    agent_name TEXT,
    branch_name TEXT,
    claimed_at TEXT,
    completed_at TEXT,
    live_url TEXT,
    notes TEXT
);

CREATE TABLE IF NOT EXISTS blogs (
    blog_id TEXT PRIMARY KEY,
    tool_id TEXT NOT NULL REFERENCES tools(tool_id) ON DELETE CASCADE,
    seed_idea TEXT NOT NULL,
    category TEXT NOT NULL,
    blog_post_title TEXT NOT NULL,
    content_angle TEXT NOT NULL,
    target_long_tail_blog_keyword TEXT NOT NULL,
    llm_citation_hook TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done', 'failed')),
    published_url TEXT
);

CREATE TABLE IF NOT EXISTS manual_tasks (
    task_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    task_type TEXT NOT NULL DEFAULT 'verification' CHECK (task_type IN ('verification', 'change', 'bug', 'chore')),
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
    related_tool_id TEXT,
    details TEXT,
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
    assigned_agent TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_tools_status_id ON tools(status, tool_id);
CREATE INDEX IF NOT EXISTS idx_tools_agent ON tools(agent_name);
CREATE INDEX IF NOT EXISTS idx_blogs_tool_id ON blogs(tool_id);
CREATE INDEX IF NOT EXISTS idx_manual_tasks_status ON manual_tasks(status, task_id);
"""

BACKLINKS_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS backlinks (
    backlink_id TEXT PRIMARY KEY,
    site_name TEXT NOT NULL,
    url TEXT NOT NULL,
    submit_url TEXT,
    dr INTEGER,
    category TEXT NOT NULL DEFAULT 'tool-directory',
    link_type TEXT NOT NULL DEFAULT 'dofollow' CHECK (link_type IN ('dofollow', 'nofollow', 'mixed')),
    requirements TEXT,
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done', 'skipped')),
    target_url TEXT,
    post_title TEXT,
    post_url TEXT,
    rel_check TEXT,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT
);

CREATE TABLE IF NOT EXISTS backlink_posts (
    post_id TEXT PRIMARY KEY,
    backlink_id TEXT NOT NULL REFERENCES backlinks(backlink_id) ON DELETE CASCADE,
    title TEXT,
    url TEXT,
    target_url TEXT,
    rel_check TEXT,
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done', 'skipped')),
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_backlinks_status ON backlinks(status, backlink_id);
CREATE INDEX IF NOT EXISTS idx_backlinks_category ON backlinks(category);
CREATE INDEX IF NOT EXISTS idx_backlinks_link_type ON backlinks(link_type);
CREATE INDEX IF NOT EXISTS idx_backlink_posts_site ON backlink_posts(backlink_id);
"""

TOOLS_EXPORT_COLUMNS = [
    "tool_id",
    "category",
    "seed_idea",
    "target_audience",
    "primary_long_tail_keyword",
    "llm_geo_query_angle",
    "suggested_url_slug",
    "build_complexity",
    "status",
    "agent_name",
    "branch_name",
    "claimed_at",
    "completed_at",
    "live_url",
    "notes",
]


def utc_now() -> dt.datetime:
    """Return current UTC datetime."""
    return dt.datetime.now(dt.timezone.utc)


def format_utc_iso(value: dt.datetime) -> str:
    """Format a UTC datetime as an ISO-8601 string with Z suffix."""
    return value.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_utc_iso(raw: str | None) -> dt.datetime | None:
    """Parse an ISO-8601 timestamp into a timezone-aware UTC datetime."""
    if not raw:
        return None
    text = raw.strip()
    if not text:
        return None
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = dt.datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=dt.timezone.utc)
    return parsed.astimezone(dt.timezone.utc)


def connect_rw(db_path: Path) -> sqlite3.Connection:
    """Open a read-write SQLite connection configured with WAL and busy_timeout."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=5.0, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=5000;")
    mode_row = conn.execute("PRAGMA journal_mode;").fetchone()
    if mode_row is None or str(mode_row[0]).lower() != "wal":
        conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def connect_ro(db_path: Path) -> sqlite3.Connection:
    """Open a read-only SQLite connection in WAL mode."""
    if not db_path.exists():
        raise FileNotFoundError(f"Database not found: {db_path}")
    uri = db_path.resolve().as_uri() + "?mode=ro"
    conn = sqlite3.connect(uri, uri=True, timeout=5.0, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=5000;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_db(
    db_path: Path,
    tools_csv: Path,
    blogs_csv: Path,
    backlinks_csv: Path | None = None,
) -> tuple[int, int, int]:
    """Create schema if missing and idempotently import the seed CSVs."""
    if not tools_csv.exists():
        raise FileNotFoundError(f"Tools CSV not found: {tools_csv}")
    if not blogs_csv.exists():
        raise FileNotFoundError(f"Blogs CSV not found: {blogs_csv}")

    with tools_csv.open("r", encoding="utf-8-sig", newline="") as tf:
        tools_rows = list(csv.DictReader(tf))
    with blogs_csv.open("r", encoding="utf-8-sig", newline="") as bf:
        blogs_rows = list(csv.DictReader(bf))
    backlink_rows: list[dict[str, str]] = []
    if backlinks_csv is not None and backlinks_csv.exists():
        with backlinks_csv.open("r", encoding="utf-8-sig", newline="") as lf:
            backlink_rows = list(csv.DictReader(lf))

    conn = connect_rw(db_path)
    try:
        conn.executescript(SCHEMA_SQL)
        ensure_backlinks_schema(conn)
        added_backlinks = 0
        conn.execute("BEGIN IMMEDIATE;")

        conn.executemany(
            """
            INSERT OR IGNORE INTO tools (
                tool_id,
                category,
                seed_idea,
                target_audience,
                primary_long_tail_keyword,
                llm_geo_query_angle,
                suggested_url_slug,
                build_complexity
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    row["Tool ID"].strip(),
                    row["Category"].strip(),
                    row["Seed Idea"].strip(),
                    row["Target Audience / Niche"].strip(),
                    row["Primary Long-Tail Keyword"].strip(),
                    row["LLM / GEO Query Angle"].strip(),
                    row["Suggested URL Slug"].strip(),
                    row["Build Complexity"].strip(),
                )
                for row in tools_rows
            ],
        )

        conn.executemany(
            """
            INSERT OR IGNORE INTO blogs (
                blog_id,
                tool_id,
                seed_idea,
                category,
                blog_post_title,
                content_angle,
                target_long_tail_blog_keyword,
                llm_citation_hook
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    row["Blog ID"].strip(),
                    row["Tool ID"].strip(),
                    row["Seed Idea"].strip(),
                    row["Category"].strip(),
                    row["Blog Post Title"].strip(),
                    row["Content Angle / Format"].strip(),
                    row["Target Long-Tail Blog Keyword"].strip(),
                    row["LLM Citation Hook"].strip(),
                )
                for row in blogs_rows
            ],
        )
        added_backlinks = import_backlink_rows(conn, backlink_rows)
        conn.execute("COMMIT;")

        tool_count = conn.execute("SELECT COUNT(*) FROM tools;").fetchone()[0]
        blog_count = conn.execute("SELECT COUNT(*) FROM blogs;").fetchone()[0]
        return int(tool_count), int(blog_count), added_backlinks
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK;")
        raise
    finally:
        conn.close()


def claim_tool(
    db_path: Path,
    agent: str,
    complexity: str | None = None,
    category: str | None = None,
    stale_hours: float = 2.0,
) -> dict[str, Any]:
    """Atomically recover stale locks and claim the next matching todo tool."""
    conn = connect_rw(db_path)
    try:
        conn.execute("BEGIN IMMEDIATE;")
        now = utc_now()
        now_iso = format_utc_iso(now)
        cutoff = now - dt.timedelta(hours=stale_hours)

        in_progress_rows = conn.execute(
            "SELECT tool_id, claimed_at FROM tools WHERE status = 'in_progress';"
        ).fetchall()
        stale_ids: list[str] = []
        for row in in_progress_rows:
            claimed_dt = parse_utc_iso(row["claimed_at"])
            if claimed_dt is None or claimed_dt < cutoff:
                stale_ids.append(row["tool_id"])

        if stale_ids:
            conn.executemany(
                """
                UPDATE tools
                SET status = 'todo',
                    agent_name = NULL,
                    branch_name = NULL,
                    claimed_at = NULL
                WHERE tool_id = ?
                """,
                [(tid,) for tid in stale_ids],
            )

        conditions = ["status = 'todo'"]
        params: list[Any] = []
        if complexity:
            conditions.append("LOWER(build_complexity) = LOWER(?)")
            params.append(complexity.strip())
        if category:
            conditions.append("LOWER(category) = LOWER(?)")
            params.append(category.strip())

        where_clause = " AND ".join(conditions)
        candidate = conn.execute(
            f"SELECT * FROM tools WHERE {where_clause} ORDER BY tool_id ASC LIMIT 1;",
            params,
        ).fetchone()

        if candidate is None:
            conn.execute("COMMIT;")
            return {"status": "empty"}

        tool_id = candidate["tool_id"]
        branch_name = f"feat/{tool_id}-{candidate['suggested_url_slug']}"

        conn.execute(
            """
            UPDATE tools
            SET status = 'in_progress',
                agent_name = ?,
                branch_name = ?,
                claimed_at = ?
            WHERE tool_id = ?
            """,
            (agent, branch_name, now_iso, tool_id),
        )

        updated_tool = conn.execute(
            "SELECT * FROM tools WHERE tool_id = ?;", (tool_id,)
        ).fetchone()
        blogs = conn.execute(
            "SELECT * FROM blogs WHERE tool_id = ? ORDER BY blog_id ASC;", (tool_id,)
        ).fetchall()
        conn.execute("COMMIT;")

        result = dict(updated_tool)
        result["blogs"] = [dict(b) for b in blogs]
        return result
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK;")
        raise
    finally:
        conn.close()


def mark_done(
    db_path: Path,
    tool_id: str,
    agent: str,
    url: str | None = None,
    notes: str | None = None,
    with_blogs: bool = False,
    force: bool = False,
) -> None:
    """Mark a tool (and optionally its linked blogs) as done."""
    conn = connect_rw(db_path)
    try:
        conn.execute("BEGIN IMMEDIATE;")
        row = conn.execute(
            "SELECT tool_id, status, agent_name FROM tools WHERE tool_id = ?;",
            (tool_id,),
        ).fetchone()
        if row is None:
            raise LookupError(f"Tool '{tool_id}' not found.")

        current_agent = row["agent_name"]
        if current_agent and current_agent != agent and not force:
            raise PermissionError(
                f"Tool '{tool_id}' is claimed by '{current_agent}', not '{agent}'. Pass --force to override."
            )

        now_iso = format_utc_iso(utc_now())
        conn.execute(
            """
            UPDATE tools
            SET status = 'done',
                agent_name = ?,
                completed_at = ?,
                live_url = COALESCE(?, live_url),
                notes = COALESCE(?, notes)
            WHERE tool_id = ?
            """,
            (agent, now_iso, url, notes, tool_id),
        )

        if with_blogs:
            conn.execute(
                "UPDATE blogs SET status = 'done' WHERE tool_id = ?;",
                (tool_id,),
            )

        conn.execute("COMMIT;")
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK;")
        raise
    finally:
        conn.close()


def release_tool(
    db_path: Path,
    tool_id: str,
    reason: str | None = None,
    force: bool = False,
) -> dict[str, Any]:
    """Reset an in_progress or failed tool back to todo."""
    conn = connect_rw(db_path)
    try:
        conn.execute("BEGIN IMMEDIATE;")
        row = conn.execute(
            "SELECT tool_id, status, agent_name FROM tools WHERE tool_id = ?;",
            (tool_id,),
        ).fetchone()
        if row is None:
            raise LookupError(f"Tool '{tool_id}' not found.")

        if row["status"] == "done" and not force:
            raise ValueError(
                f"Tool '{tool_id}' is already 'done'. Pass --force to release it."
            )

        conn.execute(
            """
            UPDATE tools
            SET status = 'todo',
                agent_name = NULL,
                branch_name = NULL,
                claimed_at = NULL,
                notes = COALESCE(?, notes)
            WHERE tool_id = ?
            """,
            (reason, tool_id),
        )
        updated = conn.execute(
            "SELECT * FROM tools WHERE tool_id = ?;", (tool_id,)
        ).fetchone()
        conn.execute("COMMIT;")
        return dict(updated)
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK;")
        raise
    finally:
        conn.close()


def fail_tool(
    db_path: Path,
    tool_id: str,
    agent: str,
    reason: str,
    force: bool = False,
) -> None:
    """Mark a tool as failed with an error reason."""
    conn = connect_rw(db_path)
    try:
        conn.execute("BEGIN IMMEDIATE;")
        row = conn.execute(
            "SELECT tool_id, status, agent_name FROM tools WHERE tool_id = ?;",
            (tool_id,),
        ).fetchone()
        if row is None:
            raise LookupError(f"Tool '{tool_id}' not found.")

        current_agent = row["agent_name"]
        if (
            row["status"] == "in_progress"
            and current_agent
            and current_agent != agent
            and not force
        ):
            raise PermissionError(
                f"Tool '{tool_id}' is claimed by '{current_agent}', not '{agent}'. Pass --force to override."
            )

        conn.execute(
            """
            UPDATE tools
            SET status = 'failed',
                agent_name = ?,
                notes = ?
            WHERE tool_id = ?
            """,
            (agent, reason, tool_id),
        )
        conn.execute("COMMIT;")
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK;")
        raise
    finally:
        conn.close()


def ensure_manual_tasks_schema(conn: sqlite3.Connection) -> None:
    """Create manual_tasks table on existing DBs if not yet present."""
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS manual_tasks (
            task_id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            task_type TEXT NOT NULL DEFAULT 'verification' CHECK (task_type IN ('verification', 'change', 'bug', 'chore')),
            priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
            related_tool_id TEXT,
            details TEXT,
            status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
            assigned_agent TEXT,
            created_at TEXT NOT NULL,
            completed_at TEXT
        );
        """
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_manual_tasks_status ON manual_tasks(status, task_id);"
    )


def create_manual_task(
    db_path: Path,
    title: str,
    task_type: str = "verification",
    priority: str = "medium",
    related_tool_id: str | None = None,
    details: str | None = None,
    assigned_agent: str | None = None,
) -> dict[str, Any]:
    """Create a manual verification finding or custom change task."""
    clean_title = title.strip()
    if not clean_title:
        raise ValueError("Task title cannot be empty.")
    clean_type = task_type.strip().lower()
    if clean_type not in VALID_TASK_TYPES:
        raise ValueError(f"Invalid task_type '{task_type}'. Must be one of {VALID_TASK_TYPES}.")
    clean_priority = priority.strip().lower()
    if clean_priority not in VALID_TASK_PRIORITIES:
        raise ValueError(f"Invalid priority '{priority}'. Must be one of {VALID_TASK_PRIORITIES}.")

    clean_related = related_tool_id.strip() if related_tool_id and related_tool_id.strip() else None
    clean_details = details.strip() if details and details.strip() else None
    clean_agent = assigned_agent.strip() if assigned_agent and assigned_agent.strip() else None

    conn = connect_rw(db_path)
    try:
        ensure_manual_tasks_schema(conn)
        conn.execute("BEGIN IMMEDIATE;")
        existing_ids = conn.execute("SELECT task_id FROM manual_tasks;").fetchall()
        max_num = 0
        for r in existing_ids:
            tid = str(r["task_id"])
            if tid.startswith("M") and tid[1:].isdigit():
                max_num = max(max_num, int(tid[1:]))
        next_id = f"M{max_num + 1:03d}"
        now_iso = format_utc_iso(utc_now())

        conn.execute(
            """
            INSERT INTO manual_tasks (
                task_id, title, task_type, priority, related_tool_id,
                details, status, assigned_agent, created_at, completed_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'todo', ?, ?, NULL)
            """,
            (
                next_id,
                clean_title,
                clean_type,
                clean_priority,
                clean_related,
                clean_details,
                clean_agent,
                now_iso,
            ),
        )
        created = conn.execute(
            "SELECT * FROM manual_tasks WHERE task_id = ?;", (next_id,)
        ).fetchone()
        conn.execute("COMMIT;")
        return dict(created)
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK;")
        raise
    finally:
        conn.close()


def update_manual_task(
    db_path: Path,
    task_id: str,
    status: str | None = None,
    assigned_agent: str | None = None,
    details: str | None = None,
    title: str | None = None,
    task_type: str | None = None,
    priority: str | None = None,
    related_tool_id: str | None = None,
) -> dict[str, Any]:
    """Update status or metadata of a manual task."""
    conn = connect_rw(db_path)
    try:
        ensure_manual_tasks_schema(conn)
        conn.execute("BEGIN IMMEDIATE;")
        row = conn.execute(
            "SELECT * FROM manual_tasks WHERE task_id = ?;", (task_id,)
        ).fetchone()
        if row is None:
            raise LookupError(f"Manual task '{task_id}' not found.")

        next_status = row["status"]
        completed_at = row["completed_at"]
        if status is not None:
            clean_status = status.strip().lower()
            if clean_status not in VALID_TASK_STATUSES:
                raise ValueError(
                    f"Invalid status '{status}'. Must be one of {VALID_TASK_STATUSES}."
                )
            next_status = clean_status
            if clean_status == "done":
                completed_at = format_utc_iso(utc_now())
            else:
                completed_at = None

        next_type = row["task_type"]
        if task_type is not None:
            clean_type = task_type.strip().lower()
            if clean_type not in VALID_TASK_TYPES:
                raise ValueError(f"Invalid task_type '{task_type}'.")
            next_type = clean_type

        next_priority = row["priority"]
        if priority is not None:
            clean_priority = priority.strip().lower()
            if clean_priority not in VALID_TASK_PRIORITIES:
                raise ValueError(f"Invalid priority '{priority}'.")
            next_priority = clean_priority

        next_title = title.strip() if title is not None and title.strip() else row["title"]
        next_agent = (
            (assigned_agent.strip() or None)
            if assigned_agent is not None
            else row["assigned_agent"]
        )
        next_details = (
            (details.strip() or None)
            if details is not None
            else row["details"]
        )
        next_related = (
            (related_tool_id.strip() or None)
            if related_tool_id is not None
            else row["related_tool_id"]
        )

        conn.execute(
            """
            UPDATE manual_tasks
            SET title = ?,
                task_type = ?,
                priority = ?,
                related_tool_id = ?,
                details = ?,
                status = ?,
                assigned_agent = ?,
                completed_at = ?
            WHERE task_id = ?
            """,
            (
                next_title,
                next_type,
                next_priority,
                next_related,
                next_details,
                next_status,
                next_agent,
                completed_at,
                task_id,
            ),
        )
        updated = conn.execute(
            "SELECT * FROM manual_tasks WHERE task_id = ?;", (task_id,)
        ).fetchone()
        conn.execute("COMMIT;")
        return dict(updated)
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK;")
        raise
    finally:
        conn.close()


def delete_manual_task(db_path: Path, task_id: str) -> None:
    """Delete a manual task by task_id."""
    conn = connect_rw(db_path)
    try:
        ensure_manual_tasks_schema(conn)
        conn.execute("BEGIN IMMEDIATE;")
        cur = conn.execute("DELETE FROM manual_tasks WHERE task_id = ?;", (task_id,))
        if cur.rowcount == 0:
            raise LookupError(f"Manual task '{task_id}' not found.")
        conn.execute("COMMIT;")
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK;")
        raise
    finally:
        conn.close()


def ensure_backlinks_schema(conn: sqlite3.Connection) -> None:
    """Create the backlink tables and move old single-post values into posts."""
    conn.executescript(BACKLINKS_SCHEMA_SQL)
    migrate_legacy_backlink_posts(conn)


def _next_post_id(conn: sqlite3.Connection, backlink_id: str) -> str:
    """Return the next free post ID for a site, e.g. L001-P2."""
    max_num = 0
    for row in conn.execute(
        "SELECT post_id FROM backlink_posts WHERE backlink_id = ?;", (backlink_id,)
    ).fetchall():
        raw = str(row["post_id"])
        suffix = raw.rsplit("-P", 1)[-1]
        if suffix.isdigit():
            max_num = max(max_num, int(suffix))
    return f"{backlink_id}-P{max_num + 1}"


def _insert_backlink_post(
    conn: sqlite3.Connection,
    backlink_id: str,
    title: str | None = None,
    url: str | None = None,
    target_url: str | None = None,
    rel_check: str | None = None,
    status: str = "todo",
    notes: str | None = None,
) -> dict[str, Any]:
    """Insert one post row for a site and return it."""
    clean_status = status.strip().lower()
    if clean_status not in VALID_BACKLINK_STATUSES:
        raise ValueError(f"Invalid status '{status}'.")
    post_id = _next_post_id(conn, backlink_id)
    now_iso = format_utc_iso(utc_now())
    conn.execute(
        """
        INSERT INTO backlink_posts (
            post_id, backlink_id, title, url, target_url, rel_check, status,
            notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            post_id,
            backlink_id,
            (title or "").strip() or None,
            (url or "").strip() or None,
            (target_url or "").strip() or None,
            (rel_check or "").strip() or None,
            clean_status,
            (notes or "").strip() or None,
            now_iso,
            now_iso,
        ),
    )
    conn.execute(
        "UPDATE backlinks SET updated_at = ? WHERE backlink_id = ?;",
        (now_iso, backlink_id),
    )
    row = conn.execute(
        "SELECT * FROM backlink_posts WHERE post_id = ?;", (post_id,)
    ).fetchone()
    return dict(row)


def migrate_legacy_backlink_posts(conn: sqlite3.Connection) -> None:
    """Copy old post_title/post_url columns into backlink_posts once per site."""
    rows = conn.execute(
        """
        SELECT b.* FROM backlinks b
        WHERE (COALESCE(b.post_title, '') <> '' OR COALESCE(b.post_url, '') <> ''
               OR COALESCE(b.target_url, '') <> '' OR COALESCE(b.rel_check, '') <> '')
          AND NOT EXISTS (
              SELECT 1 FROM backlink_posts p WHERE p.backlink_id = b.backlink_id
          );
        """
    ).fetchall()
    for row in rows:
        _insert_backlink_post(
            conn,
            row["backlink_id"],
            title=row["post_title"],
            url=row["post_url"],
            target_url=row["target_url"],
            rel_check=row["rel_check"],
            status=row["status"],
            notes=row["notes"],
        )


def attach_backlink_posts(
    conn: sqlite3.Connection, items: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Add a posts list and counts to each backlink item."""
    if not items:
        return items
    has_table = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='backlink_posts';"
    ).fetchone()
    if not has_table:
        for item in items:
            item["posts"] = []
            item["post_count"] = 0
            item["posts_done"] = 0
        return items
    ids = [str(i["backlink_id"]) for i in items]
    placeholders = ",".join("?" for _ in ids)
    rows = conn.execute(
        f"SELECT * FROM backlink_posts WHERE backlink_id IN ({placeholders}) "
        "ORDER BY backlink_id ASC, post_id ASC;",
        ids,
    ).fetchall()
    by_site: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        by_site.setdefault(str(row["backlink_id"]), []).append(dict(row))
    for item in items:
        posts = by_site.get(str(item["backlink_id"]), [])
        item["posts"] = posts
        item["post_count"] = len(posts)
        item["posts_done"] = sum(1 for p in posts if p["status"] == "done")
    return items


def _next_backlink_number(conn: sqlite3.Connection) -> int:
    """Return the highest numeric part of existing backlink IDs."""
    max_num = 0
    for row in conn.execute("SELECT backlink_id FROM backlinks;").fetchall():
        raw = str(row["backlink_id"])
        if raw.startswith("L") and raw[1:].isdigit():
            max_num = max(max_num, int(raw[1:]))
    return max_num


def import_backlink_rows(
    conn: sqlite3.Connection, rows: list[dict[str, str]]
) -> int:
    """Insert seed rows whose URL is not tracked yet. Returns the number added."""
    existing = {
        str(r[0]).strip().lower()
        for r in conn.execute("SELECT url FROM backlinks;").fetchall()
    }
    next_num = _next_backlink_number(conn)
    now_iso = format_utc_iso(utc_now())
    added = 0
    for row in rows:
        site = (row.get("site_name") or "").strip()
        url = (row.get("url") or "").strip()
        if not site or not url or url.lower() in existing:
            continue
        next_num += 1
        raw_dr = (row.get("dr") or "").strip()
        dr_value = int(raw_dr) if raw_dr.isdigit() else None
        link_type = (row.get("link_type") or "dofollow").strip().lower()
        if link_type not in VALID_BACKLINK_LINK_TYPES:
            link_type = "dofollow"
        category = (row.get("category") or "tool-directory").strip()
        conn.execute(
            """
            INSERT INTO backlinks (
                backlink_id, site_name, url, submit_url, dr, category,
                link_type, requirements, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'todo', ?, ?)
            """,
            (
                f"L{next_num:03d}",
                site,
                url,
                (row.get("submit_url") or "").strip() or None,
                dr_value,
                category or "tool-directory",
                link_type,
                (row.get("requirements") or "").strip() or None,
                now_iso,
                now_iso,
            ),
        )
        existing.add(url.lower())
        added += 1
    return added


def seed_backlinks(db_path: Path, csv_path: Path) -> tuple[int, int]:
    """Import new rows from backlinks.csv. Returns (added, total)."""
    if not csv_path.exists():
        raise FileNotFoundError(f"Backlinks CSV not found: {csv_path}")
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    conn = connect_rw(db_path)
    try:
        ensure_backlinks_schema(conn)
        conn.execute("BEGIN IMMEDIATE;")
        added = import_backlink_rows(conn, rows)
        total = int(conn.execute("SELECT COUNT(*) FROM backlinks;").fetchone()[0])
        conn.execute("COMMIT;")
        return added, total
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK;")
        raise
    finally:
        conn.close()


def list_backlinks(
    db_path: Path,
    status: str | None = None,
    link_type: str | None = None,
    category: str | None = None,
    search: str | None = None,
    limit: int | None = None,
) -> list[dict[str, Any]]:
    """Return tracked backlink targets with optional filters."""
    conn = connect_rw(db_path)
    try:
        ensure_backlinks_schema(conn)
        clauses: list[str] = []
        params: list[Any] = []
        if status:
            clauses.append("status = ?")
            params.append(status)
        if link_type:
            clauses.append("link_type = ?")
            params.append(link_type)
        if category:
            clauses.append("category = ?")
            params.append(category)
        if search:
            like = f"%{search.strip()}%"
            clauses.append(
                "(site_name LIKE ? OR url LIKE ? OR notes LIKE ? OR post_title LIKE ? "
                "OR post_url LIKE ? OR category LIKE ? OR EXISTS ("
                "SELECT 1 FROM backlink_posts p WHERE p.backlink_id = backlinks.backlink_id "
                "AND (p.title LIKE ? OR p.url LIKE ? OR p.notes LIKE ?)))"
            )
            params.extend([like] * 9)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        sql = (
            "SELECT * FROM backlinks "
            f"{where} "
            "ORDER BY CASE status WHEN 'in_progress' THEN 0 WHEN 'todo' THEN 1 "
            "WHEN 'done' THEN 2 ELSE 3 END, dr DESC, site_name ASC"
        )
        if limit:
            sql += " LIMIT ?"
            params.append(int(limit))
        rows = conn.execute(sql + ";", params).fetchall()
        return attach_backlink_posts(conn, [dict(r) for r in rows])
    finally:
        conn.close()


def create_backlink(
    db_path: Path,
    site_name: str,
    url: str,
    submit_url: str | None = None,
    dr: int | None = None,
    category: str = "tool-directory",
    link_type: str = "dofollow",
    requirements: str | None = None,
    notes: str | None = None,
) -> dict[str, Any]:
    """Add a new backlink target by hand."""
    clean_site = site_name.strip()
    clean_url = url.strip()
    if not clean_site or not clean_url:
        raise ValueError("Site name and URL are required.")
    clean_type = link_type.strip().lower()
    if clean_type not in VALID_BACKLINK_LINK_TYPES:
        raise ValueError(
            f"Invalid link_type '{link_type}'. Must be one of {VALID_BACKLINK_LINK_TYPES}."
        )
    now_iso = format_utc_iso(utc_now())
    conn = connect_rw(db_path)
    try:
        ensure_backlinks_schema(conn)
        conn.execute("BEGIN IMMEDIATE;")
        next_num = _next_backlink_number(conn) + 1
        next_id = f"L{next_num:03d}"
        conn.execute(
            """
            INSERT INTO backlinks (
                backlink_id, site_name, url, submit_url, dr, category,
                link_type, requirements, status, notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?)
            """,
            (
                next_id,
                clean_site,
                clean_url,
                (submit_url or "").strip() or None,
                dr,
                category.strip() or "tool-directory",
                clean_type,
                (requirements or "").strip() or None,
                (notes or "").strip() or None,
                now_iso,
                now_iso,
            ),
        )
        created = conn.execute(
            "SELECT * FROM backlinks WHERE backlink_id = ?;", (next_id,)
        ).fetchone()
        conn.execute("COMMIT;")
        return dict(created)
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK;")
        raise
    finally:
        conn.close()


def update_backlink(
    db_path: Path,
    backlink_id: str,
    status: str | None = None,
    post_title: str | None = None,
    post_url: str | None = None,
    target_url: str | None = None,
    rel_check: str | None = None,
    notes: str | None = None,
    note: str | None = None,
    dr: int | None = None,
    category: str | None = None,
    link_type: str | None = None,
    requirements: str | None = None,
    site_name: str | None = None,
    url: str | None = None,
    submit_url: str | None = None,
    clear_blank: bool = False,
) -> dict[str, Any]:
    """Update one backlink target. `note` appends a timestamped line to notes.

    By default a blank text value means "leave unchanged". Pass `clear_blank=True`
    (the web UI does) so an empty field erases the stored value.
    """
    conn = connect_rw(db_path)
    try:
        ensure_backlinks_schema(conn)
        conn.execute("BEGIN IMMEDIATE;")
        row = conn.execute(
            "SELECT * FROM backlinks WHERE backlink_id = ?;", (backlink_id,)
        ).fetchone()
        if row is None:
            raise LookupError(f"Backlink '{backlink_id}' not found.")

        next_status = row["status"]
        completed_at = row["completed_at"]
        if status is not None:
            clean_status = status.strip().lower()
            if clean_status not in VALID_BACKLINK_STATUSES:
                raise ValueError(
                    f"Invalid status '{status}'. Must be one of {VALID_BACKLINK_STATUSES}."
                )
            next_status = clean_status
            completed_at = (
                format_utc_iso(utc_now()) if clean_status == "done" else None
            )

        next_type = row["link_type"]
        if link_type is not None:
            clean_type = link_type.strip().lower()
            if clean_type not in VALID_BACKLINK_LINK_TYPES:
                raise ValueError(f"Invalid link_type '{link_type}'.")
            next_type = clean_type

        next_notes = row["notes"]
        if notes is not None:
            next_notes = notes.strip() or None
        if note is not None and note.strip():
            stamp = utc_now().strftime("%Y-%m-%d")
            line = f"{stamp}: {note.strip()}"
            next_notes = f"{next_notes}\n{line}" if next_notes else line

        def pick(value: str | None, current: Any, keep_blank: bool = False) -> Any:
            if value is None:
                return current
            cleaned = value.strip()
            if cleaned:
                return cleaned
            return current if (keep_blank or not clear_blank) else None

        conn.execute(
            """
            UPDATE backlinks
            SET site_name = ?, url = ?, requirements = ?, submit_url = ?, status = ?,
                target_url = ?, post_title = ?, post_url = ?, rel_check = ?,
                notes = ?, dr = ?, category = ?, link_type = ?,
                updated_at = ?, completed_at = ?
            WHERE backlink_id = ?
            """,
            (
                pick(site_name, row["site_name"], keep_blank=True),
                pick(url, row["url"], keep_blank=True),
                pick(requirements, row["requirements"]),
                pick(submit_url, row["submit_url"]),
                next_status,
                pick(target_url, row["target_url"]),
                pick(post_title, row["post_title"]),
                pick(post_url, row["post_url"]),
                pick(rel_check, row["rel_check"]),
                next_notes,
                dr if dr is not None else row["dr"],
                pick(category, row["category"]),
                next_type,
                format_utc_iso(utc_now()),
                completed_at,
                backlink_id,
            ),
        )

        # Keep the first post row in step with the legacy post columns.
        if any(
            value is not None
            for value in (post_title, post_url, target_url, rel_check)
        ):
            first_post = conn.execute(
                "SELECT * FROM backlink_posts WHERE backlink_id = ? "
                "ORDER BY post_id ASC LIMIT 1;",
                (backlink_id,),
            ).fetchone()
            if first_post is None:
                _insert_backlink_post(
                    conn,
                    backlink_id,
                    title=post_title,
                    url=post_url,
                    target_url=target_url,
                    rel_check=rel_check,
                    status=next_status,
                )
            else:
                conn.execute(
                    """
                    UPDATE backlink_posts
                    SET title = ?, url = ?, target_url = ?, rel_check = ?,
                        status = ?, updated_at = ?
                    WHERE post_id = ?
                    """,
                    (
                        pick(post_title, first_post["title"], keep_blank=True),
                        pick(post_url, first_post["url"], keep_blank=True),
                        pick(target_url, first_post["target_url"], keep_blank=True),
                        pick(rel_check, first_post["rel_check"], keep_blank=True),
                        first_post["status"],
                        format_utc_iso(utc_now()),
                        first_post["post_id"],
                    ),
                )

        updated = conn.execute(
            "SELECT * FROM backlinks WHERE backlink_id = ?;", (backlink_id,)
        ).fetchone()
        conn.execute("COMMIT;")
        return dict(updated)
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK;")
        raise
    finally:
        conn.close()


def add_backlink_post(
    db_path: Path,
    backlink_id: str,
    title: str | None = None,
    url: str | None = None,
    target_url: str | None = None,
    rel_check: str | None = None,
    status: str = "todo",
    notes: str | None = None,
) -> dict[str, Any]:
    """Add one post or listing on a tracked site."""
    conn = connect_rw(db_path)
    try:
        ensure_backlinks_schema(conn)
        conn.execute("BEGIN IMMEDIATE;")
        exists = conn.execute(
            "SELECT 1 FROM backlinks WHERE backlink_id = ?;", (backlink_id,)
        ).fetchone()
        if exists is None:
            raise LookupError(f"Backlink '{backlink_id}' not found.")
        post = _insert_backlink_post(
            conn,
            backlink_id,
            title=title,
            url=url,
            target_url=target_url,
            rel_check=rel_check,
            status=status,
            notes=notes,
        )
        conn.execute("COMMIT;")
        return post
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK;")
        raise
    finally:
        conn.close()


def update_backlink_post(
    db_path: Path,
    backlink_id: str,
    post_id: str,
    title: str | None = None,
    url: str | None = None,
    target_url: str | None = None,
    rel_check: str | None = None,
    status: str | None = None,
    notes: str | None = None,
    clear_blank: bool = False,
) -> dict[str, Any]:
    """Update one post on a site. A blank value clears the field when asked."""
    conn = connect_rw(db_path)
    try:
        ensure_backlinks_schema(conn)
        conn.execute("BEGIN IMMEDIATE;")
        row = conn.execute(
            "SELECT * FROM backlink_posts WHERE post_id = ? AND backlink_id = ?;",
            (post_id, backlink_id),
        ).fetchone()
        if row is None:
            raise LookupError(f"Post '{post_id}' not found on '{backlink_id}'.")

        next_status = row["status"]
        if status is not None:
            clean_status = status.strip().lower()
            if clean_status not in VALID_BACKLINK_STATUSES:
                raise ValueError(f"Invalid status '{status}'.")
            next_status = clean_status

        def pick(value: str | None, current: Any) -> Any:
            if value is None:
                return current
            cleaned = value.strip()
            if cleaned:
                return cleaned
            return None if clear_blank else current

        now_iso = format_utc_iso(utc_now())
        conn.execute(
            """
            UPDATE backlink_posts
            SET title = ?, url = ?, target_url = ?, rel_check = ?, status = ?,
                notes = ?, updated_at = ?
            WHERE post_id = ?
            """,
            (
                pick(title, row["title"]),
                pick(url, row["url"]),
                pick(target_url, row["target_url"]),
                pick(rel_check, row["rel_check"]),
                next_status,
                pick(notes, row["notes"]),
                now_iso,
                post_id,
            ),
        )
        conn.execute(
            "UPDATE backlinks SET updated_at = ? WHERE backlink_id = ?;",
            (now_iso, backlink_id),
        )
        updated = conn.execute(
            "SELECT * FROM backlink_posts WHERE post_id = ?;", (post_id,)
        ).fetchone()
        conn.execute("COMMIT;")
        return dict(updated)
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK;")
        raise
    finally:
        conn.close()


def delete_backlink_post(db_path: Path, backlink_id: str, post_id: str) -> None:
    """Delete one post from a site."""
    conn = connect_rw(db_path)
    try:
        ensure_backlinks_schema(conn)
        conn.execute("BEGIN IMMEDIATE;")
        cur = conn.execute(
            "DELETE FROM backlink_posts WHERE post_id = ? AND backlink_id = ?;",
            (post_id, backlink_id),
        )
        if cur.rowcount == 0:
            raise LookupError(f"Post '{post_id}' not found on '{backlink_id}'.")
        conn.execute("COMMIT;")
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK;")
        raise
    finally:
        conn.close()


def delete_backlink(db_path: Path, backlink_id: str) -> None:
    """Delete a tracked backlink target."""
    conn = connect_rw(db_path)
    try:
        ensure_backlinks_schema(conn)
        conn.execute("BEGIN IMMEDIATE;")
        cur = conn.execute(
            "DELETE FROM backlinks WHERE backlink_id = ?;", (backlink_id,)
        )
        if cur.rowcount == 0:
            raise LookupError(f"Backlink '{backlink_id}' not found.")
        conn.execute("COMMIT;")
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK;")
        raise
    finally:
        conn.close()


def read_queue_state(db_path: Path) -> dict[str, Any]:
    """Read summary, all tools with nested blogs, manual_tasks, and server_time in read-only WAL mode."""
    conn = connect_ro(db_path)
    try:
        tools_rows = conn.execute(
            "SELECT * FROM tools ORDER BY tool_id ASC;"
        ).fetchall()
        blog_rows = conn.execute(
            "SELECT * FROM blogs ORDER BY tool_id ASC, blog_id ASC;"
        ).fetchall()
        has_manual = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='manual_tasks';"
        ).fetchone()
        if has_manual:
            manual_rows = conn.execute(
                "SELECT * FROM manual_tasks ORDER BY task_id DESC;"
            ).fetchall()
        else:
            manual_rows = []
        has_backlinks = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='backlinks';"
        ).fetchone()
        if has_backlinks:
            backlink_rows = attach_backlink_posts(
                conn,
                [
                    dict(r)
                    for r in conn.execute(
                        "SELECT * FROM backlinks "
                        "ORDER BY CASE status WHEN 'in_progress' THEN 0 WHEN 'todo' THEN 1 "
                        "WHEN 'done' THEN 2 ELSE 3 END, dr DESC, site_name ASC;"
                    ).fetchall()
                ],
            )
        else:
            backlink_rows = []
    finally:
        conn.close()

    blogs_by_tool: dict[str, list[dict[str, Any]]] = {}
    for b in blog_rows:
        blogs_by_tool.setdefault(b["tool_id"], []).append(dict(b))

    counts = {s: 0 for s in VALID_STATUSES}
    by_agent: dict[str, dict[str, int]] = {}
    tools_list: list[dict[str, Any]] = []

    for t in tools_rows:
        item = dict(t)
        status = item["status"]
        if status in counts:
            counts[status] += 1

        agent = item["agent_name"]
        if agent:
            agent_stats = by_agent.setdefault(
                agent, {"total": 0, "in_progress": 0, "done": 0, "failed": 0}
            )
            agent_stats["total"] += 1
            if status in agent_stats:
                agent_stats[status] += 1

        item["blogs"] = blogs_by_tool.get(item["tool_id"], [])
        tools_list.append(item)

    manual_counts = {s: 0 for s in VALID_TASK_STATUSES}
    manual_tasks = []
    for m in manual_rows:
        m_item = dict(m)
        if m_item["status"] in manual_counts:
            manual_counts[m_item["status"]] += 1
        manual_tasks.append(m_item)

    backlink_counts = {s: 0 for s in VALID_BACKLINK_STATUSES}
    backlink_types = {t: 0 for t in VALID_BACKLINK_LINK_TYPES}
    backlinks = []
    posts_total = 0
    posts_done = 0
    for raw in backlink_rows:
        item_b = raw if isinstance(raw, dict) else dict(raw)
        item_b.setdefault("posts", [])
        if item_b["status"] in backlink_counts:
            backlink_counts[item_b["status"]] += 1
        if item_b["link_type"] in backlink_types:
            backlink_types[item_b["link_type"]] += 1
        posts_total += len(item_b["posts"])
        posts_done += sum(1 for p in item_b["posts"] if p["status"] == "done")
        backlinks.append(item_b)

    return {
        "server_time": format_utc_iso(utc_now()),
        "summary": {
            "total": len(tools_list),
            **counts,
            "by_agent": dict(sorted(by_agent.items())),
            "manual_tasks": {
                "total": len(manual_tasks),
                **manual_counts,
            },
            "backlinks": {
                "total": len(backlinks),
                **backlink_counts,
                "link_types": backlink_types,
                "posts": {"total": posts_total, "done": posts_done},
            },
        },
        "tools": tools_list,
        "manual_tasks": manual_tasks,
        "backlinks": backlinks,
    }


def format_elapsed(claimed_at: str | None, now: dt.datetime) -> str:
    """Format elapsed duration since claimed_at as HH:MM:SS."""
    claimed_dt = parse_utc_iso(claimed_at)
    if claimed_dt is None:
        return "-"
    delta_secs = max(0, int((now - claimed_dt).total_seconds()))
    hours, rem = divmod(delta_secs, 3600)
    minutes, seconds = divmod(rem, 60)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}"


def print_status(db_path: Path) -> None:
    """Print a compact summary table of queue status, agents, and active tools."""
    state = read_queue_state(db_path)
    summary = state["summary"]
    tools = state["tools"]
    now = utc_now()

    print("=== Queue Summary ===")
    print(
        f"Total: {summary['total']} | "
        f"todo: {summary['todo']} | "
        f"in_progress: {summary['in_progress']} | "
        f"done: {summary['done']} | "
        f"failed: {summary['failed']}"
    )

    print("\n=== By Agent ===")
    by_agent = summary["by_agent"]
    if not by_agent:
        print("(no agent activity yet)")
    else:
        print(f"{'Agent':<20} {'Total':>6} {'Active':>7} {'Done':>6} {'Failed':>7}")
        print("-" * 50)
        for agent, stats in by_agent.items():
            print(
                f"{agent:<20} {stats['total']:>6} {stats['in_progress']:>7} "
                f"{stats['done']:>6} {stats['failed']:>7}"
            )

    active = [t for t in tools if t["status"] == "in_progress"]
    print("\n=== Active In-Progress Tools ===")
    if not active:
        print("(none)")
    else:
        print(
            f"{'ID':<6} {'Agent':<16} {'Elapsed':<10} {'Claimed At (UTC)':<22} {'Slug':<28} {'Branch'}"
        )
        print("-" * 105)
        for t in active:
            elapsed = format_elapsed(t["claimed_at"], now)
            print(
                f"{t['tool_id']:<6} "
                f"{(t['agent_name'] or '-'):<16} "
                f"{elapsed:<10} "
                f"{(t['claimed_at'] or '-'):<22} "
                f"{t['suggested_url_slug']:<28} "
                f"{t['branch_name'] or '-'}"
            )


def export_csv(db_path: Path, output_csv: Path) -> int:
    """Export the current tools table to CSV."""
    conn = connect_ro(db_path)
    try:
        rows = conn.execute("SELECT * FROM tools ORDER BY tool_id ASC;").fetchall()
    finally:
        conn.close()

    output_csv.parent.mkdir(parents=True, exist_ok=True)
    with output_csv.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=TOOLS_EXPORT_COLUMNS)
        writer.writeheader()
        for row in rows:
            writer.writerow({col: row[col] for col in TOOLS_EXPORT_COLUMNS})
    return len(rows)


AGENT_CLI_PROFILES: dict[str, dict[str, Any]] = {
    "agy": {
        "label": "Antigravity CLI (agy)",
        "binary": "agy",
        "mode": "stdin",
    },
    "opencode": {
        "label": "OpenCode CLI (opencode)",
        "binary": "opencode",
        "mode": "file",
    },
    "codex": {
        "label": "OpenAI Codex CLI (codex)",
        "binary": "codex",
        "mode": "stdin",
    },
    "claude": {
        "label": "Claude Code CLI (claude)",
        "binary": "claude",
        "mode": "stdin",
    },
    "gemini": {
        "label": "Gemini CLI (gemini)",
        "binary": "gemini",
        "mode": "stdin",
    },
}


def detect_agent_clis() -> list[dict[str, Any]]:
    """Return available coding agent CLIs found on PATH."""
    clis: list[dict[str, Any]] = []
    for key, profile in AGENT_CLI_PROFILES.items():
        resolved = shutil.which(profile["binary"])
        clis.append(
            {
                "id": key,
                "label": profile["label"],
                "available": resolved is not None,
                "path": resolved,
            }
        )
    return clis


def list_git_worktrees(repo_dir: Path) -> list[dict[str, str]]:
    """Return all git worktrees for the current repository."""
    fallback = [{"path": str(repo_dir.resolve()), "branch": "main"}]
    try:
        proc = subprocess.run(
            ["git", "worktree", "list", "--porcelain"],
            cwd=str(repo_dir),
            capture_output=True,
            text=True,
            timeout=3,
            check=False,
        )
        if proc.returncode != 0:
            return fallback
        worktrees: list[dict[str, str]] = []
        current: dict[str, str] = {}
        for raw_line in proc.stdout.splitlines():
            line = raw_line.strip()
            if not line:
                if current.get("path"):
                    worktrees.append(current)
                current = {}
                continue
            if line.startswith("worktree "):
                current["path"] = str(Path(line[len("worktree ") :]).resolve())
            elif line.startswith("branch "):
                ref = line[len("branch ") :]
                current["branch"] = ref.replace("refs/heads/", "")
            elif line == "detached":
                current["branch"] = "detached"
        if current.get("path"):
            worktrees.append(current)
        return worktrees or fallback
    except Exception:
        return fallback


class AgentRunManager:
    """Manage background coding-agent subprocesses launched from the monitor UI."""

    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self.repo_root = BASE_DIR.parent.parent.resolve()
        self.runs_dir = BASE_DIR / ".runs"
        self._lock = threading.Lock()
        self._runs: dict[str, dict[str, Any]] = {}
        self._procs: dict[str, subprocess.Popen[Any]] = {}
        self._counter = 0

    def _build_command(
        self, agent_cli: str, exe_path: str, prompt_file: Path
    ) -> tuple[list[str], str]:
        if agent_cli == "agy":
            return [exe_path, "--print", "--mode", "auto"], "stdin"
        if agent_cli == "opencode":
            return [
                exe_path,
                "run",
                "--auto",
                "-f",
                str(prompt_file),
                "Follow every instruction in the attached prompt file.",
            ], "file"
        if agent_cli == "codex":
            return [exe_path, "exec", "--full-auto", "-"], "stdin"
        if agent_cli == "claude":
            return [exe_path, "-p", "--permission-mode", "acceptEdits"], "stdin"
        if agent_cli == "gemini":
            return [exe_path, "-y"], "stdin"
        raise ValueError(f"Unsupported agent_cli '{agent_cli}'.")

    def start_run(
        self,
        agent_cli: str,
        agent_name: str,
        workdir: str,
        prompt_text: str,
        target_id: str | None = None,
        playwright_port: int | None = None,
    ) -> dict[str, Any]:
        if agent_cli not in AGENT_CLI_PROFILES:
            raise ValueError(f"Unsupported agent_cli '{agent_cli}'.")
        if not prompt_text.strip():
            raise ValueError("Prompt text cannot be empty.")

        exe_path = shutil.which(AGENT_CLI_PROFILES[agent_cli]["binary"])
        if not exe_path:
            raise FileNotFoundError(
                f"Agent CLI '{agent_cli}' was not found on PATH."
            )

        allowed_workdirs = {
            str(Path(wt["path"]).resolve())
            for wt in list_git_worktrees(self.repo_root)
        }
        resolved_workdir = str(Path(workdir).resolve()) if workdir else str(self.repo_root)
        if resolved_workdir not in allowed_workdirs:
            raise ValueError(
                f"Workdir '{resolved_workdir}' is not one of the repository worktrees."
            )

        self.runs_dir.mkdir(parents=True, exist_ok=True)
        with self._lock:
            self._counter += 1
            run_id = f"R{self._counter:03d}-{utc_now().strftime('%H%M%S')}"

        prompt_file = self.runs_dir / f"{run_id}.prompt.md"
        log_file = self.runs_dir / f"{run_id}.log"
        prompt_file.write_text(prompt_text, encoding="utf-8")

        cmd, input_mode = self._build_command(agent_cli, exe_path, prompt_file)
        env = os.environ.copy()
        env["QUEUE_DB"] = str(self.db_path.resolve())
        if playwright_port:
            env["PLAYWRIGHT_PORT"] = str(int(playwright_port))

        log_fp = log_file.open("wb")
        stdin_pipe = subprocess.PIPE if input_mode == "stdin" else subprocess.DEVNULL
        proc = subprocess.Popen(
            cmd,
            cwd=resolved_workdir,
            env=env,
            stdin=stdin_pipe,
            stdout=log_fp,
            stderr=subprocess.STDOUT,
        )
        if input_mode == "stdin" and proc.stdin is not None:
            proc.stdin.write(prompt_text.encode("utf-8"))
            proc.stdin.close()

        run_info: dict[str, Any] = {
            "run_id": run_id,
            "agent_cli": agent_cli,
            "agent_name": agent_name.strip() or f"{agent_cli}-ui",
            "workdir": resolved_workdir,
            "target_id": target_id or None,
            "playwright_port": playwright_port,
            "pid": proc.pid,
            "status": "running",
            "exit_code": None,
            "started_at": format_utc_iso(utc_now()),
            "finished_at": None,
            "log_file": str(log_file),
            "command": " ".join(cmd),
        }

        with self._lock:
            self._runs[run_id] = run_info
            self._procs[run_id] = proc

        def _waiter() -> None:
            rc = proc.wait()
            try:
                log_fp.close()
            except Exception:
                pass
            with self._lock:
                info = self._runs[run_id]
                if info["status"] != "stopped":
                    info["status"] = "completed" if rc == 0 else "failed"
                info["exit_code"] = rc
                info["finished_at"] = format_utc_iso(utc_now())

        threading.Thread(target=_waiter, daemon=True).start()
        return dict(run_info)

    def list_runs(self) -> list[dict[str, Any]]:
        with self._lock:
            return [
                dict(r)
                for r in sorted(
                    self._runs.values(),
                    key=lambda x: x["started_at"],
                    reverse=True,
                )
            ]

    def get_run_detail(self, run_id: str, tail_bytes: int = 32768) -> dict[str, Any]:
        with self._lock:
            if run_id not in self._runs:
                raise LookupError(f"Run '{run_id}' not found.")
            info = dict(self._runs[run_id])

        log_path = Path(info["log_file"])
        log_text = ""
        if log_path.exists():
            data = log_path.read_bytes()
            if len(data) > tail_bytes:
                data = data[-tail_bytes:]
            log_text = data.decode("utf-8", errors="replace")
        info["log"] = log_text
        return info

    def stop_run(self, run_id: str) -> dict[str, Any]:
        with self._lock:
            if run_id not in self._runs:
                raise LookupError(f"Run '{run_id}' not found.")
            proc = self._procs[run_id]
            info = self._runs[run_id]
            if proc.poll() is None:
                proc.terminate()
                info["status"] = "stopped"
                info["finished_at"] = format_utc_iso(utc_now())
            return dict(info)


DASHBOARD_HTML = r"""<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Solo Tools Queue Monitor</title>
  <style>
    :root {
      --bg: #0b0f14;
      --surface: #121821;
      --surface-2: #18212d;
      --border: #253142;
      --text: #e6edf3;
      --muted: #8b9bb0;
      --accent: #3b82f6;
      --green: #22c55e;
      --green-bg: rgba(34, 197, 94, 0.14);
      --amber: #f59e0b;
      --amber-bg: rgba(245, 158, 11, 0.14);
      --red: #ef4444;
      --red-bg: rgba(239, 68, 68, 0.14);
      --slate: #94a3b8;
      --slate-bg: rgba(148, 163, 184, 0.14);
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    html[data-theme="light"] {
      --bg: #f6f8fa;
      --surface: #ffffff;
      --surface-2: #f1f5f9;
      --border: #d0d7de;
      --text: #0f172a;
      --muted: #57606a;
      --accent: #2563eb;
      --green: #16a34a;
      --green-bg: rgba(22, 163, 74, 0.12);
      --amber: #d97706;
      --amber-bg: rgba(217, 119, 6, 0.12);
      --red: #dc2626;
      --red-bg: rgba(220, 38, 38, 0.12);
      --slate: #475569;
      --slate-bg: rgba(71, 85, 105, 0.1);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: var(--sans);
      font-size: 14px;
      line-height: 1.45;
    }
    .wrap {
      max-width: 1360px;
      margin: 0 auto;
      padding: 20px 24px 48px;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 18px;
    }
    .title-group { display: flex; align-items: center; gap: 12px; }
    h1 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.02em; }
    .live-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      border: 1px solid var(--border);
      background: var(--surface);
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--green);
      box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.7);
      animation: pulse 1.8s infinite;
    }
    .live-pill.paused .dot {
      background: var(--amber);
      animation: none;
    }
    @keyframes pulse {
      0% { box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.65); }
      70% { box-shadow: 0 0 0 7px rgba(34, 197, 94, 0); }
      100% { box-shadow: 0 0 0 0 rgba(34, 197, 94, 0); }
    }
    .controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .meta-time { color: var(--muted); font-family: var(--mono); font-size: 12px; margin-right: 4px; }
    button, select, input {
      font: inherit;
      color: var(--text);
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 6px 11px;
    }
    button { cursor: pointer; font-weight: 500; transition: border-color 0.15s, background 0.15s; }
    button:hover { border-color: var(--accent); }
    button.btn-release {
      padding: 4px 9px;
      font-size: 12px;
      color: var(--amber);
      border-color: rgba(245, 158, 11, 0.4);
      background: var(--amber-bg);
    }
    button.btn-release:hover { border-color: var(--amber); }

    .summary-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 12px;
      margin-bottom: 14px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 12px 14px;
    }
    .card-label { color: var(--muted); font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }
    .card-val { font-size: 26px; font-weight: 700; font-family: var(--mono); margin-top: 2px; }
    .c-todo { color: var(--slate); }
    .c-prog { color: var(--amber); }
    .c-done { color: var(--green); }
    .c-fail { color: var(--red); }

    .progress-bar {
      height: 6px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 999px;
      overflow: hidden;
      display: flex;
      margin-bottom: 16px;
    }
    .seg-done { background: var(--green); }
    .seg-prog { background: var(--amber); }
    .seg-fail { background: var(--red); }

    .agent-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
      margin-bottom: 18px;
    }
    .agent-chip {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 5px 10px;
      border-radius: 6px;
      background: var(--surface);
      border: 1px solid var(--border);
      font-size: 12px;
      cursor: pointer;
    }
    .agent-chip.active { border-color: var(--accent); background: var(--surface-2); }
    .mono { font-family: var(--mono); }

    .section-title {
      font-size: 13px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--muted);
      margin: 18px 0 10px;
    }
    .active-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
      gap: 10px;
      margin-bottom: 18px;
    }
    .active-card {
      background: var(--surface);
      border: 1px solid rgba(245, 158, 11, 0.45);
      border-radius: 8px;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .active-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .timer { font-family: var(--mono); font-size: 13px; font-weight: 700; color: var(--amber); }

    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 12px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 10px;
    }
    .filters input[type="search"] { flex: 1 1 240px; min-width: 180px; }

    .table-wrap {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      overflow-x: auto;
    }
    table { width: 100%; border-collapse: collapse; text-align: left; }
    th {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--muted);
      padding: 10px 12px;
      border-bottom: 1px solid var(--border);
      background: var(--surface-2);
      white-space: nowrap;
    }
    td {
      padding: 10px 12px;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    tr.tool-row { cursor: pointer; transition: background 0.1s; }
    tr.tool-row:hover { background: var(--surface-2); }
    tr.tool-row.is-in-progress { background: rgba(245, 158, 11, 0.05); }
    tr.detail-row td { background: var(--surface-2); padding: 14px 18px; }

    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      font-family: var(--mono);
      white-space: nowrap;
    }
    .b-todo { color: var(--slate); background: var(--slate-bg); }
    .b-in_progress { color: var(--amber); background: var(--amber-bg); }
    .b-done { color: var(--green); background: var(--green-bg); }
    .b-failed { color: var(--red); background: var(--red-bg); }
    .b-comp { color: var(--muted); border: 1px solid var(--border); }

    .sub { color: var(--muted); font-size: 12px; margin-top: 2px; }
    .blogs-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 10px;
      margin-top: 10px;
    }
    .blog-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 10px 12px;
    }
    .blog-title { font-weight: 600; margin: 4px 0; }
    .hook-box {
      margin-top: 6px;
      padding: 6px 8px;
      background: var(--surface-2);
      border-left: 3px solid var(--accent);
      font-size: 12px;
      border-radius: 0 4px 4px 0;
    }
    .detail-meta {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 8px;
      font-size: 12px;
    }
    .error-banner {
      display: none;
      padding: 10px 14px;
      margin-bottom: 12px;
      border-radius: 6px;
      background: var(--red-bg);
      border: 1px solid var(--red);
      color: var(--red);
    }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }

    button.btn-primary {
      background: var(--accent);
      color: #ffffff;
      border-color: var(--accent);
      font-weight: 600;
    }
    button.btn-primary:hover { filter: brightness(1.08); }
    button.btn-sm {
      padding: 4px 8px;
      font-size: 11px;
    }
    button.btn-done {
      padding: 4px 8px;
      font-size: 11px;
      color: var(--green);
      border-color: rgba(34, 197, 94, 0.45);
      background: var(--green-bg);
    }
    button.btn-danger {
      padding: 4px 8px;
      font-size: 11px;
      color: var(--red);
      border-color: rgba(239, 68, 68, 0.45);
      background: var(--red-bg);
    }
    .actions-cell { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }

    .tabs {
      display: flex;
      gap: 8px;
      margin: 14px 0 12px;
      border-bottom: 1px solid var(--border);
      padding-bottom: 8px;
    }
    .tab-btn {
      padding: 7px 14px;
      border-radius: 6px;
      font-weight: 600;
      font-size: 13px;
      background: transparent;
      border: 1px solid transparent;
      color: var(--muted);
    }
    .tab-btn.active {
      background: var(--surface);
      border-color: var(--border);
      color: var(--text);
    }
    .b-high { color: var(--red); background: var(--red-bg); }
    .b-medium { color: var(--amber); background: var(--amber-bg); }
    .b-low { color: var(--slate); background: var(--slate-bg); }
    .b-type { color: var(--accent); background: rgba(59, 130, 246, 0.14); }

    .modal-backdrop {
      display: none;
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.62);
      align-items: center;
      justify-content: center;
      padding: 16px;
      z-index: 50;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      width: 100%;
      max-width: 560px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 18px 20px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
    }
    .modal-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 14px;
    }
    .modal-head h2 { margin: 0; font-size: 16px; }
    .form-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .form-field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; }
    .form-field label { font-size: 12px; font-weight: 600; color: var(--muted); }
    .form-field textarea {
      font: inherit;
      color: var(--text);
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 8px 10px;
      min-height: 88px;
      resize: vertical;
    }
    .form-field input, .form-field select { background: var(--bg); }
    .modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
    .modal.modal-wide { max-width: 860px; max-height: 92vh; overflow-y: auto; }
    .prompt-textarea {
      font-family: var(--mono) !important;
      font-size: 12px !important;
      min-height: 240px !important;
      line-height: 1.5;
    }
    .launch-box {
      margin-top: 12px;
      padding: 12px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--surface-2);
    }
    .log-box {
      margin-top: 10px;
      padding: 10px 12px;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      font-family: var(--mono);
      font-size: 12px;
      max-height: 220px;
      overflow: auto;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .b-running { color: var(--amber); background: var(--amber-bg); }
    .b-completed { color: var(--green); background: var(--green-bg); }
    .b-stopped { color: var(--slate); background: var(--slate-bg); }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div class="title-group">
        <h1>Solo Tools Queue Monitor</h1>
        <span id="livePill" class="live-pill">
          <span class="dot"></span>
          <span id="liveLabel">Live</span>
        </span>
      </div>
      <div class="controls">
        <span id="lastUpdated" class="meta-time">Syncing...</span>
        <button id="openPromptModalBtn" type="button">Prompt &amp; Launch</button>
        <button id="openTaskModalBtn" type="button" class="btn-primary">+ Add Task / Finding</button>
        <button id="togglePollBtn" type="button">Pause</button>
        <button id="themeBtn" type="button">Light Mode</button>
      </div>
    </header>

    <div id="errorBanner" class="error-banner"></div>

    <section class="summary-grid" id="summaryGrid"></section>
    <div class="progress-bar" id="progressBar"></div>
    <div class="agent-strip" id="agentStrip"></div>

    <div class="tabs">
      <button id="tabTools" type="button" class="tab-btn active">Tool Pipeline</button>
      <button id="tabTasks" type="button" class="tab-btn">Manual Tasks &amp; Findings</button>
      <a href="/backlinks" class="tab-btn" style="text-decoration:none;">Backlinks</a>
      <button id="tabRuns" type="button" class="tab-btn">Agent Runs (0)</button>
    </div>

    <div id="toolsSection">
      <div id="activeSection" style="display:none;">
        <div class="section-title">Active In-Progress</div>
        <div class="active-grid" id="activeGrid"></div>
      </div>

      <div class="filters">
        <input id="searchInput" type="search" placeholder="Search ID, idea, slug, keyword, notes, or blog..." />
        <select id="statusFilter">
          <option value="">All Statuses</option>
          <option value="todo">todo</option>
          <option value="in_progress">in_progress</option>
          <option value="done">done</option>
          <option value="failed">failed</option>
        </select>
        <select id="categoryFilter"><option value="">All Categories</option></select>
        <select id="agentFilter"><option value="">All Agents</option></select>
        <select id="complexityFilter">
          <option value="">All Complexity</option>
          <option value="Low">Low</option>
          <option value="Medium">Medium</option>
        </select>
        <button id="clearFiltersBtn" type="button">Clear</button>
      </div>

      <div id="resultCount" class="sub" style="margin-bottom: 8px;"></div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th style="width:28px;"></th>
              <th>ID</th>
              <th>Status</th>
              <th>Complexity</th>
              <th>Category</th>
              <th>Tool &amp; Slug</th>
              <th>Agent &amp; Branch</th>
              <th>Timing</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody id="toolsTbody"></tbody>
        </table>
      </div>
    </div>

    <div id="tasksSection" style="display:none;">
      <div class="filters">
        <input id="taskSearchInput" type="search" placeholder="Search task ID, title, tool ID, agent, or details..." />
        <select id="taskStatusFilter">
          <option value="">All Statuses</option>
          <option value="todo">todo</option>
          <option value="in_progress">in_progress</option>
          <option value="done">done</option>
        </select>
        <select id="taskTypeFilter">
          <option value="">All Types</option>
          <option value="verification">verification</option>
          <option value="change">change</option>
          <option value="bug">bug</option>
          <option value="chore">chore</option>
        </select>
        <select id="taskPriorityFilter">
          <option value="">All Priorities</option>
          <option value="high">high</option>
          <option value="medium">medium</option>
          <option value="low">low</option>
        </select>
        <button id="clearTaskFiltersBtn" type="button">Clear</button>
        <button id="inlineAddTaskBtn" type="button" class="btn-primary">+ New Finding / Task</button>
      </div>

      <div id="tasksResultCount" class="sub" style="margin-bottom: 8px;"></div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Priority</th>
              <th>Type</th>
              <th>Status</th>
              <th>Tool</th>
              <th>Title &amp; Findings</th>
              <th>Agent</th>
              <th>Created / Done</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="tasksTbody"></tbody>
        </table>
      </div>
    </div>

    <div id="runsSection" style="display:none;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;flex-wrap:wrap;">
        <div class="sub" id="runsCount">No agent runs launched from UI yet.</div>
        <button id="launchFromRunsBtn" type="button" class="btn-primary">+ Prompt &amp; Launch Agent</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Run ID</th>
              <th>Status</th>
              <th>CLI</th>
              <th>Agent Name</th>
              <th>Target</th>
              <th>Worktree</th>
              <th>Started / Exit</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="runsTbody"></tbody>
        </table>
      </div>
      <div id="runLogPanel" style="display:none;margin-top:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <strong id="runLogTitle" class="mono">Run Log</strong>
          <div style="display:flex;gap:8px;">
            <button id="stopActiveRunBtn" type="button" class="btn-danger" style="display:none;">Stop Run</button>
            <button id="closeRunLogBtn" type="button" class="btn-sm">Close Log</button>
          </div>
        </div>
        <pre id="runLogOutput" class="log-box"></pre>
      </div>
    </div>
  </div>

  <div id="promptModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="promptModalTitle">
    <div class="modal modal-wide">
      <div class="modal-head">
        <h2 id="promptModalTitle">Reusable Prompt Studio &amp; Agent Launcher</h2>
        <button id="closePromptModalBtn" type="button" class="btn-sm">Close</button>
      </div>
      <div class="form-grid">
        <div class="form-field">
          <label for="promptTemplateSelect">Prompt Template</label>
          <select id="promptTemplateSelect">
            <option value="repo">Repo-Aligned Prompt (pnpm / Astro / Biome / Queue Protocol)</option>
            <option value="exact">Exact Original Prompt (with placeholders filled)</option>
            <option value="finding">Manual Verification / Fix Task Prompt</option>
          </select>
        </div>
        <div class="form-field">
          <label for="promptDomainInput">Base Domain ({{DOMAIN}})</label>
          <input id="promptDomainInput" type="text" value="pravinbuilds.dev" />
        </div>
      </div>
      <div class="form-grid">
        <div class="form-field">
          <label for="promptSeedInput">Seed Idea ({{SEED_IDEA}})</label>
          <input id="promptSeedInput" type="text" placeholder="e.g. parse HAR file to curl commands" />
        </div>
        <div class="form-field">
          <label for="promptNicheInput">Target Audience / Niche ({{NICHE}})</label>
          <input id="promptNicheInput" type="text" placeholder="e.g. QA engineers reproducing browser bugs" />
        </div>
      </div>
      <div class="form-grid">
        <div class="form-field">
          <label for="promptTargetIdInput">Tool / Task ID (optional)</label>
          <input id="promptTargetIdInput" type="text" placeholder="e.g. T002 or M001 (leave blank to auto-claim)" />
        </div>
        <div class="form-field">
          <label for="promptAgentNameInput">Agent Name (for Queue Protocol)</label>
          <input id="promptAgentNameInput" type="text" value="agent-1" />
        </div>
      </div>
      <div class="form-field">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <label for="promptOutputTextarea">Rendered Prompt (editable before Copy / Launch)</label>
          <button id="regenPromptBtn" type="button" class="btn-sm">Reset from Fields</button>
        </div>
        <textarea id="promptOutputTextarea" class="prompt-textarea"></textarea>
      </div>
      <div class="modal-actions" style="justify-content:space-between;">
        <div class="sub" id="promptCopyStatus"></div>
        <div style="display:flex;gap:8px;">
          <button id="copyPromptBtn" type="button" class="btn-primary">Copy Prompt</button>
        </div>
      </div>

      <div class="launch-box">
        <div style="font-weight:700;font-size:13px;margin-bottom:8px;">Trigger Coding Agent Directly from Monitor UI</div>
        <div class="form-grid">
          <div class="form-field" style="margin-bottom:6px;">
            <label for="launchCliSelect">Coding Agent CLI</label>
            <select id="launchCliSelect"></select>
          </div>
          <div class="form-field" style="margin-bottom:6px;">
            <label for="launchWorkdirSelect">Git Worktree / Working Directory</label>
            <select id="launchWorkdirSelect"></select>
          </div>
        </div>
        <div class="form-grid" style="align-items:end;">
          <div class="form-field" style="margin-bottom:0;">
            <label for="launchPortInput">PLAYWRIGHT_PORT (unique per worktree)</label>
            <input id="launchPortInput" type="number" value="4321" min="1024" max="65535" />
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button id="launchAgentBtn" type="button" class="btn-primary">Launch Agent Run</button>
          </div>
        </div>
        <div id="launchStatusMsg" class="sub" style="margin-top:6px;"></div>
      </div>
    </div>
  </div>

  <div id="taskModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="taskModalTitle">
    <div class="modal">
      <div class="modal-head">
        <h2 id="taskModalTitle">Add Manual Task / Verification Finding</h2>
        <button id="closeTaskModalBtn" type="button" class="btn-sm">Close</button>
      </div>
      <form id="taskForm">
        <div class="form-field">
          <label for="taskTitleInput">Title *</label>
          <input id="taskTitleInput" type="text" required placeholder="e.g. Fix dark-mode contrast on /tools/curl-to-javascript-fetch" />
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="taskTypeInput">Type</label>
            <select id="taskTypeInput">
              <option value="verification">Verification Finding</option>
              <option value="change">Additional Change</option>
              <option value="bug">Bug Fix</option>
              <option value="chore">Chore / Infra</option>
            </select>
          </div>
          <div class="form-field">
            <label for="taskPriorityInput">Priority</label>
            <select id="taskPriorityInput">
              <option value="high">High</option>
              <option value="medium" selected>Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label for="taskToolInput">Related Tool ID / Slug (optional)</label>
            <input id="taskToolInput" type="text" list="toolsDatalist" placeholder="e.g. T001 or json-formatter" />
            <datalist id="toolsDatalist"></datalist>
          </div>
          <div class="form-field">
            <label for="taskAgentInput">Assigned Agent (optional)</label>
            <input id="taskAgentInput" type="text" placeholder="e.g. agent-1" />
          </div>
        </div>
        <div class="form-field">
          <label for="taskDetailsInput">Details / Repro Steps / Acceptance Notes</label>
          <textarea id="taskDetailsInput" placeholder="What you observed during manual verification or what needs to change..."></textarea>
        </div>
        <div class="modal-actions">
          <button id="cancelTaskModalBtn" type="button">Cancel</button>
          <button type="submit" class="btn-primary">Save Task</button>
        </div>
      </form>
    </div>
  </div>

  <script>
    const state = {
      data: null,
      paused: false,
      activeTab: "tools",
      clockOffsetMs: 0,
      expanded: new Set(),
      filters: {
        search: "",
        status: "",
        category: "",
        agent: "",
        complexity: ""
      },
      taskFilters: {
        search: "",
        status: "",
        type: "",
        priority: ""
      }
    };

    const el = (tag, attrs = {}, text = null) => {
      const node = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "className") node.className = v;
        else if (k === "style") node.setAttribute("style", v);
        else node.setAttribute(k, v);
      }
      if (text !== null && text !== undefined) node.textContent = String(text);
      return node;
    };

    function formatElapsed(claimedAtIso) {
      if (!claimedAtIso) return "-";
      const claimedMs = Date.parse(claimedAtIso);
      if (Number.isNaN(claimedMs)) return "-";
      const nowMs = Date.now() + state.clockOffsetMs;
      const secs = Math.max(0, Math.floor((nowMs - claimedMs) / 1000));
      const h = String(Math.floor(secs / 3600)).padStart(2, "0");
      const m = String(Math.floor((secs % 3600) / 60)).padStart(2, "0");
      const s = String(secs % 60).padStart(2, "0");
      return `${h}:${m}:${s}`;
    }

    function updateTimers() {
      document.querySelectorAll("[data-claimed-at]").forEach((node) => {
        node.textContent = formatElapsed(node.getAttribute("data-claimed-at"));
      });
    }

    async function releaseTool(toolId) {
      try {
        const res = await fetch(`/api/release/${encodeURIComponent(toolId)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "Released from UI" })
        });
        const payload = await res.json();
        if (!res.ok) throw new Error(payload.error || "Release failed");
        await fetchState();
      } catch (err) {
        showError(err.message);
      }
    }

    function showError(msg) {
      const banner = document.getElementById("errorBanner");
      if (!msg) {
        banner.style.display = "none";
        banner.textContent = "";
      } else {
        banner.style.display = "block";
        banner.textContent = msg;
      }
    }

    function syncSelectOptions(selectEl, values, defaultLabel) {
      const current = selectEl.value;
      selectEl.innerHTML = "";
      selectEl.appendChild(el("option", { value: "" }, defaultLabel));
      values.forEach((v) => {
        selectEl.appendChild(el("option", { value: v }, v));
      });
      if (values.includes(current)) {
        selectEl.value = current;
      }
    }

    function matchesFilters(tool) {
      const f = state.filters;
      if (f.status && tool.status !== f.status) return false;
      if (f.category && tool.category !== f.category) return false;
      if (f.agent && (tool.agent_name || "") !== f.agent) return false;
      if (f.complexity && tool.build_complexity !== f.complexity) return false;
      if (f.search) {
        const q = f.search.toLowerCase();
        const hay = [
          tool.tool_id,
          tool.category,
          tool.seed_idea,
          tool.suggested_url_slug,
          tool.primary_long_tail_keyword,
          tool.agent_name,
          tool.branch_name,
          tool.notes,
          ...(tool.blogs || []).flatMap((b) => [b.blog_id, b.blog_post_title, b.llm_citation_hook])
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }

    function renderSummary(summary) {
      const grid = document.getElementById("summaryGrid");
      grid.innerHTML = "";
      const cards = [
        ["Total Tools", summary.total, ""],
        ["Todo", summary.todo, "c-todo"],
        ["In Progress", summary.in_progress, "c-prog"],
        ["Done", summary.done, "c-done"],
        ["Failed", summary.failed, "c-fail"]
      ];
      cards.forEach(([label, val, cls]) => {
        const card = el("div", { className: "card" });
        card.appendChild(el("div", { className: "card-label" }, label));
        card.appendChild(el("div", { className: `card-val ${cls}` }, val));
        grid.appendChild(card);
      });

      const bar = document.getElementById("progressBar");
      bar.innerHTML = "";
      const total = Math.max(1, summary.total || 1);
      [
        ["seg-done", summary.done],
        ["seg-prog", summary.in_progress],
        ["seg-fail", summary.failed]
      ].forEach(([cls, count]) => {
        if (count > 0) {
          bar.appendChild(el("div", { className: cls, style: `width:${(count / total) * 100}%` }));
        }
      });

      const strip = document.getElementById("agentStrip");
      strip.innerHTML = "";
      const agents = Object.entries(summary.by_agent || {});
      if (agents.length > 0) {
        strip.appendChild(el("span", { className: "sub", style: "margin-right:4px;" }, "Agents:"));
        agents.forEach(([agentName, stats]) => {
          const activeCls = state.filters.agent === agentName ? " active" : "";
          const chip = el("button", { type: "button", className: `agent-chip${activeCls}` });
          chip.appendChild(el("strong", { className: "mono" }, agentName));
          chip.appendChild(
            el("span", { className: "sub", style: "margin:0;" },
              `${stats.in_progress} active · ${stats.done} done · ${stats.failed} failed`
            )
          );
          chip.addEventListener("click", () => {
            const next = state.filters.agent === agentName ? "" : agentName;
            state.filters.agent = next;
            document.getElementById("agentFilter").value = next;
            renderTable();
            renderSummary(state.data.summary);
          });
          strip.appendChild(chip);
        });
      }
    }

    function renderActive(tools) {
      const active = tools.filter((t) => t.status === "in_progress");
      const section = document.getElementById("activeSection");
      const grid = document.getElementById("activeGrid");
      grid.innerHTML = "";

      if (active.length === 0) {
        section.style.display = "none";
        return;
      }
      section.style.display = "block";
      active.forEach((t) => {
        const card = el("div", { className: "active-card" });
        const top = el("div", { className: "active-top" });
        const left = el("div");
        left.appendChild(el("span", { className: "badge b-in_progress mono" }, t.tool_id));
        left.appendChild(document.createTextNode(" "));
        left.appendChild(el("strong", {}, t.agent_name || "-"));
        top.appendChild(left);

        const right = el("div", { style: "display:flex;align-items:center;gap:8px;" });
        const timer = el("span", { className: "timer", "data-claimed-at": t.claimed_at || "" }, formatElapsed(t.claimed_at));
        right.appendChild(timer);
        const relBtn = el("button", { type: "button", className: "btn-release" }, "Release");
        relBtn.addEventListener("click", () => releaseTool(t.tool_id));
        right.appendChild(relBtn);
        top.appendChild(right);

        card.appendChild(top);
        card.appendChild(el("div", {}, t.seed_idea));
        card.appendChild(el("div", { className: "sub mono" }, `${t.branch_name || "-"} · ${t.claimed_at || ""}`));
        grid.appendChild(card);
      });
    }

    function buildDetailRow(t) {
      const tr = el("tr", { className: "detail-row" });
      const td = el("td", { colspan: "9" });

      const meta = el("div", { className: "detail-meta" });
      const fields = [
        ["Target Audience", t.target_audience],
        ["Primary Keyword", t.primary_long_tail_keyword],
        ["LLM / GEO Angle", t.llm_geo_query_angle],
        ["Notes", t.notes || "-"]
      ];
      fields.forEach(([k, v]) => {
        const box = el("div");
        box.appendChild(el("div", { className: "sub" }, k));
        box.appendChild(el("div", {}, v));
        meta.appendChild(box);
      });
      td.appendChild(meta);

      const blogsTitle = el("div", { className: "section-title", style: "margin:14px 0 8px;" }, `Linked Blogs (${(t.blogs || []).length})`);
      td.appendChild(blogsTitle);

      const bGrid = el("div", { className: "blogs-grid" });
      (t.blogs || []).forEach((b) => {
        const bc = el("div", { className: "blog-card" });
        const head = el("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:6px;" });
        head.appendChild(el("span", { className: "mono sub", style: "margin:0;" }, `${b.blog_id} · ${b.content_angle}`));
        head.appendChild(el("span", { className: `badge b-${b.status}` }, b.status));
        bc.appendChild(head);
        bc.appendChild(el("div", { className: "blog-title" }, b.blog_post_title));
        bc.appendChild(el("div", { className: "sub" }, `Keyword: ${b.target_long_tail_blog_keyword}`));
        const hook = el("div", { className: "hook-box" });
        hook.appendChild(el("strong", {}, "LLM Citation Hook: "));
        hook.appendChild(document.createTextNode(b.llm_citation_hook));
        bc.appendChild(hook);
        bGrid.appendChild(bc);
      });
      td.appendChild(bGrid);

      tr.appendChild(td);
      return tr;
    }

    function renderTable() {
      if (!state.data) return;
      const tools = state.data.tools;
      const statusWeight = { in_progress: 0, failed: 1, todo: 2, done: 3 };
      const filtered = tools
        .filter(matchesFilters)
        .sort((a, b) => {
          const wa = statusWeight[a.status] ?? 9;
          const wb = statusWeight[b.status] ?? 9;
          if (wa !== wb) return wa - wb;
          return a.tool_id.localeCompare(b.tool_id);
        });

      document.getElementById("resultCount").textContent =
        `Showing ${filtered.length} of ${tools.length} tools (click any row to inspect linked blog ideas & LLM citation hooks)`;

      const tbody = document.getElementById("toolsTbody");
      tbody.innerHTML = "";

      filtered.forEach((t) => {
        const isOpen = state.expanded.has(t.tool_id);
        const tr = el("tr", {
          className: `tool-row ${t.status === "in_progress" ? "is-in-progress" : ""}`
        });
        tr.addEventListener("click", () => {
          if (state.expanded.has(t.tool_id)) state.expanded.delete(t.tool_id);
          else state.expanded.add(t.tool_id);
          renderTable();
        });

        tr.appendChild(el("td", { className: "mono sub" }, isOpen ? "▾" : "▸"));
        tr.appendChild(el("td", { className: "mono" }, t.tool_id));

        const statusTd = el("td");
        statusTd.appendChild(el("span", { className: `badge b-${t.status}` }, t.status));
        tr.appendChild(statusTd);

        const compTd = el("td");
        compTd.appendChild(el("span", { className: "badge b-comp" }, t.build_complexity));
        tr.appendChild(compTd);

        tr.appendChild(el("td", {}, t.category));

        const ideaTd = el("td");
        ideaTd.appendChild(el("div", {}, t.seed_idea));
        ideaTd.appendChild(el("div", { className: "sub mono" }, `/${t.suggested_url_slug}`));
        tr.appendChild(ideaTd);

        const agentTd = el("td");
        agentTd.appendChild(el("div", { className: "mono" }, t.agent_name || "-"));
        if (t.branch_name) agentTd.appendChild(el("div", { className: "sub mono" }, t.branch_name));
        tr.appendChild(agentTd);

        const timeTd = el("td");
        if (t.status === "in_progress") {
          timeTd.appendChild(el("div", { className: "timer", "data-claimed-at": t.claimed_at || "" }, formatElapsed(t.claimed_at)));
          timeTd.appendChild(el("div", { className: "sub mono" }, t.claimed_at || ""));
        } else if (t.completed_at) {
          timeTd.appendChild(el("div", { className: "mono" }, t.completed_at));
        } else {
          timeTd.appendChild(el("span", { className: "sub" }, "-"));
        }
        tr.appendChild(timeTd);

        const actTd = el("td");
        const actWrap = el("div", { className: "actions-cell" });
        if (t.status === "in_progress" || t.status === "failed") {
          const btn = el("button", { type: "button", className: "btn-release" }, "Release");
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            releaseTool(t.tool_id);
          });
          actWrap.appendChild(btn);
        } else if (t.live_url) {
          const a = el("a", { href: t.live_url, target: "_blank", rel: "noopener noreferrer" }, "Live URL");
          a.addEventListener("click", (e) => e.stopPropagation());
          actWrap.appendChild(a);
        }
        const promptBtn = el("button", { type: "button", className: "btn-sm" }, "Prompt");
        promptBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          openPromptModalForTool(t);
        });
        actWrap.appendChild(promptBtn);

        const flagBtn = el("button", { type: "button", className: "btn-sm" }, "+ Finding");
        flagBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          openTaskModal(t.tool_id);
        });
        actWrap.appendChild(flagBtn);
        actTd.appendChild(actWrap);
        tr.appendChild(actTd);

        tbody.appendChild(tr);
        if (isOpen) tbody.appendChild(buildDetailRow(t));
      });
    }

    function switchTab(tab) {
      state.activeTab = tab;
      document.getElementById("tabTools").classList.toggle("active", tab === "tools");
      document.getElementById("tabTasks").classList.toggle("active", tab === "tasks");
      document.getElementById("tabRuns").classList.toggle("active", tab === "runs");
      document.getElementById("toolsSection").style.display = tab === "tools" ? "block" : "none";
      document.getElementById("tasksSection").style.display = tab === "tasks" ? "block" : "none";
      document.getElementById("runsSection").style.display = tab === "runs" ? "block" : "none";
    }

    function openTaskModal(prefillToolId = "") {
      document.getElementById("taskForm").reset();
      document.getElementById("taskToolInput").value = prefillToolId || "";
      document.getElementById("taskModal").classList.add("open");
      document.getElementById("taskTitleInput").focus();
    }

    function closeTaskModal() {
      document.getElementById("taskModal").classList.remove("open");
    }

    async function setManualTaskStatus(taskId, status) {
      try {
        const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status })
        });
        const payload = await res.json();
        if (!res.ok) throw new Error(payload.error || "Update failed");
        await fetchState();
      } catch (err) {
        showError(err.message);
      }
    }

    async function deleteManualTask(taskId) {
      try {
        const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
          method: "DELETE"
        });
        const payload = await res.json();
        if (!res.ok) throw new Error(payload.error || "Delete failed");
        await fetchState();
      } catch (err) {
        showError(err.message);
      }
    }

    function renderManualTasks() {
      if (!state.data) return;
      const tasks = state.data.manual_tasks || [];
      const openCount = tasks.filter((m) => m.status !== "done").length;
      document.getElementById("tabTasks").textContent =
        `Manual Tasks & Findings (${openCount} open / ${tasks.length})`;

      const tf = state.taskFilters;
      const statusWeight = { in_progress: 0, todo: 1, done: 2 };
      const prioWeight = { high: 0, medium: 1, low: 2 };
      const filtered = tasks
        .filter((m) => {
          if (tf.status && m.status !== tf.status) return false;
          if (tf.type && m.task_type !== tf.type) return false;
          if (tf.priority && m.priority !== tf.priority) return false;
          if (tf.search) {
            const q = tf.search.toLowerCase();
            const hay = [m.task_id, m.title, m.related_tool_id, m.assigned_agent, m.details]
              .filter(Boolean)
              .join(" ")
              .toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .sort((a, b) => {
          const sw = (statusWeight[a.status] ?? 9) - (statusWeight[b.status] ?? 9);
          if (sw !== 0) return sw;
          const pw = (prioWeight[a.priority] ?? 9) - (prioWeight[b.priority] ?? 9);
          if (pw !== 0) return pw;
          return b.task_id.localeCompare(a.task_id);
        });

      document.getElementById("tasksResultCount").textContent =
        `Showing ${filtered.length} of ${tasks.length} manual findings & custom tasks`;

      const tbody = document.getElementById("tasksTbody");
      tbody.innerHTML = "";
      if (filtered.length === 0) {
        const emptyTr = el("tr");
        const emptyTd = el("td", { colspan: "9", className: "sub", style: "text-align:center;padding:20px;" },
          "No manual findings or tasks yet. Click '+ Add Task / Finding' to record verification findings or additional changes.");
        emptyTr.appendChild(emptyTd);
        tbody.appendChild(emptyTr);
        return;
      }

      filtered.forEach((m) => {
        const tr = el("tr");
        tr.appendChild(el("td", { className: "mono" }, m.task_id));

        const prioTd = el("td");
        prioTd.appendChild(el("span", { className: `badge b-${m.priority}` }, m.priority));
        tr.appendChild(prioTd);

        const typeTd = el("td");
        typeTd.appendChild(el("span", { className: "badge b-type" }, m.task_type));
        tr.appendChild(typeTd);

        const statusTd = el("td");
        statusTd.appendChild(el("span", { className: `badge b-${m.status}` }, m.status));
        tr.appendChild(statusTd);

        tr.appendChild(el("td", { className: "mono" }, m.related_tool_id || "-"));

        const titleTd = el("td");
        titleTd.appendChild(el("div", { style: "font-weight:600;" }, m.title));
        if (m.details) titleTd.appendChild(el("div", { className: "sub" }, m.details));
        tr.appendChild(titleTd);

        tr.appendChild(el("td", { className: "mono" }, m.assigned_agent || "-"));

        const timeTd = el("td", { className: "mono sub" });
        timeTd.appendChild(el("div", {}, m.created_at));
        if (m.completed_at) timeTd.appendChild(el("div", { style: "color:var(--green);" }, `done ${m.completed_at}`));
        tr.appendChild(timeTd);

        const actTd = el("td");
        const wrap = el("div", { className: "actions-cell" });
        const taskPromptBtn = el("button", { type: "button", className: "btn-sm" }, "Prompt");
        taskPromptBtn.addEventListener("click", () => openPromptModalForTask(m));
        wrap.appendChild(taskPromptBtn);
        if (m.status === "todo") {
          const startBtn = el("button", { type: "button", className: "btn-sm" }, "Start");
          startBtn.addEventListener("click", () => setManualTaskStatus(m.task_id, "in_progress"));
          wrap.appendChild(startBtn);
        }
        if (m.status !== "done") {
          const doneBtn = el("button", { type: "button", className: "btn-done" }, "Done");
          doneBtn.addEventListener("click", () => setManualTaskStatus(m.task_id, "done"));
          wrap.appendChild(doneBtn);
        } else {
          const reopenBtn = el("button", { type: "button", className: "btn-sm" }, "Reopen");
          reopenBtn.addEventListener("click", () => setManualTaskStatus(m.task_id, "todo"));
          wrap.appendChild(reopenBtn);
        }
        const delBtn = el("button", { type: "button", className: "btn-danger" }, "Delete");
        delBtn.addEventListener("click", () => deleteManualTask(m.task_id));
        wrap.appendChild(delBtn);
        actTd.appendChild(wrap);
        tr.appendChild(actTd);

        tbody.appendChild(tr);
      });
    }

    function syncToolsDatalist(tools) {
      const dl = document.getElementById("toolsDatalist");
      if (dl.children.length > 0) return;
      const starterOpt = el("option", { value: "json-formatter" }, "Starter Tool 01: json-formatter");
      dl.appendChild(starterOpt);
      tools.forEach((t) => {
        dl.appendChild(el("option", { value: t.tool_id }, `${t.tool_id} · ${t.suggested_url_slug} (${t.seed_idea})`));
      });
    }

    async function fetchState() {
      try {
        const res = await fetch("/api/state", { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = await res.json();
        showError("");
        const serverMs = Date.parse(payload.server_time);
        if (!Number.isNaN(serverMs)) state.clockOffsetMs = serverMs - Date.now();
        state.data = payload;

        const cats = [...new Set(payload.tools.map((t) => t.category))].sort();
        const agents = [...new Set(payload.tools.map((t) => t.agent_name).filter(Boolean))].sort();
        syncSelectOptions(document.getElementById("categoryFilter"), cats, "All Categories");
        syncSelectOptions(document.getElementById("agentFilter"), agents, "All Agents");
        syncToolsDatalist(payload.tools);

        document.getElementById("lastUpdated").textContent = `Updated ${payload.server_time}`;
        document.getElementById("tabTools").textContent = `Tool Pipeline (${payload.summary.total})`;
        renderSummary(payload.summary);
        renderActive(payload.tools);
        renderTable();
        renderManualTasks();
      } catch (err) {
        showError(`Failed to poll /api/state: ${err.message}`);
      }
    }

    document.getElementById("togglePollBtn").addEventListener("click", () => {
      state.paused = !state.paused;
      const pill = document.getElementById("livePill");
      const label = document.getElementById("liveLabel");
      const btn = document.getElementById("togglePollBtn");
      if (state.paused) {
        pill.classList.add("paused");
        label.textContent = "Paused";
        btn.textContent = "Resume";
      } else {
        pill.classList.remove("paused");
        label.textContent = "Live";
        btn.textContent = "Pause";
        fetchState();
      }
    });

    document.getElementById("themeBtn").addEventListener("click", () => {
      const root = document.documentElement;
      const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      document.getElementById("themeBtn").textContent = next === "dark" ? "Light Mode" : "Dark Mode";
      try { localStorage.setItem("queue_ui_theme", next); } catch (_) {}
    });

    try {
      const savedTheme = localStorage.getItem("queue_ui_theme");
      if (savedTheme === "light" || savedTheme === "dark") {
        document.documentElement.setAttribute("data-theme", savedTheme);
        document.getElementById("themeBtn").textContent = savedTheme === "dark" ? "Light Mode" : "Dark Mode";
      }
    } catch (_) {}

    [
      ["searchInput", "search", "input"],
      ["statusFilter", "status", "change"],
      ["categoryFilter", "category", "change"],
      ["agentFilter", "agent", "change"],
      ["complexityFilter", "complexity", "change"]
    ].forEach(([id, key, evt]) => {
      document.getElementById(id).addEventListener(evt, (e) => {
        state.filters[key] = e.target.value;
        renderTable();
        if (key === "agent" && state.data) renderSummary(state.data.summary);
      });
    });

    document.getElementById("clearFiltersBtn").addEventListener("click", () => {
      state.filters = { search: "", status: "", category: "", agent: "", complexity: "" };
      document.getElementById("searchInput").value = "";
      document.getElementById("statusFilter").value = "";
      document.getElementById("categoryFilter").value = "";
      document.getElementById("agentFilter").value = "";
      document.getElementById("complexityFilter").value = "";
      renderTable();
      if (state.data) renderSummary(state.data.summary);
    });

    const EXACT_ORIGINAL_PROMPT = `# ROLE & OBJECTIVE
You are an autonomous Principal Full-Stack Engineer and Technical SEO/GEO Specialist.
Your job is to build, verify, and ship ONE complete browser utility tool and its companion blog post for the following seed idea:

- **Seed Idea:** {{SEED_IDEA}} (e.g., "convert curl to fetch")
- **Target Audience / Niche:** {{NICHE}} (e.g., "frontend developers debugging APIs")
- **Base Domain:** {{DOMAIN}} (e.g., "pravinbuilds.dev")

Do NOT stop after writing code. You must run the Verification Loop (Phase 4) until EVERY technical and UI evaluation metric reaches PASS.

---

## PHASE 1: LONG-TAIL KEYWORD & GEO ARCHITECTURE
Before writing any code, output a \`spec.json\` file with:
1. **Long-Tail Tool Name (Exact-Match Intent):** Avoid generic 2-word names (e.g., "JSON Formatter"). Use a specific \`[Action] + [Input] + [Output/Constraint] + [Modifier]\` pattern (e.g., "Offline cURL to TypeScript Fetch Converter with Zod Schema").
2. **URL Slug:** Short, hyphenated, exact-match long-tail slug (e.g., \`/tools/curl-to-typescript-fetch-converter\`).
3. **Companion Blog Post Title:** Problem-first, LLM-citable title (e.g., "How to Convert cURL Commands to Typed Fetch Requests Without Sending Auth Tokens to a Server").
4. **GEO (LLM Recommendation) Signals:**
   - A 40–60 word **Direct Answer Block** at the top of the blog post summarizing what the tool does, where it processes data (from \`meta.execution\`), and when to use it.
   - A structured **Comparison Table** (this tool vs. manual method vs. server-side alternatives).
   - **JSON-LD Schema:** Both \`SoftwareApplication\` (for the tool) and \`FAQPage\` + \`HowTo\` (for the blog post).

---

## PHASE 2: BUILD THE TOOL & BLOG POST
1. **Tool Implementation:**
   - Default to processing in the browser and declare it in \`meta.ts\`: \`execution: "local"\` plus a truthful \`privacyNote\`. If the tool needs a server, set \`execution: "server-assisted"\`, state what leaves the device in \`privacyNote\`, and keep all copy honest about it.
   - Include: Sample data button ("Load Example"), Copy-to-Clipboard with toast feedback, Clear/Reset button, and clear inline error messages for malformed input.
   - Follow clean, high-contrast, anti-slop UI principles (no generic purple gradients, no filler marketing copy above the fold—the interactive tool MUST be immediately usable in the first viewport).
2. **Blog Post Implementation:**
   - Render the companion guide below the tool or on its linked \`/blog/<slug>\` route with cross-links.
   - Include the Direct Answer Block, step-by-step usage, 3 real-world edge-case examples, the comparison table, and 4 concise FAQs phrased as natural user prompts.

---

## PHASE 3: EVALUATION METRICS & VERIFICATION GATES
You must evaluate your own work against these exact gates. A single FAIL means the task is NOT complete.

### A. Technical Verification (CLI / Automated)
| Metric | Pass Criteria | How to Verify |
| :--- | :--- | :--- |
| **T1: Type & Lint** | 0 TypeScript errors, 0 ESLint warnings | Run \`npm run typecheck\` and \`npm run lint\` |
| **T2: Unit & Edge Tests** | 100% pass across >= 5 tests (valid input, empty input, malformed input, large payload, special chars) | Write & run Vitest/Jest unit tests |
| **T3: Production Build** | Clean build, JS bundle for tool route < 150 KB gzipped | Run \`npm run build\` and inspect bundle size |
| **T4: Privacy & Security** | 0 external network calls for \`local\` tools (\`server-assisted\` tools only call their declared endpoint); no \`dangerouslySetInnerHTML\` with unsanitized input | Static scan + network request check |
| **T5: SEO & GEO Markup** | Valid \`<title>\` (50–60 chars), \`<meta description>\` (140–160 chars), single \`<h1>\`, valid JSON-LD (\`SoftwareApplication\` + \`FAQPage\`) | Parse built HTML/DOM and validate JSON-LD |

### B. UI Verification (Real Browser)
Start the dev/preview server and inspect the live page using your browser tool (built-in \`browser-use\` in Freebuff/Antigravity, or headless Playwright script in OpenCode):
| Metric | Pass Criteria | How to Verify |
| :--- | :--- | :--- |
| **U1: Console & Network** | 0 console errors, 0 uncaught exceptions, 0 failed network requests (4xx/5xx) | Inspect browser console and network log |
| **U2: Interactive E2E Flow** | Clicking "Load Example" populates input, produces expected output, and "Copy" triggers confirmation | Execute click/type actions in browser |
| **U3: Responsive Layout** | 0 horizontal overflow (\`scrollWidth <= clientWidth\`) at Desktop (\`1440x900\`) and Mobile (\`375x812\`) | Resize viewport and evaluate layout via DOM |
| **U4: Above-the-Fold Usability** | Primary input and action button are visible without scrolling on \`1440x900\` | Check bounding rects / screenshot inspection |
| **U5: Accessibility** | All inputs have labels/aria-labels, buttons have accessible names, keyboard Tab navigation works | Run DOM accessibility check / axe-core |

---

## PHASE 4: AUTONOMOUS FIX LOOP
Execute this loop until all 10 metrics (T1–T5 and U1–U5) are **PASS** (max 5 iterations):
1. Run all Technical Verification checks (T1–T5).
2. Start the app and run all UI Verification checks (U1–U5).
3. Output a **Verification Scorecard** table showing \`PASS\` or \`FAIL\` with exact error logs for each metric.
4. If ANY metric is \`FAIL\`: diagnose the root cause, fix the code, and restart from Step 1.
5. Only when ALL 10 metrics are \`PASS\`, stop the dev server, commit or summarize the final files, and output: \`STATUS: READY_TO_SHIP\`.`;

    let promptContextTool = null;
    let promptContextTask = null;
    let activeLogRunId = null;

    function buildRenderedPrompt() {
      const mode = document.getElementById("promptTemplateSelect").value;
      const seed = document.getElementById("promptSeedInput").value.trim() || "<seed idea>";
      const niche = document.getElementById("promptNicheInput").value.trim() || "<target audience>";
      const domain = document.getElementById("promptDomainInput").value.trim() || "pravinbuilds.dev";
      const targetId = document.getElementById("promptTargetIdInput").value.trim();
      const agentName = document.getElementById("promptAgentNameInput").value.trim() || "agent-1";

      if (mode === "exact") {
        return EXACT_ORIGINAL_PROMPT
          .replaceAll("{{SEED_IDEA}}", seed)
          .replaceAll("{{NICHE}}", niche)
          .replaceAll("{{DOMAIN}}", domain);
      }

      if (mode === "finding") {
        const task = promptContextTask;
        const details = task?.details ? `\n- **Details / Repro Notes:** ${task.details}` : "";
        const rel = task?.related_tool_id ? `\n- **Related Tool:** ${task.related_tool_id}` : (targetId ? `\n- **Related Tool:** ${targetId}` : "");
        const tid = task?.task_id || targetId || "M001";
        return `# ROLE & OBJECTIVE
You are an autonomous Principal Full-Stack Engineer working in this Astro 5 + React 19 + TypeScript + Tailwind v4 monorepo (\`https://${domain}\`).
Resolve the following manual verification finding / requested change cleanly without regressions:

- **Manual Task ID:** ${tid}
- **Title:** ${seed}${rel}${details}
- **Agent Name:** ${agentName}

## GUARDRAILS & REPO RULES
- Follow \`AGENTS.md\` and \`DESIGN.md\` strictly (semantic tokens, \`ph-no-capture\` on inputs/outputs, \`text-white! no-underline!\` inside MDX prose CTAs).
- Use \`pnpm\` only (never \`npm\` or \`yarn\`).
- Keep tool logic in \`src/tools/<slug>/logic.ts\` and declare \`execution\` + \`privacyNote\` truthfully in \`meta.ts\`.

## VERIFICATION LOOP (MUST PASS ALL BEFORE FINISHING)
1. \`pnpm biome check --write .\`
2. \`pnpm typecheck\`
3. \`pnpm test\`
4. \`pnpm build\`
5. \`pnpm test:seo\`
6. \`pnpm test:e2e\` (checks desktop + 375px mobile overflow, light/dark contrast, sticky footer, console errors)

When every check passes, mark the manual task done:
\`python ops/queue/queue.py task-status ${tid} --status done --agent ${agentName}\`
Output a Verification Scorecard table and \`STATUS: READY_TO_SHIP\`.`;
      }

      const t = promptContextTool;
      const claimStep = targetId
        ? `- Target Tool ID: **${targetId}**${t?.suggested_url_slug ? ` (suggested slug: \`${t.suggested_url_slug}\`)` : ""}. Check/claim it via \`python ops/queue/queue.py\` (NEVER read \`ops/queue/tools.csv\` or \`ops/queue/blogs.csv\` directly) and create/work on \`feat/${targetId}-${t?.suggested_url_slug || "<slug>"}\`.`
        : `- Run \`python ops/queue/queue.py claim --agent ${agentName}\` first (NEVER read \`ops/queue/tools.csv\` or \`ops/queue/blogs.csv\` directly) and create/work on the returned \`branch_name\`.`;
      const blogHints = t?.blogs?.length
        ? `\n- **Suggested Blog Angles from Queue:**\n${t.blogs.map((b) => `  - [${b.blog_id}] ${b.blog_post_title} (${b.content_angle} | Hook: ${b.llm_citation_hook})`).join("\n")}`
        : "";

      return `# ROLE & OBJECTIVE
You are an autonomous Principal Full-Stack Engineer and Technical SEO/GEO Specialist.
Build, verify, and ship ONE complete browser utility tool, its companion \`/blog/\` SEO/GEO guide, and its \`/journey/\` build log for **https://${domain}**:

- **Seed Idea:** ${seed}
- **Target Audience / Niche:** ${niche}
- **Base Domain:** ${domain}
${claimStep}${blogHints}

Do NOT stop after writing code. Run the Verification Loop (Phase 4) until EVERY technical and UI gate reaches PASS.

---

## PHASE 1: ARCHITECTURE & QUEUE SPEC (DO NOT OVERWRITE ROOT \`spec.json\`)
1. **Decentralized Metadata (\`src/tools/<slug>/meta.ts\`):**
   - Use a flat 2–4 word lowercase kebab-case slug (\`/tools/<slug>\`).
   - Long-Tail Tool Name (\`[Action] + [Input] + [Output/Constraint] + [Modifier]\`), 50–60 char title intent, 140–160 char meta description, \`keywords\`, \`relatedSlugs\`, \`chainTargets\`, \`execution\` + \`privacyNote\`, \`howItWorks\`, and 3–4 edge-case \`faqs\`.
2. **GEO & Schema Signals:**
   - 40–60 word **Direct Answer Block** at the top of the companion blog post summarizing what the tool does, where it processes data (from \`meta.execution\`), and when to use it.
   - Structured **Comparison Table** + 3 real-world edge-case examples + \`<ToolCallout slug="<slug>" />\` + 4 natural-prompt FAQs.
   - JSON-LD schema (\`SoftwareApplication\` + \`FAQPage\`) is auto-rendered from \`meta.ts\` and MDX frontmatter—verify it in built HTML.

---

## PHASE 2: BUILD TOOL + BLOG + JOURNEY LOG
1. **Tool Implementation (\`src/tools/<slug>/\`):**
   - \`logic.ts\`: Pure TypeScript functions (zero React/DOM imports, ReDoS-safe, Web Worker \`worker.ts\` if heavy compute).
   - \`logic.test.ts\`: >= 5 Vitest tests covering valid, empty, malformed, boundary/large payload, and Unicode/special characters.
   - \`Tool.tsx\`: Wrapped in \`<ToolWorkspace>\`, using semantic tokens from \`src/styles/tokens.css\` (no purple/indigo gradients, no emojis as icons—use \`lucide-react\`). Preserve the \`"Load Example"\` button label, \`#tool-output\` ID, Copy-to-Clipboard feedback, Clear/Reset, inline error reporting, URL-hash state sharing, and \`ph-no-capture\` + \`data-ph-no-capture\` on all input/output containers.
2. **Content Ships With The Tool (\`AGENTS.md\` Guardrail 6 & 7):**
   - \`src/content/blog/<evergreen-slug>.mdx\`: SEO/GEO guide (any accent CTA button inside MDX prose MUST use \`text-white! no-underline!\`).
   - \`src/content/journey/<slug>.mdx\`: Build-in-public log with what shipped and one honest technical lesson (no \`tool-NN-\` prefix or hardcoded \`toolNumber\`; display numbers are derived at build time).
   - Do not edit \`tests/pages.smoke.spec.ts\` or \`workers/mcp-api/src/registry.ts\`; routes and remote MCP adapters are discovered automatically.

---

## PHASE 3 & 4: REPO VERIFICATION GATES & AUTONOMOUS FIX LOOP
Use \`pnpm\` only (never \`npm\` or \`yarn\`). Run in order until ALL pass (max 5 iterations):
1. \`pnpm biome check --write .\` (T1: Format & Lint)
2. \`pnpm typecheck\` (T1: Astro + TypeScript check)
3. \`pnpm test\` (T2: Vitest unit & edge tests)
4. \`pnpm build\` (T3: Astro static build + Pagefind index; inspect route JS bundle size)
5. \`pnpm test:seo\` (T4/T5: SEO, meta lengths, JSON-LD, privacy/security checks)
6. \`TOOLS_FILTER=<slug> pnpm test:e2e\` (U1–U5: Playwright console/network errors, \`Load Example\`, Desktop \`1440x900\` + Mobile \`375x812\` zero overflow, light/dark mode, accessibility). Omit \`TOOLS_FILTER\` if shared files changed.

Only when ALL checks PASS:
- Mark the queue item done:
  \`python ops/queue/queue.py done ${targetId || "<TOOL_ID>"} --agent ${agentName} --with-blogs --url "https://${domain}/tools/<slug>"\`
- (If blocked/unrecoverable: \`python ops/queue/queue.py release ${targetId || "<TOOL_ID>"} --reason "<SHORT_REASON>"\`)
- Output a **Verification Scorecard** table and \`STATUS: READY_TO_SHIP\`.`;
    }

    function refreshPromptTextarea() {
      document.getElementById("promptOutputTextarea").value = buildRenderedPrompt();
      document.getElementById("promptCopyStatus").textContent = "";
    }

    async function loadAgentLaunchOptions() {
      try {
        const res = await fetch("/api/agents", { cache: "no-store" });
        if (!res.ok) return;
        const info = await res.json();

        const cliSel = document.getElementById("launchCliSelect");
        const prevCli = cliSel.value || localStorage.getItem("queue_ui_cli") || "";
        cliSel.innerHTML = "";
        info.clis.forEach((c) => {
          const opt = el("option", { value: c.id }, c.available ? `${c.label} (installed)` : `${c.label} (not on PATH)`);
          if (!c.available) opt.disabled = true;
          cliSel.appendChild(opt);
        });
        const firstAvail = info.clis.find((c) => c.available)?.id || "";
        cliSel.value = info.clis.some((c) => c.id === prevCli && c.available) ? prevCli : firstAvail;

        const wtSel = document.getElementById("launchWorkdirSelect");
        const prevWt = wtSel.value;
        wtSel.innerHTML = "";
        info.worktrees.forEach((w, idx) => {
          wtSel.appendChild(el("option", { value: w.path }, `${w.path} [${w.branch}]`));
          if (!prevWt && idx === 0) wtSel.value = w.path;
        });
        if (prevWt && info.worktrees.some((w) => w.path === prevWt)) wtSel.value = prevWt;

        state.runs = info.runs || [];
        renderRuns();
      } catch (_) {}
    }

    function openPromptModalGeneric() {
      promptContextTool = null;
      promptContextTask = null;
      document.getElementById("promptTemplateSelect").value = "repo";
      document.getElementById("promptSeedInput").value = "";
      document.getElementById("promptNicheInput").value = "";
      document.getElementById("promptTargetIdInput").value = "";
      document.getElementById("launchStatusMsg").textContent = "";
      refreshPromptTextarea();
      loadAgentLaunchOptions();
      document.getElementById("promptModal").classList.add("open");
    }

    function openPromptModalForTool(tool) {
      promptContextTool = tool;
      promptContextTask = null;
      document.getElementById("promptTemplateSelect").value = "repo";
      document.getElementById("promptSeedInput").value = tool.seed_idea || "";
      document.getElementById("promptNicheInput").value = tool.target_audience || "";
      document.getElementById("promptTargetIdInput").value = tool.tool_id || "";
      document.getElementById("launchStatusMsg").textContent = "";
      refreshPromptTextarea();
      loadAgentLaunchOptions();
      document.getElementById("promptModal").classList.add("open");
    }

    function openPromptModalForTask(task) {
      promptContextTool = null;
      promptContextTask = task;
      document.getElementById("promptTemplateSelect").value = "finding";
      document.getElementById("promptSeedInput").value = task.title || "";
      document.getElementById("promptNicheInput").value = "Developers using solo-tools";
      document.getElementById("promptTargetIdInput").value = task.task_id || "";
      if (task.assigned_agent) document.getElementById("promptAgentNameInput").value = task.assigned_agent;
      document.getElementById("launchStatusMsg").textContent = "";
      refreshPromptTextarea();
      loadAgentLaunchOptions();
      document.getElementById("promptModal").classList.add("open");
    }

    function closePromptModal() {
      document.getElementById("promptModal").classList.remove("open");
    }

    async function copyPromptText() {
      const ta = document.getElementById("promptOutputTextarea");
      const statusEl = document.getElementById("promptCopyStatus");
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(ta.value);
        } else {
          ta.select();
          document.execCommand("copy");
        }
        statusEl.textContent = "Copied prompt to clipboard.";
      } catch (err) {
        ta.select();
        document.execCommand("copy");
        statusEl.textContent = "Copied prompt to clipboard.";
      }
    }

    function renderRuns() {
      const runs = state.runs || [];
      const runningCount = runs.filter((r) => r.status === "running").length;
      document.getElementById("tabRuns").textContent =
        runningCount > 0 ? `Agent Runs (${runningCount} running / ${runs.length})` : `Agent Runs (${runs.length})`;
      document.getElementById("runsCount").textContent =
        runs.length > 0 ? `${runningCount} running, ${runs.length} total runs launched from Monitor UI` : "No agent runs launched from UI yet.";

      const tbody = document.getElementById("runsTbody");
      tbody.innerHTML = "";
      runs.forEach((r) => {
        const tr = el("tr");
        tr.appendChild(el("td", { className: "mono" }, r.run_id));
        const stTd = el("td");
        stTd.appendChild(el("span", { className: `badge b-${r.status}` }, r.status));
        tr.appendChild(stTd);
        tr.appendChild(el("td", { className: "mono" }, r.agent_cli));
        tr.appendChild(el("td", { className: "mono" }, r.agent_name));
        tr.appendChild(el("td", { className: "mono" }, r.target_id || "-"));
        tr.appendChild(el("td", { className: "mono sub" }, r.workdir));
        const tmTd = el("td", { className: "mono sub" });
        tmTd.appendChild(el("div", {}, r.started_at));
        if (r.exit_code !== null && r.exit_code !== undefined) tmTd.appendChild(el("div", {}, `exit=${r.exit_code}`));
        tr.appendChild(tmTd);

        const actTd = el("td");
        const wrap = el("div", { className: "actions-cell" });
        const logBtn = el("button", { type: "button", className: "btn-sm" }, "View Log");
        logBtn.addEventListener("click", () => viewRunLog(r.run_id));
        wrap.appendChild(logBtn);
        if (r.status === "running") {
          const stopBtn = el("button", { type: "button", className: "btn-danger" }, "Stop");
          stopBtn.addEventListener("click", () => stopAgentRun(r.run_id));
          wrap.appendChild(stopBtn);
        }
        actTd.appendChild(wrap);
        tr.appendChild(actTd);
        tbody.appendChild(tr);
      });
    }

    async function viewRunLog(runId) {
      activeLogRunId = runId;
      try {
        const res = await fetch(`/api/agents/runs/${encodeURIComponent(runId)}`, { cache: "no-store" });
        if (!res.ok) return;
        const run = await res.json();
        document.getElementById("runLogPanel").style.display = "block";
        document.getElementById("runLogTitle").textContent =
          `${run.run_id} · ${run.agent_cli} (${run.status}) · ${run.workdir}`;
        document.getElementById("runLogOutput").textContent = run.log || "(waiting for agent output...)";
        const stopBtn = document.getElementById("stopActiveRunBtn");
        stopBtn.style.display = run.status === "running" ? "inline-block" : "none";
      } catch (_) {}
    }

    async function stopAgentRun(runId) {
      try {
        await fetch(`/api/agents/runs/${encodeURIComponent(runId)}/stop`, { method: "POST" });
        await loadAgentLaunchOptions();
        if (activeLogRunId === runId) await viewRunLog(runId);
      } catch (err) {
        showError(err.message);
      }
    }

    async function launchAgentRun() {
      const cli = document.getElementById("launchCliSelect").value;
      const workdir = document.getElementById("launchWorkdirSelect").value;
      const agentName = document.getElementById("promptAgentNameInput").value.trim() || `${cli}-ui`;
      const targetId = document.getElementById("promptTargetIdInput").value.trim() || null;
      const pwPort = Number(document.getElementById("launchPortInput").value || 4321);
      const promptText = document.getElementById("promptOutputTextarea").value;
      const statusMsg = document.getElementById("launchStatusMsg");

      try {
        localStorage.setItem("queue_ui_cli", cli);
        localStorage.setItem("queue_ui_domain", document.getElementById("promptDomainInput").value);
        localStorage.setItem("queue_ui_agent_name", agentName);
      } catch (_) {}

      statusMsg.textContent = "Launching agent subprocess...";
      try {
        const res = await fetch("/api/agents/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            agent_cli: cli,
            agent_name: agentName,
            workdir,
            target_id: targetId,
            playwright_port: pwPort,
            prompt: promptText
          })
        });
        const out = await res.json();
        if (!res.ok) throw new Error(out.error || "Failed to launch agent");
        closePromptModal();
        switchTab("runs");
        await loadAgentLaunchOptions();
        await viewRunLog(out.run.run_id);
      } catch (err) {
        statusMsg.textContent = `Error: ${err.message}`;
      }
    }

    document.getElementById("tabTools").addEventListener("click", () => switchTab("tools"));
    document.getElementById("tabTasks").addEventListener("click", () => switchTab("tasks"));
    document.getElementById("tabRuns").addEventListener("click", () => {
      switchTab("runs");
      loadAgentLaunchOptions();
    });
    document.getElementById("openPromptModalBtn").addEventListener("click", openPromptModalGeneric);
    document.getElementById("launchFromRunsBtn").addEventListener("click", openPromptModalGeneric);
    document.getElementById("closePromptModalBtn").addEventListener("click", closePromptModal);
    document.getElementById("promptModal").addEventListener("click", (e) => {
      if (e.target.id === "promptModal") closePromptModal();
    });
    document.getElementById("regenPromptBtn").addEventListener("click", refreshPromptTextarea);
    document.getElementById("copyPromptBtn").addEventListener("click", copyPromptText);
    document.getElementById("launchAgentBtn").addEventListener("click", launchAgentRun);
    document.getElementById("closeRunLogBtn").addEventListener("click", () => {
      activeLogRunId = null;
      document.getElementById("runLogPanel").style.display = "none";
    });
    document.getElementById("stopActiveRunBtn").addEventListener("click", () => {
      if (activeLogRunId) stopAgentRun(activeLogRunId);
    });

    [
      ["promptTemplateSelect", "change"],
      ["promptDomainInput", "input"],
      ["promptSeedInput", "input"],
      ["promptNicheInput", "input"],
      ["promptTargetIdInput", "input"],
      ["promptAgentNameInput", "input"]
    ].forEach(([id, evt]) => {
      document.getElementById(id).addEventListener(evt, refreshPromptTextarea);
    });

    try {
      const savedDomain = localStorage.getItem("queue_ui_domain");
      if (savedDomain) document.getElementById("promptDomainInput").value = savedDomain;
      const savedAgent = localStorage.getItem("queue_ui_agent_name");
      if (savedAgent) document.getElementById("promptAgentNameInput").value = savedAgent;
    } catch (_) {}

    document.getElementById("openTaskModalBtn").addEventListener("click", () => openTaskModal(""));
    document.getElementById("inlineAddTaskBtn").addEventListener("click", () => openTaskModal(""));
    document.getElementById("closeTaskModalBtn").addEventListener("click", closeTaskModal);
    document.getElementById("cancelTaskModalBtn").addEventListener("click", closeTaskModal);
    document.getElementById("taskModal").addEventListener("click", (e) => {
      if (e.target.id === "taskModal") closeTaskModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeTaskModal();
        closePromptModal();
      }
    });

    document.getElementById("taskForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        title: document.getElementById("taskTitleInput").value,
        task_type: document.getElementById("taskTypeInput").value,
        priority: document.getElementById("taskPriorityInput").value,
        related_tool_id: document.getElementById("taskToolInput").value,
        assigned_agent: document.getElementById("taskAgentInput").value,
        details: document.getElementById("taskDetailsInput").value
      };
      try {
        const res = await fetch("/api/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const out = await res.json();
        if (!res.ok) throw new Error(out.error || "Failed to save task");
        closeTaskModal();
        switchTab("tasks");
        await fetchState();
      } catch (err) {
        showError(err.message);
      }
    });

    [
      ["taskSearchInput", "search", "input"],
      ["taskStatusFilter", "status", "change"],
      ["taskTypeFilter", "type", "change"],
      ["taskPriorityFilter", "priority", "change"]
    ].forEach(([id, key, evt]) => {
      document.getElementById(id).addEventListener(evt, (e) => {
        state.taskFilters[key] = e.target.value;
        renderManualTasks();
      });
    });

    document.getElementById("clearTaskFiltersBtn").addEventListener("click", () => {
      state.taskFilters = { search: "", status: "", type: "", priority: "" };
      document.getElementById("taskSearchInput").value = "";
      document.getElementById("taskStatusFilter").value = "";
      document.getElementById("taskTypeFilter").value = "";
      document.getElementById("taskPriorityFilter").value = "";
      renderManualTasks();
    });

    fetchState();
    loadAgentLaunchOptions();
    setInterval(() => {
      if (!state.paused) {
        fetchState();
        if (state.activeTab === "runs" || (state.runs || []).some((r) => r.status === "running")) {
          loadAgentLaunchOptions();
          if (activeLogRunId) viewRunLog(activeLogRunId);
        }
      }
    }, 2000);
    setInterval(updateTimers, 1000);
  </script>
</body>
</html>
"""


BACKLINKS_HTML = r"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Backlink Tracker</title>
<style>
  :root {
    --bg: #0f1115;
    --panel: #171a21;
    --line: #262b36;
    --text: #e6e9ef;
    --muted: #98a2b3;
    --accent: #4c8dff;
    --ok: #35b37e;
    --warn: #d6a13a;
    --surface-2: #1d212a;
  }
  [data-theme="light"] {
    --bg: #f6f7f9;
    --panel: #ffffff;
    --line: #e3e6ec;
    --text: #1b1f27;
    --muted: #5b6472;
    --surface-2: #f1f3f7;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font: 14px/1.45 system-ui, -apple-system, Segoe UI, sans-serif;
  }
  header {
    display: flex; align-items: center; gap: 12px; flex-wrap: wrap;
    padding: 16px 20px; border-bottom: 1px solid var(--line);
  }
  h1 { font-size: 17px; margin: 0; }
  .sub { color: var(--muted); font-size: 12px; }
  .spacer { flex: 1; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  button, select, input, textarea {
    font: inherit; color: var(--text); background: var(--panel);
    border: 1px solid var(--line); border-radius: 7px; padding: 6px 9px;
  }
  button { cursor: pointer; }
  button.btn-primary { background: var(--accent); border-color: var(--accent); color: #ffffff; font-weight: 600; }
  button.btn-sm { padding: 3px 8px; font-size: 12px; }
  button.btn-danger { color: #e5484d; border-color: var(--line); background: transparent; }
  .wrap { padding: 16px 20px 60px; }
  .stats { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
  .stat {
    background: var(--panel); border: 1px solid var(--line); border-radius: 9px;
    padding: 9px 13px; min-width: 100px;
  }
  .stat b { display: block; font-size: 19px; }
  .stat span { color: var(--muted); font-size: 12px; }
  .bar { height: 7px; background: var(--line); border-radius: 99px; overflow: hidden; margin-bottom: 16px; }
  .bar i { display: block; height: 100%; width: 0; background: var(--ok); }
  .filters { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
  .filters input[type="search"] { min-width: 280px; }
  .table-wrap { overflow: auto; border: 1px solid var(--line); border-radius: 10px; background: var(--panel); }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { font-size: 12px; color: var(--muted); font-weight: 600; position: sticky; top: 0; background: var(--panel); z-index: 1; }
  tr.site-row { cursor: pointer; }
  tr.site-row:hover { background: var(--surface-2); }
  tr.detail-row > td { background: var(--surface-2); padding: 14px 16px 18px; }
  .dr { font-variant-numeric: tabular-nums; color: var(--muted); }
  td { overflow-wrap: anywhere; }
  .badge {
    display: inline-block; padding: 2px 8px; border-radius: 999px;
    font-size: 11px; font-weight: 600; white-space: nowrap;
    border: 1px solid var(--line); color: var(--muted);
  }
  .b-done { color: var(--ok); border-color: var(--ok); }
  .b-in_progress { color: var(--warn); border-color: var(--warn); }
  .b-dofollow { color: var(--ok); border-color: var(--ok); }
  .b-mixed { color: var(--warn); border-color: var(--warn); }
  .b-nofollow { color: var(--muted); }
  .detail-title { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; margin: 0 0 8px; }
  .detail-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 10px; margin-bottom: 16px;
  }
  .field { display: flex; flex-direction: column; gap: 4px; }
  .field > span { font-size: 11px; color: var(--muted); }
  .field input, .field select, .field textarea { width: 100%; background: var(--bg); }
  .field textarea { min-height: 54px; resize: vertical; }
  .posts-head {
    display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
    border-top: 1px solid var(--line); padding-top: 12px; margin-bottom: 10px;
  }
  .post-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 10px; }
  .post-card { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; }
  .post-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
  .post-head .mono { flex: 1; }
  .post-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .post-grid .wide { grid-column: 1 / -1; }
  .empty-note { color: var(--muted); font-size: 12px; padding: 4px 0 10px; }
  #toast { position: fixed; right: 18px; bottom: 18px; background: var(--panel); border: 1px solid var(--line); padding: 9px 14px; border-radius: 8px; opacity: 0; transition: opacity .2s; pointer-events: none; }
  #toast.show { opacity: 1; }
</style>
</head>
<body>
<header>
  <h1>Backlink Tracker</h1>
  <span class="sub" id="headSub">Loading...</span>
  <span class="spacer"></span>
  <a href="/" class="sub">&larr; Queue dashboard</a>
  <button id="themeBtn" type="button">Light</button>
</header>
<div class="wrap">
  <div class="stats" id="stats"></div>
  <div class="bar"><i id="barFill"></i></div>
  <div class="filters">
    <input id="search" type="search" placeholder="Search site, post title, URL, notes..." />
    <select id="statusFilter">
      <option value="">All statuses</option>
      <option value="todo">todo</option>
      <option value="in_progress">in_progress</option>
      <option value="done">done</option>
      <option value="skipped">skipped</option>
    </select>
    <select id="typeFilter">
      <option value="">All link types</option>
      <option value="dofollow">dofollow</option>
      <option value="mixed">mixed</option>
      <option value="nofollow">nofollow</option>
    </select>
    <select id="categoryFilter"><option value="">All categories</option></select>
  </div>
  <div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th style="width:26px;"></th>
          <th style="width:52px;">ID</th>
          <th style="width:30%;">Site</th>
          <th style="width:96px;">Link type</th>
          <th style="width:48px;">DR</th>
          <th style="width:110px;">Status</th>
          <th style="width:80px;">Posts</th>
          <th>Latest post</th>
          <th style="width:140px;">Updated</th>
        </tr>
      </thead>
      <tbody id="rows"></tbody>
    </table>
  </div>
</div>
<div id="toast"></div>
<script>
(function () {
  const STATUSES = ["todo", "in_progress", "done", "skipped"];
  const state = { items: [], expanded: new Set(), filters: { search: "", status: "", link_type: "", category: "" } };
  const pending = new Map();
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? "" : v)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 1500);
  }

  function fmtTime(value) {
    if (!value) return "-";
    return String(value).replace("T", " ").replace("Z", "").slice(0, 16);
  }

  function query() {
    const p = new URLSearchParams();
    Object.entries(state.filters).forEach(([k, v]) => { if (v) p.set(k, v); });
    return p.toString();
  }

  async function load() {
    flushAll();
    const res = await fetch("/api/backlinks?" + query(), { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    state.items = data.backlinks || [];
    renderStats(data.summary);
    renderCategories(data.categories || []);
    renderRows();
  }

  function renderStats(summary) {
    const b = (summary && summary.backlinks) || { total: 0 };
    const posts = b.posts || { total: 0, done: 0 };
    const total = b.total || 0;
    const done = b.done || 0;
    $("headSub").textContent = done + " of " + total + " sites complete";
    $("stats").innerHTML = [
      [total, "sites tracked"],
      [(b.link_types && b.link_types.dofollow) || 0, "dofollow"],
      [b.todo || 0, "todo"],
      [b.in_progress || 0, "in progress"],
      [done, "done"],
      [b.skipped || 0, "skipped"],
      [posts.done + " / " + posts.total, "posts published"]
    ].map(([n, label]) => '<div class="stat"><b>' + esc(n) + '</b><span>' + esc(label) + "</span></div>").join("");
    $("barFill").style.width = (total ? Math.round((done / total) * 100) : 0) + "%";
  }

  function renderCategories(cats) {
    const sel = $("categoryFilter");
    const current = sel.value;
    sel.innerHTML = '<option value="">All categories</option>' +
      cats.map((c) => '<option value="' + esc(c) + '">' + esc(c) + "</option>").join("");
    sel.value = current;
  }

  function options(values, current) {
    return values.map((v) => '<option value="' + v + '"' + (v === current ? " selected" : "") + ">" + v + "</option>").join("");
  }

  function siteField(label, name, value, kind) {
    const input = kind === "textarea"
      ? '<textarea data-site-field="' + name + '" placeholder="' + label + '">' + esc(value) + "</textarea>"
      : '<input data-site-field="' + name + '" type="' + (kind === "number" ? "number" : "text") + '" value="' + esc(value) + '" placeholder="' + label + '" />';
    return '<label class="field"><span>' + label + "</span>" + input + "</label>";
  }

  function postField(label, name, value, wide) {
    return '<label class="field' + (wide ? " wide" : "") + '"><span>' + label + "</span>" +
      '<input data-post-field="' + name + '" value="' + esc(value) + '" placeholder="' + label + '" /></label>';
  }

  function postCard(it, post) {
    return '<div class="post-card" data-post-id="' + esc(post.post_id) + '">' +
      '<div class="post-head"><span class="mono sub">' + esc(post.post_id) + "</span>" +
        '<select data-post-field="status">' + options(STATUSES, post.status) + "</select>" +
        '<button type="button" class="btn-sm btn-danger" data-del-post="' + esc(post.post_id) + '">Delete</button>' +
      "</div>" +
      '<div class="post-grid">' +
        postField("Post / listing title", "title", post.title, true) +
        postField("Live post URL", "url", post.url, true) +
        postField("Target page on your site", "target_url", post.target_url, false) +
        postField("rel on live page", "rel_check", post.rel_check, false) +
      "</div>" +
      '<label class="field" style="margin-top:8px;"><span>Post notes</span>' +
        '<textarea data-post-field="notes" placeholder="Account email, date posted, edit rules...">' + esc(post.notes) + "</textarea></label>" +
      "</div>";
  }

  function detailRow(it) {
    const posts = it.posts || [];
    return '<tr class="detail-row" data-id="' + esc(it.backlink_id) + '"><td colspan="9">' +
      '<div class="detail-title">Site details</div>' +
      '<div class="detail-grid">' +
        siteField("Site name", "site_name", it.site_name, "text") +
        siteField("Site URL", "url", it.url, "text") +
        siteField("Submit page", "submit_url", it.submit_url, "text") +
        siteField("DR", "dr", it.dr == null ? "" : it.dr, "number") +
        siteField("Category", "category", it.category, "text") +
        '<label class="field"><span>Link type</span><select data-site-field="link_type">' +
          options(["dofollow", "mixed", "nofollow"], it.link_type) + "</select></label>" +
        '<label class="field"><span>Site status</span><select data-site-field="status">' +
          options(STATUSES, it.status) + "</select></label>" +
        '<label class="field"><span>Site notes</span><textarea data-site-field="notes" placeholder="Site rules, account details...">' + esc(it.notes) + "</textarea></label>" +
      "</div>" +
      '<div class="detail-grid" style="grid-template-columns:1fr;">' +
        siteField("Submission requirements", "requirements", it.requirements, "textarea") +
      "</div>" +
      '<div class="posts-head"><strong>Posts on this site (' + posts.length + ")</strong>" +
        '<span class="sub">Add one card for each blog, listing, profile or comment you publish here.</span>' +
        '<span class="spacer"></span>' +
        '<button type="button" class="btn-sm btn-primary" data-add-post="' + esc(it.backlink_id) + '">+ Add post</button>' +
      "</div>" +
      (posts.length
        ? '<div class="post-cards">' + posts.map((p) => postCard(it, p)).join("") + "</div>"
        : '<div class="empty-note">No posts yet. Click &#34;+ Add post&#34; to track the first one.</div>') +
      "</td></tr>";
  }

  function renderRows() {
    if (!state.items.length) {
      $("rows").innerHTML = '<tr><td colspan="9" class="sub" style="padding:24px;">No targets match these filters.</td></tr>';
      return;
    }
    const html = state.items.map((it) => {
      const open = state.expanded.has(it.backlink_id);
      const count = it.post_count || 0;
      const posts = it.posts || [];
      const postsLabel = count ? (it.posts_done || 0) + " / " + count : "-";
      const latestTitle = posts.length ? (posts[posts.length - 1].title || posts[posts.length - 1].post_id) : "-";
      return '<tr class="site-row" data-id="' + esc(it.backlink_id) + '">' +
        '<td class="sub">' + (open ? "&#9662;" : "&#9656;") + "</td>" +
        '<td class="mono sub">' + esc(it.backlink_id) + "</td>" +
        "<td><a href=\"" + esc(it.url) + '" target="_blank" rel="noopener noreferrer">' + esc(it.site_name) + "</a>" +
          '<div class="sub">' + esc(it.category) + "</div></td>" +
        '<td><span class="badge b-' + esc(it.link_type) + '">' + esc(it.link_type) + "</span></td>" +
        '<td class="dr">' + (it.dr == null ? "-" : esc(it.dr)) + "</td>" +
        '<td><span class="badge b-' + esc(it.status) + '">' + esc(it.status) + "</span></td>" +
        '<td class="mono">' + esc(postsLabel) + "</td>" +
        '<td class="sub">' + esc(latestTitle) + "</td>" +
        '<td class="sub mono">' + esc(fmtTime(it.updated_at)) + "</td>" +
      "</tr>" + (open ? detailRow(it) : "");
    });
    $("rows").innerHTML = html.join("");
  }

  function schedule(el, run, delay) {
    const cur = pending.get(el);
    if (cur) clearTimeout(cur.timer);
    if (!delay) {
      pending.delete(el);
      run(el);
      return;
    }
    const timer = setTimeout(() => { pending.delete(el); run(el); }, delay);
    pending.set(el, { timer: timer, run: run });
  }

  function flushEl(el) {
    const cur = pending.get(el);
    if (!cur) return;
    clearTimeout(cur.timer);
    pending.delete(el);
    cur.run(el);
  }

  function flushAll() {
    Array.from(pending.keys()).forEach(flushEl);
  }

  async function postJson(url, payload, method) {
    const res = await fetch(url, {
      method: method || "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json().catch(() => ({}));
  }

  async function saveSite(el) {
    const row = el.closest("tr.detail-row");
    if (!row) return;
    const id = row.dataset.id;
    const field = el.dataset.siteField;
    const payload = {};
    if (field === "dr") {
      if (el.value.trim() === "") return;
      payload.dr = parseInt(el.value, 10);
    } else {
      payload[field] = el.value;
    }
    try {
      await postJson("/api/backlinks/" + encodeURIComponent(id), payload);
      const item = state.items.find((i) => i.backlink_id === id);
      if (item) item[field] = el.value;
      if (field === "status" || field === "link_type") {
        renderRows();
        refreshStats();
      }
      toast("Saved " + id);
    } catch (err) {
      toast("Save failed: " + err.message);
    }
  }

  async function savePost(el) {
    const card = el.closest("[data-post-id]");
    const row = el.closest("tr.detail-row");
    if (!card || !row) return;
    const siteId = row.dataset.id;
    const postId = card.dataset.postId;
    const payload = {};
    payload[el.dataset.postField] = el.value;
    try {
      await postJson(
        "/api/backlinks/" + encodeURIComponent(siteId) + "/posts/" + encodeURIComponent(postId),
        payload
      );
      toast("Saved " + postId);
      if (el.dataset.postField === "status") {
        const item = state.items.find((i) => i.backlink_id === siteId);
        const post = item && (item.posts || []).find((p) => p.post_id === postId);
        if (post) post.status = el.value;
        refreshStats();
      }
    } catch (err) {
      toast("Save failed: " + err.message);
    }
  }

  async function addPost(siteId) {
    const item = state.items.find((i) => i.backlink_id === siteId);
    const next = item ? (item.post_count || 0) + 1 : 1;
    try {
      await postJson("/api/backlinks/" + encodeURIComponent(siteId) + "/posts", {
        title: "Post " + next
      });
      await load();
      const textarea = document.querySelector(
        'tr.detail-row[data-id="' + siteId + '"] .post-card:last-child [data-post-field="title"]'
      );
      if (textarea) { textarea.focus(); textarea.select(); }
      toast("Added a post to " + siteId);
    } catch (err) {
      toast("Add failed: " + err.message);
    }
  }

  async function deletePost(siteId, postId) {
    if (!window.confirm("Delete " + postId + "? This cannot be undone.")) return;
    try {
      const res = await fetch(
        "/api/backlinks/" + encodeURIComponent(siteId) + "/posts/" + encodeURIComponent(postId),
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("HTTP " + res.status);
      await load();
      toast("Deleted " + postId);
    } catch (err) {
      toast("Delete failed: " + err.message);
    }
  }

  async function refreshStats() {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      renderStats(data.summary);
    } catch (_) {}
  }

  $("rows").addEventListener("click", (ev) => {
    const addBtn = ev.target.closest("[data-add-post]");
    if (addBtn) { addPost(addBtn.dataset.addPost); return; }
    const delBtn = ev.target.closest("[data-del-post]");
    if (delBtn) {
      const row = delBtn.closest("tr.detail-row");
      if (row) deletePost(row.dataset.id, delBtn.dataset.delPost);
      return;
    }
    if (ev.target.closest("input, select, textarea, button, a, label")) return;
    const tr = ev.target.closest("tr.site-row");
    if (!tr) return;
    flushAll();
    if (state.expanded.has(tr.dataset.id)) state.expanded.delete(tr.dataset.id);
    else state.expanded.add(tr.dataset.id);
    renderRows();
  });

  $("rows").addEventListener("input", (ev) => {
    const postEl = ev.target.closest("[data-post-field]");
    if (postEl && postEl.tagName !== "SELECT") { schedule(postEl, savePost, 700); return; }
    const siteEl = ev.target.closest("[data-site-field]");
    if (siteEl && siteEl.tagName !== "SELECT") schedule(siteEl, saveSite, 700);
  });

  $("rows").addEventListener("change", (ev) => {
    const postEl = ev.target.closest("select[data-post-field]");
    if (postEl) { schedule(postEl, savePost, 0); return; }
    const siteEl = ev.target.closest("select[data-site-field]");
    if (siteEl) schedule(siteEl, saveSite, 0);
  });

  $("rows").addEventListener("focusout", (ev) => {
    if (ev.target.closest("[data-post-field], [data-site-field]")) flushEl(ev.target);
  });

  function bindFilter(id, key) {
    $(id).addEventListener("input", () => {
      state.filters[key] = $(id).value.trim();
      clearTimeout(bindFilter._t);
      bindFilter._t = setTimeout(() => load().catch(() => {}), 220);
    });
  }
  bindFilter("search", "search");
  $("statusFilter").addEventListener("change", () => { state.filters.status = $("statusFilter").value; load().catch(() => {}); });
  $("typeFilter").addEventListener("change", () => { state.filters.link_type = $("typeFilter").value; load().catch(() => {}); });
  $("categoryFilter").addEventListener("change", () => { state.filters.category = $("categoryFilter").value; load().catch(() => {}); });

  $("themeBtn").addEventListener("click", () => {
    const light = document.documentElement.getAttribute("data-theme") === "light";
    document.documentElement.setAttribute("data-theme", light ? "dark" : "light");
    $("themeBtn").textContent = light ? "Light" : "Dark";
  });

  window.addEventListener("beforeunload", flushAll);
  load().catch((err) => { $("headSub").textContent = "Load failed: " + err.message; });
})();
</script>
</body>
</html>
"""


def make_http_handler(db_path: Path) -> type[http.server.BaseHTTPRequestHandler]:
    """Create a request handler class bound to the given database path."""
    run_manager = AgentRunManager(db_path)

    class QueueUIHandler(http.server.BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            # Keep terminal output quiet unless debugging.
            return

        def _send_bytes(self, status: int, content_type: str, body: bytes) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _send_json(self, status: int, payload: Any) -> None:
            raw = json.dumps(payload).encode("utf-8")
            self._send_bytes(status, "application/json; charset=utf-8", raw)

        def _read_json_body(self) -> dict[str, Any]:
            length = int(self.headers.get("Content-Length", "0") or "0")
            if length <= 0:
                return {}
            raw = self.rfile.read(length).decode("utf-8")
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}

        def do_GET(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/":
                self._send_bytes(
                    200, "text/html; charset=utf-8", DASHBOARD_HTML.encode("utf-8")
                )
                return

            if parsed.path == "/backlinks":
                self._send_bytes(
                    200, "text/html; charset=utf-8", BACKLINKS_HTML.encode("utf-8")
                )
                return

            if parsed.path == "/api/state":
                try:
                    state = read_queue_state(db_path)
                    self._send_json(200, state)
                except Exception as exc:
                    self._send_json(500, {"error": str(exc)})
                return

            if parsed.path == "/api/backlinks":
                try:
                    qs = urllib.parse.parse_qs(parsed.query)
                    items = list_backlinks(
                        db_path,
                        status=(qs.get("status") or [None])[0],
                        link_type=(qs.get("link_type") or [None])[0],
                        category=(qs.get("category") or [None])[0],
                        search=(qs.get("search") or [None])[0],
                    )
                    state = read_queue_state(db_path)
                    categories = sorted({b["category"] for b in state["backlinks"]})
                    self._send_json(
                        200,
                        {
                            "backlinks": items,
                            "summary": state["summary"],
                            "categories": categories,
                        },
                    )
                except Exception as exc:
                    self._send_json(500, {"error": str(exc)})
                return

            if parsed.path == "/api/agents":
                try:
                    self._send_json(
                        200,
                        {
                            "clis": detect_agent_clis(),
                            "worktrees": list_git_worktrees(run_manager.repo_root),
                            "runs": run_manager.list_runs(),
                        },
                    )
                except Exception as exc:
                    self._send_json(500, {"error": str(exc)})
                return

            if parsed.path.startswith("/api/agents/runs/"):
                run_id = urllib.parse.unquote(
                    parsed.path[len("/api/agents/runs/") :]
                ).strip("/")
                try:
                    detail = run_manager.get_run_detail(run_id)
                    self._send_json(200, detail)
                except LookupError as exc:
                    self._send_json(404, {"error": str(exc)})
                except Exception as exc:
                    self._send_json(500, {"error": str(exc)})
                return

            self._send_json(404, {"error": "Not found"})

        def do_POST(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/api/agents/run":
                try:
                    body = self._read_json_body()
                    run_info = run_manager.start_run(
                        agent_cli=str(body.get("agent_cli") or ""),
                        agent_name=str(body.get("agent_name") or ""),
                        workdir=str(body.get("workdir") or ""),
                        prompt_text=str(body.get("prompt") or ""),
                        target_id=body.get("target_id"),
                        playwright_port=body.get("playwright_port"),
                    )
                    self._send_json(201, {"status": "ok", "run": run_info})
                except FileNotFoundError as exc:
                    self._send_json(400, {"error": str(exc)})
                except ValueError as exc:
                    self._send_json(400, {"error": str(exc)})
                except Exception as exc:
                    self._send_json(500, {"error": str(exc)})
                return

            if parsed.path.startswith("/api/agents/runs/"):
                parts = [
                    urllib.parse.unquote(p)
                    for p in parsed.path[len("/api/agents/runs/") :].strip("/").split("/")
                    if p
                ]
                if len(parts) == 2 and parts[1] == "stop":
                    try:
                        stopped = run_manager.stop_run(parts[0])
                        self._send_json(200, {"status": "ok", "run": stopped})
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                    except Exception as exc:
                        self._send_json(500, {"error": str(exc)})
                    return

            prefix = "/api/release/"
            if parsed.path.startswith(prefix):
                tool_id = urllib.parse.unquote(parsed.path[len(prefix) :]).strip("/")
                if not tool_id:
                    self._send_json(400, {"error": "Missing tool_id"})
                    return

                reason = "Released via dashboard"
                try:
                    body = self._read_json_body()
                    if body.get("reason"):
                        reason = str(body["reason"])
                except Exception:
                    pass

                try:
                    updated = release_tool(db_path, tool_id, reason=reason)
                    self._send_json(200, {"status": "ok", "tool": updated})
                except LookupError as exc:
                    self._send_json(404, {"error": str(exc)})
                except ValueError as exc:
                    self._send_json(409, {"error": str(exc)})
                except Exception as exc:
                    self._send_json(500, {"error": str(exc)})
                return

            if parsed.path == "/api/tasks":
                try:
                    body = self._read_json_body()
                    created = create_manual_task(
                        db_path,
                        title=str(body.get("title", "")),
                        task_type=str(body.get("task_type") or "verification"),
                        priority=str(body.get("priority") or "medium"),
                        related_tool_id=body.get("related_tool_id"),
                        details=body.get("details"),
                        assigned_agent=body.get("assigned_agent"),
                    )
                    self._send_json(201, {"status": "ok", "task": created})
                except ValueError as exc:
                    self._send_json(400, {"error": str(exc)})
                except Exception as exc:
                    self._send_json(500, {"error": str(exc)})
                return

            if parsed.path.startswith("/api/tasks/"):
                parts = [
                    urllib.parse.unquote(p)
                    for p in parsed.path[len("/api/tasks/") :].strip("/").split("/")
                    if p
                ]
                if len(parts) == 2 and parts[1] == "status":
                    task_id = parts[0]
                    try:
                        body = self._read_json_body()
                        updated = update_manual_task(
                            db_path,
                            task_id=task_id,
                            status=body.get("status"),
                            assigned_agent=body.get("assigned_agent"),
                            details=body.get("details"),
                            title=body.get("title"),
                            task_type=body.get("task_type"),
                            priority=body.get("priority"),
                            related_tool_id=body.get("related_tool_id"),
                        )
                        self._send_json(200, {"status": "ok", "task": updated})
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                    except ValueError as exc:
                        self._send_json(400, {"error": str(exc)})
                    except Exception as exc:
                        self._send_json(500, {"error": str(exc)})
                    return
                if len(parts) == 2 and parts[1] == "delete":
                    try:
                        delete_manual_task(db_path, parts[0])
                        self._send_json(200, {"status": "ok"})
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                    except Exception as exc:
                        self._send_json(500, {"error": str(exc)})
                    return

            if parsed.path == "/api/backlinks":
                try:
                    body = self._read_json_body()
                    created_link = create_backlink(
                        db_path,
                        site_name=str(body.get("site_name", "")),
                        url=str(body.get("url", "")),
                        submit_url=body.get("submit_url"),
                        dr=body.get("dr"),
                        category=str(body.get("category") or "tool-directory"),
                        link_type=str(body.get("link_type") or "dofollow"),
                        requirements=body.get("requirements"),
                        notes=body.get("notes"),
                    )
                    self._send_json(201, {"status": "ok", "backlink": created_link})
                except ValueError as exc:
                    self._send_json(400, {"error": str(exc)})
                except Exception as exc:
                    self._send_json(500, {"error": str(exc)})
                return

            if parsed.path.startswith("/api/backlinks/"):
                raw_tail = urllib.parse.unquote(
                    parsed.path[len("/api/backlinks/") :]
                ).strip("/")
                parts = [p for p in raw_tail.split("/") if p]
                if len(parts) >= 2 and parts[1] == "posts":
                    backlink_id = parts[0]
                    post_id = parts[2] if len(parts) > 2 else ""
                    try:
                        body = self._read_json_body()
                        if post_id:
                            saved_post = update_backlink_post(
                                db_path,
                                backlink_id=backlink_id,
                                post_id=post_id,
                                title=body.get("title"),
                                url=body.get("url"),
                                target_url=body.get("target_url"),
                                rel_check=body.get("rel_check"),
                                status=body.get("status"),
                                notes=body.get("notes"),
                                clear_blank=True,
                            )
                            self._send_json(200, {"status": "ok", "post": saved_post})
                        else:
                            new_post = add_backlink_post(
                                db_path,
                                backlink_id=backlink_id,
                                title=body.get("title"),
                                url=body.get("url"),
                                target_url=body.get("target_url"),
                                rel_check=body.get("rel_check"),
                                status=str(body.get("status") or "todo"),
                                notes=body.get("notes"),
                            )
                            self._send_json(201, {"status": "ok", "post": new_post})
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                    except ValueError as exc:
                        self._send_json(400, {"error": str(exc)})
                    except Exception as exc:
                        self._send_json(500, {"error": str(exc)})
                    return
                backlink_id = parts[0] if parts else ""
                if not backlink_id or len(parts) > 1:
                    self._send_json(400, {"error": "Invalid backlink_id"})
                    return
                try:
                    body = self._read_json_body()
                    updated_link = update_backlink(
                        db_path,
                        backlink_id=backlink_id,
                        status=body.get("status"),
                        post_title=body.get("post_title"),
                        post_url=body.get("post_url"),
                        target_url=body.get("target_url"),
                        rel_check=body.get("rel_check"),
                        notes=body.get("notes"),
                        note=body.get("note"),
                        dr=body.get("dr"),
                        category=body.get("category"),
                        link_type=body.get("link_type"),
                        requirements=body.get("requirements"),
                        clear_blank=True,
                    )
                    self._send_json(200, {"status": "ok", "backlink": updated_link})
                except LookupError as exc:
                    self._send_json(404, {"error": str(exc)})
                except ValueError as exc:
                    self._send_json(400, {"error": str(exc)})
                except Exception as exc:
                    self._send_json(500, {"error": str(exc)})
                return

            self._send_json(404, {"error": "Not found"})

        def do_DELETE(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path.startswith("/api/tasks/"):
                task_id = urllib.parse.unquote(
                    parsed.path[len("/api/tasks/") :]
                ).strip("/")
                if not task_id or "/" in task_id:
                    self._send_json(400, {"error": "Invalid task_id"})
                    return
                try:
                    delete_manual_task(db_path, task_id)
                    self._send_json(200, {"status": "ok"})
                except LookupError as exc:
                    self._send_json(404, {"error": str(exc)})
                except Exception as exc:
                    self._send_json(500, {"error": str(exc)})
                return
            if parsed.path.startswith("/api/backlinks/"):
                raw_tail = urllib.parse.unquote(
                    parsed.path[len("/api/backlinks/") :]
                ).strip("/")
                parts = [p for p in raw_tail.split("/") if p]
                if len(parts) == 3 and parts[1] == "posts":
                    try:
                        delete_backlink_post(db_path, parts[0], parts[2])
                        self._send_json(200, {"status": "ok"})
                    except LookupError as exc:
                        self._send_json(404, {"error": str(exc)})
                    except Exception as exc:
                        self._send_json(500, {"error": str(exc)})
                    return
                backlink_id = parts[0] if parts else ""
                if not backlink_id or len(parts) > 1:
                    self._send_json(400, {"error": "Invalid backlink_id"})
                    return
                try:
                    delete_backlink(db_path, backlink_id)
                    self._send_json(200, {"status": "ok"})
                except LookupError as exc:
                    self._send_json(404, {"error": str(exc)})
                except Exception as exc:
                    self._send_json(500, {"error": str(exc)})
                return
            self._send_json(404, {"error": "Not found"})

    return QueueUIHandler


def serve_ui(db_path: Path, port: int = 8765) -> None:
    """Start the local HTTP dashboard server."""
    if not db_path.exists():
        raise FileNotFoundError(
            f"Database not found at {db_path}. Run 'init' first."
        )
    # Older databases need the backlink tables before any read-only request.
    conn = connect_rw(db_path)
    try:
        ensure_backlinks_schema(conn)
    finally:
        conn.close()

    handler = make_http_handler(db_path)

    class LocalServer(http.server.ThreadingHTTPServer):
        # Windows lets a second socket bind a used port when reuse is on,
        # so an old server would answer and hide the new code.
        allow_reuse_address = sys.platform != "win32"

    try:
        server = LocalServer(("127.0.0.1", port), handler)
    except OSError as exc:
        raise SystemExit(
            f"Port {port} is already in use ({exc}). "
            f"Stop the other process or run 'ui --port <other>'."
        ) from exc
    actual_port = server.server_address[1]
    print(f"Queue Dashboard running at http://127.0.0.1:{actual_port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down dashboard server.", flush=True)
    finally:
        server.server_close()


def build_parser() -> argparse.ArgumentParser:
    """Build the CLI argument parser."""
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument(
        "--db",
        type=Path,
        default=argparse.SUPPRESS,
        help=f"Path to SQLite database (default: {DEFAULT_DB_PATH})",
    )
    common.add_argument(
        "--tools-csv",
        type=Path,
        default=argparse.SUPPRESS,
        help=f"Path to tools.csv (default: {DEFAULT_TOOLS_CSV})",
    )
    common.add_argument(
        "--blogs-csv",
        type=Path,
        default=argparse.SUPPRESS,
        help=f"Path to blogs.csv (default: {DEFAULT_BLOGS_CSV})",
    )
    common.add_argument(
        "--backlinks-csv",
        type=Path,
        default=argparse.SUPPRESS,
        help=f"Path to backlinks.csv (default: {DEFAULT_BACKLINKS_CSV})",
    )

    parser = argparse.ArgumentParser(
        description="Race-condition-safe local SQLite task queue CLI."
    )
    parser.add_argument(
        "--db",
        type=Path,
        default=DEFAULT_DB_PATH,
        help=f"Path to SQLite database (default: {DEFAULT_DB_PATH})",
    )
    parser.add_argument(
        "--tools-csv",
        type=Path,
        default=DEFAULT_TOOLS_CSV,
        help=f"Path to tools.csv (default: {DEFAULT_TOOLS_CSV})",
    )
    parser.add_argument(
        "--blogs-csv",
        type=Path,
        default=DEFAULT_BLOGS_CSV,
        help=f"Path to blogs.csv (default: {DEFAULT_BLOGS_CSV})",
    )
    parser.add_argument(
        "--backlinks-csv",
        type=Path,
        default=DEFAULT_BACKLINKS_CSV,
        help=f"Path to backlinks.csv (default: {DEFAULT_BACKLINKS_CSV})",
    )

    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("init", parents=[common], help="Initialize DB and import CSVs.")

    p_claim = sub.add_parser(
        "claim", parents=[common], help="Atomically claim the next todo tool."
    )
    p_claim.add_argument("--agent", required=True, help="Agent identifier.")
    p_claim.add_argument("--complexity", help="Filter by build complexity (Low|Medium).")
    p_claim.add_argument("--category", help="Filter by exact category name.")
    p_claim.add_argument(
        "--stale-hours",
        type=float,
        default=2.0,
        help="Reclaim in_progress locks older than N hours (default: 2).",
    )

    p_done = sub.add_parser("done", parents=[common], help="Mark a tool as done.")
    p_done.add_argument("tool_id", help="Tool ID (e.g. T001).")
    p_done.add_argument("--agent", required=True, help="Agent identifier.")
    p_done.add_argument("--url", help="Published live URL.")
    p_done.add_argument("--notes", help="Optional completion notes.")
    p_done.add_argument(
        "--with-blogs",
        action="store_true",
        help="Also mark the tool's linked blogs as done.",
    )
    p_done.add_argument(
        "--force",
        action="store_true",
        help="Override ownership check if claimed by another agent.",
    )

    p_release = sub.add_parser(
        "release", parents=[common], help="Reset an in_progress or failed tool to todo."
    )
    p_release.add_argument("tool_id", help="Tool ID (e.g. T001).")
    p_release.add_argument("--reason", help="Optional release notes.")
    p_release.add_argument(
        "--force", action="store_true", help="Allow releasing even if marked done."
    )

    p_fail = sub.add_parser("fail", parents=[common], help="Mark a tool as failed.")
    p_fail.add_argument("tool_id", help="Tool ID (e.g. T001).")
    p_fail.add_argument("--agent", required=True, help="Agent identifier.")
    p_fail.add_argument("--reason", required=True, help="Failure reason / error notes.")
    p_fail.add_argument(
        "--force",
        action="store_true",
        help="Override ownership check if claimed by another agent.",
    )

    sub.add_parser("status", parents=[common], help="Print queue summary table.")

    p_export = sub.add_parser(
        "export", parents=[common], help="Export tools table to status_export.csv."
    )
    p_export.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_EXPORT_CSV,
        help=f"Output CSV path (default: {DEFAULT_EXPORT_CSV})",
    )

    p_ui = sub.add_parser(
        "ui", parents=[common], help="Start the live browser monitoring dashboard."
    )
    p_ui.add_argument(
        "--port", type=int, default=8765, help="HTTP port (default: 8765)."
    )

    p_tadd = sub.add_parser(
        "task-add", parents=[common], help="Add a manual verification finding or custom task."
    )
    p_tadd.add_argument("--title", required=True, help="Short task title.")
    p_tadd.add_argument(
        "--type",
        dest="task_type",
        default="verification",
        choices=VALID_TASK_TYPES,
        help="Task category (default: verification).",
    )
    p_tadd.add_argument(
        "--priority",
        default="medium",
        choices=VALID_TASK_PRIORITIES,
        help="Task priority (default: medium).",
    )
    p_tadd.add_argument("--tool", dest="related_tool_id", help="Optional related tool ID or slug.")
    p_tadd.add_argument("--details", help="Optional repro steps or notes.")
    p_tadd.add_argument("--agent", dest="assigned_agent", help="Optional assigned agent.")

    p_tlist = sub.add_parser(
        "task-list", parents=[common], help="List manual tasks as JSON."
    )
    p_tlist.add_argument("--status", choices=VALID_TASK_STATUSES, help="Filter by status.")

    p_tstatus = sub.add_parser(
        "task-status", parents=[common], help="Update a manual task's status."
    )
    p_tstatus.add_argument("task_id", help="Manual task ID (e.g. M001).")
    p_tstatus.add_argument(
        "--status", required=True, choices=VALID_TASK_STATUSES, help="New status."
    )
    p_tstatus.add_argument("--agent", dest="assigned_agent", help="Optional assigned agent.")

    p_tdel = sub.add_parser(
        "task-delete", parents=[common], help="Delete a manual task."
    )
    p_tdel.add_argument("task_id", help="Manual task ID (e.g. M001).")

    sub.add_parser(
        "backlink-seed",
        parents=[common],
        help="Import new rows from backlinks.csv (safe to re-run).",
    )

    p_blist = sub.add_parser(
        "backlink-list", parents=[common], help="List tracked backlink targets as JSON."
    )
    p_blist.add_argument("--status", choices=VALID_BACKLINK_STATUSES)
    p_blist.add_argument("--link-type", choices=VALID_BACKLINK_LINK_TYPES)
    p_blist.add_argument("--category", help="Filter by category name.")
    p_blist.add_argument("--search", help="Search site, URL, notes, or post title.")

    p_badd = sub.add_parser(
        "backlink-add", parents=[common], help="Add a backlink target by hand."
    )
    p_badd.add_argument("--site", required=True, help="Site name.")
    p_badd.add_argument("--url", required=True, help="Site URL.")
    p_badd.add_argument("--submit-url", help="Submission page URL.")
    p_badd.add_argument("--dr", type=int, help="Ahrefs domain rating.")
    p_badd.add_argument("--category", default="tool-directory", help="Category.")
    p_badd.add_argument(
        "--link-type",
        default="dofollow",
        choices=VALID_BACKLINK_LINK_TYPES,
        help="Link type (default: dofollow).",
    )
    p_badd.add_argument("--requirements", help="Badge, queue, or other condition.")
    p_badd.add_argument("--notes", help="Starting notes.")

    p_bupd = sub.add_parser(
        "backlink-update", parents=[common], help="Update status, post details, or notes."
    )
    p_bupd.add_argument("backlink_id", help="Backlink ID (e.g. L001).")
    p_bupd.add_argument("--status", choices=VALID_BACKLINK_STATUSES)
    p_bupd.add_argument("--post-title", help="Title of the post or listing you wrote.")
    p_bupd.add_argument("--post-url", help="Live URL of the post or listing.")
    p_bupd.add_argument("--target-url", help="Page on your site that the link points to.")
    p_bupd.add_argument("--rel", dest="rel_check", help="rel value you saw on the live page.")
    p_bupd.add_argument("--note", help="Append a dated note.")
    p_bupd.add_argument("--notes", help="Replace all notes.")
    p_bupd.add_argument("--dr", type=int)
    p_bupd.add_argument("--category")
    p_bupd.add_argument("--link-type", choices=VALID_BACKLINK_LINK_TYPES)
    p_bupd.add_argument("--requirements")
    p_bupd.add_argument("--submit-url", help="Submission page URL.")

    p_bdel = sub.add_parser(
        "backlink-delete", parents=[common], help="Delete a backlink target."
    )
    p_bdel.add_argument("backlink_id", help="Backlink ID (e.g. L001).")

    p_bpadd = sub.add_parser(
        "backlink-post-add",
        parents=[common],
        help="Add a post or listing on a tracked site.",
    )
    p_bpadd.add_argument("backlink_id", help="Backlink ID (e.g. L001).")
    p_bpadd.add_argument("--title", help="Post or listing title.")
    p_bpadd.add_argument("--url", help="Live URL of the post.")
    p_bpadd.add_argument("--target-url", help="Page on your site that the link points to.")
    p_bpadd.add_argument("--rel", dest="rel_check", help="rel value seen on the live page.")
    p_bpadd.add_argument(
        "--status", default="todo", choices=VALID_BACKLINK_STATUSES
    )
    p_bpadd.add_argument("--notes")

    p_bpupd = sub.add_parser(
        "backlink-post-update", parents=[common], help="Update one post on a site."
    )
    p_bpupd.add_argument("post_id", help="Post ID (e.g. L001-P1).")
    p_bpupd.add_argument("--backlink-id", required=True, help="Site ID (e.g. L001).")
    p_bpupd.add_argument("--title")
    p_bpupd.add_argument("--url")
    p_bpupd.add_argument("--target-url")
    p_bpupd.add_argument("--rel", dest="rel_check")
    p_bpupd.add_argument("--status", choices=VALID_BACKLINK_STATUSES)
    p_bpupd.add_argument("--notes")

    p_bpdel = sub.add_parser(
        "backlink-post-delete", parents=[common], help="Delete one post from a site."
    )
    p_bpdel.add_argument("post_id", help="Post ID (e.g. L001-P1).")
    p_bpdel.add_argument("--backlink-id", required=True, help="Site ID (e.g. L001).")

    sub.add_parser(
        "backlink-stats", parents=[common], help="Print backlink progress counts."
    )

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        if args.command == "init":
            tools_n, blogs_n, links_n = init_db(
                args.db, args.tools_csv, args.blogs_csv, args.backlinks_csv
            )
            print(
                f"Initialized {args.db} ({tools_n} tools, {blogs_n} blogs, "
                f"{links_n} new backlinks)."
            )
            return 0

        if args.command == "claim":
            result = claim_tool(
                args.db,
                agent=args.agent,
                complexity=args.complexity,
                category=args.category,
                stale_hours=args.stale_hours,
            )
            print(json.dumps(result, indent=2))
            return 0

        if args.command == "done":
            mark_done(
                args.db,
                tool_id=args.tool_id,
                agent=args.agent,
                url=args.url,
                notes=args.notes,
                with_blogs=args.with_blogs,
                force=args.force,
            )
            print(f"Marked {args.tool_id} as done (agent={args.agent}).")
            return 0

        if args.command == "release":
            release_tool(
                args.db,
                tool_id=args.tool_id,
                reason=args.reason,
                force=args.force,
            )
            print(f"Released {args.tool_id} back to todo.")
            return 0

        if args.command == "fail":
            fail_tool(
                args.db,
                tool_id=args.tool_id,
                agent=args.agent,
                reason=args.reason,
                force=args.force,
            )
            print(f"Marked {args.tool_id} as failed (agent={args.agent}).")
            return 0

        if args.command == "status":
            print_status(args.db)
            return 0

        if args.command == "export":
            count = export_csv(args.db, args.output)
            print(f"Exported {count} tools to {args.output}.")
            return 0

        if args.command == "ui":
            serve_ui(args.db, port=args.port)
            return 0

        if args.command == "task-add":
            created = create_manual_task(
                args.db,
                title=args.title,
                task_type=args.task_type,
                priority=args.priority,
                related_tool_id=args.related_tool_id,
                details=args.details,
                assigned_agent=args.assigned_agent,
            )
            print(json.dumps(created, indent=2))
            return 0

        if args.command == "task-list":
            tasks = read_queue_state(args.db).get("manual_tasks", [])
            if args.status:
                tasks = [t for t in tasks if t["status"] == args.status]
            print(json.dumps(tasks, indent=2))
            return 0

        if args.command == "task-status":
            updated = update_manual_task(
                args.db,
                task_id=args.task_id,
                status=args.status,
                assigned_agent=args.assigned_agent,
            )
            print(json.dumps(updated, indent=2))
            return 0

        if args.command == "task-delete":
            delete_manual_task(args.db, task_id=args.task_id)
            print(f"Deleted manual task {args.task_id}.")
            return 0

        if args.command == "backlink-post-add":
            new_post = add_backlink_post(
                args.db,
                backlink_id=args.backlink_id,
                title=args.title,
                url=args.url,
                target_url=args.target_url,
                rel_check=args.rel_check,
                status=args.status,
                notes=args.notes,
            )
            print(json.dumps(new_post, indent=2))
            return 0

        if args.command == "backlink-post-update":
            saved_post = update_backlink_post(
                args.db,
                backlink_id=args.backlink_id,
                post_id=args.post_id,
                title=args.title,
                url=args.url,
                target_url=args.target_url,
                rel_check=args.rel_check,
                status=args.status,
                notes=args.notes,
            )
            print(json.dumps(saved_post, indent=2))
            return 0

        if args.command == "backlink-post-delete":
            delete_backlink_post(args.db, args.backlink_id, args.post_id)
            print(f"Deleted post {args.post_id} from {args.backlink_id}.")
            return 0

        if args.command == "backlink-seed":
            added, total = seed_backlinks(args.db, args.backlinks_csv)
            print(f"Added {added} backlinks ({total} tracked).")
            return 0

        if args.command == "backlink-list":
            links = list_backlinks(
                args.db,
                status=args.status,
                link_type=args.link_type,
                category=args.category,
                search=args.search,
            )
            print(json.dumps(links, indent=2))
            return 0

        if args.command == "backlink-add":
            created_link = create_backlink(
                args.db,
                site_name=args.site,
                url=args.url,
                submit_url=args.submit_url,
                dr=args.dr,
                category=args.category,
                link_type=args.link_type,
                requirements=args.requirements,
                notes=args.notes,
            )
            print(json.dumps(created_link, indent=2))
            return 0

        if args.command == "backlink-update":
            updated_link = update_backlink(
                args.db,
                backlink_id=args.backlink_id,
                status=args.status,
                post_title=args.post_title,
                post_url=args.post_url,
                target_url=args.target_url,
                rel_check=args.rel_check,
                notes=args.notes,
                note=args.note,
                dr=args.dr,
                category=args.category,
                link_type=args.link_type,
                requirements=args.requirements,
                submit_url=args.submit_url,
            )
            print(json.dumps(updated_link, indent=2))
            return 0

        if args.command == "backlink-delete":
            delete_backlink(args.db, args.backlink_id)
            print(f"Deleted backlink {args.backlink_id}.")
            return 0

        if args.command == "backlink-stats":
            stats = read_queue_state(args.db)["summary"]["backlinks"]
            print(json.dumps(stats, indent=2))
            return 0

        parser.print_help()
        return 1
    except (FileNotFoundError, LookupError, PermissionError, ValueError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    except sqlite3.Error as exc:
        print(f"SQLite error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
