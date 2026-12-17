"""
SQLite database layer for the CRAG system (users, messages, long_term_memory).
"""

import asyncio
import json
import os
import sqlite3
from datetime import datetime
from typing import Any, Callable, List, Optional, TypeVar
from dotenv import load_dotenv

load_dotenv()

DEFAULT_DB_PATH = os.path.join(os.path.dirname(__file__), "crag.db")
SQLITE_DB_PATH = os.getenv("SQLITE_DB_PATH", DEFAULT_DB_PATH)

T = TypeVar("T")


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(SQLITE_DB_PATH, check_same_thread=False, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


async def _run(fn: Callable[[sqlite3.Connection], T]) -> T:
    def _wrapper() -> T:
        conn = _connect()
        try:
            result = fn(conn)
            conn.commit()
            return result
        finally:
            conn.close()

    return await asyncio.to_thread(_wrapper)


async def init_db() -> None:
    """Create SQLite tables and indexes on startup."""
    def _init(conn: sqlite3.Connection) -> None:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                sources TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_messages_user_created
                ON messages (user_id, created_at);

            CREATE TABLE IF NOT EXISTS long_term_memory (
                user_id TEXT PRIMARY KEY,
                turns TEXT NOT NULL DEFAULT '[]',
                summary TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL
            );
            """
        )

    await _run(_init)
    print(f"SQLite database initialized at: {SQLITE_DB_PATH}")


# ─── User Queries ──────────────────────────────────────────────────────────────

async def find_user_by_email_or_username(email: str, username: str) -> Optional[dict]:
    def _fn(conn: sqlite3.Connection) -> Optional[dict]:
        row = conn.execute(
            "SELECT id, username, email, password_hash, created_at FROM users WHERE email = ? OR username = ?",
            (email, username),
        ).fetchone()
        return dict(row) if row else None

    return await _run(_fn)


async def find_user_by_email(email: str) -> Optional[dict]:
    def _fn(conn: sqlite3.Connection) -> Optional[dict]:
        row = conn.execute(
            "SELECT id, username, email, password_hash, created_at FROM users WHERE email = ?",
            (email,),
        ).fetchone()
        return dict(row) if row else None

    return await _run(_fn)


async def find_user_by_id(user_id: str) -> Optional[dict]:
    try:
        numeric_id = int(user_id)
    except (TypeError, ValueError):
        return None

    def _fn(conn: sqlite3.Connection) -> Optional[dict]:
        row = conn.execute(
            "SELECT id, username, email, password_hash, created_at FROM users WHERE id = ?",
            (numeric_id,),
        ).fetchone()
        return dict(row) if row else None

    return await _run(_fn)


async def create_user(username: str, email: str, password_hash: str) -> str:
    now = datetime.utcnow().isoformat()

    def _fn(conn: sqlite3.Connection) -> str:
        cursor = conn.execute(
            "INSERT INTO users (username, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
            (username, email, password_hash, now),
        )
        return str(cursor.lastrowid)

    return await _run(_fn)


# ─── Message Queries ───────────────────────────────────────────────────────────

async def get_user_messages(user_id: str, limit: int = 200) -> List[dict]:
    def _fn(conn: sqlite3.Connection) -> List[dict]:
        rows = conn.execute(
            "SELECT id, role, content, sources, created_at FROM messages WHERE user_id = ? ORDER BY id ASC LIMIT ?",
            (user_id, limit),
        ).fetchall()
        results: List[dict] = []
        for r in rows:
            results.append(
                {
                    "id": str(r["id"]),
                    "role": r["role"],
                    "content": r["content"],
                    "sources": json.loads(r["sources"] or "[]"),
                    "created_at": datetime.fromisoformat(r["created_at"]),
                }
            )
        return results

    return await _run(_fn)


async def get_recent_messages(user_id: str, limit: int) -> List[dict]:
    def _fn(conn: sqlite3.Connection) -> List[dict]:
        rows = conn.execute(
            "SELECT role, content, created_at FROM messages WHERE user_id = ? ORDER BY id DESC LIMIT ?",
            (user_id, limit),
        ).fetchall()
        return [dict(r) for r in reversed(rows)]

    return await _run(_fn)


async def insert_message(user_id: str, role: str, content: str, sources: Optional[List[str]] = None) -> None:
    now = datetime.utcnow().isoformat()
    sources_json = json.dumps(sources or [])

    def _fn(conn: sqlite3.Connection) -> None:
        conn.execute(
            "INSERT INTO messages (user_id, role, content, sources, created_at) VALUES (?, ?, ?, ?, ?)",
            (user_id, role, content, sources_json, now),
        )

    await _run(_fn)


async def delete_user_messages(user_id: str) -> None:
    def _fn(conn: sqlite3.Connection) -> None:
        conn.execute("DELETE FROM messages WHERE user_id = ?", (user_id,))

    await _run(_fn)


# ─── Long-Term Memory Queries ──────────────────────────────────────────────────

async def get_long_term_record(user_id: str) -> Optional[dict]:
    def _fn(conn: sqlite3.Connection) -> Optional[dict]:
        row = conn.execute(
            "SELECT user_id, turns, summary, updated_at FROM long_term_memory WHERE user_id = ?",
            (user_id,),
        ).fetchone()
        if not row:
            return None
        return {
            "user_id": row["user_id"],
            "turns": json.loads(row["turns"] or "[]"),
            "summary": row["summary"] or "",
            "updated_at": row["updated_at"],
        }

    return await _run(_fn)


async def upsert_long_term_record(user_id: str, turns: List[str], summary: str) -> None:
    now = datetime.utcnow().isoformat()
    turns_json = json.dumps(turns)

    def _fn(conn: sqlite3.Connection) -> None:
        conn.execute(
            """
            INSERT INTO long_term_memory (user_id, turns, summary, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                turns = excluded.turns,
                summary = excluded.summary,
                updated_at = excluded.updated_at
            """,
            (user_id, turns_json, summary, now),
        )

    await _run(_fn)
